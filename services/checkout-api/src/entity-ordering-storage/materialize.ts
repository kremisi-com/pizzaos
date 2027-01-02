import { OrderingError } from "../ordering-error";
import { marketingNoticeVersion } from "@pizzaos/domain";
import { createHash } from "node:crypto";
import type { OrderingSql } from "./sql";
import type { OrderingState } from "../ordering-contract";
import type { OrderingAvailability, OrderingBenefitContext, OrderingContext, OrderingSelection } from "../ordering-selection";
import { mayFinishDelivery, orderingSelectionError } from "../ordering-selection";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import type { JsonDocument, JsonValue } from "../persistence";
import { document, mapRef, sourcePath, string, type StoredCanonicalRecord } from "./records";
import { observeBatch } from "./diagnostics";
import { orderingQueueSpecs, readOrderingQueueContexts } from "./queue-state";
import { customerMembershipKey } from "../customer-memberships";
import { linkedCustomerAccountsSql } from "../customer-classification";
import { monthlyOfferActivationId } from "../store-promotions/state";
export { observeBatch } from "./diagnostics";

import { object, own } from "./document-fields";
import { createRecordReader } from "./record-reader";
import { readAvailability, readBenefits } from "./store-read";

const plainHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export interface MaterializedOrdering {
  state: OrderingState;
  context: OrderingContext;
  records: Map<string, StoredCanonicalRecord>;
}
export async function materializeOrdering(connection: OrderingSql, selection: OrderingSelection, hooks: OrderingRepositoryHooks = {}, phase: "read" | "planning" | "locked" = "locked"): Promise<MaterializedOrdering> {
  const state: JsonDocument = { stores: {}, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0, customerPlans: {}, customerMemberships: {} };
  // Hydration mutates the canonical JSON graph in place. Never use a projected read for a write.
  const ordering = state as unknown as OrderingState;
  const reader = createRecordReader(connection, hooks, state);
  const { records, get, inject, loadMap, loadRows, ids, projectStores } = reader;
  const loadedOrderIds = new Set<string>(); const loadedGroupIds = new Set<string>();
  const storeIds = new Set<string>(); const groupIds = new Set<string>(); const orderIds = new Set<string>();
  const principals = [...new Set([...(selection.principals ?? []), ...(selection.actorId ? [`actor:${selection.actorId}`] : [])])];
  let activeGroupIds: string[] = []; let pendingCheckoutOrderIds: string[] = []; let pendingIndividualCheckoutOrderIds: string[] = [];
  const reading = phase === "read";
  if ("storeId" in selection && selection.storeId) storeIds.add(selection.storeId);
  if (selection.kind === "store" && selection.operation === "duplicate" && selection.sourceStoreId) storeIds.add(selection.sourceStoreId);
  const profiling = selection.kind === "promotions" && (selection.operation === "completions" || selection.operation === "automatic-coupon" && selection.profiling);
  if (profiling) {
    for (const id of await ids(`SELECT o.id FROM ordering_entity_order_index o
      JOIN ordering_entity_records entry ON entry.namespace='ordering-analytics-entries' AND entry.order_id=o.id
      JOIN customer_engagement_documents d ON d.kind='preferences' AND d.document->>'storeId'=o.store_id
        AND d.document->>'customerId'=o.customer_id AND d.document->'version'=to_jsonb($2::integer)
        AND d.document#>'{preferences,profiling}'='true'::jsonb
      WHERE o.store_id=$1 AND o.status='completed' AND ($3::text IS NULL OR o.customer_id=$3)
        AND (entry.document#>>'{value,occurredAt}')::timestamptz <= $4::timestamptz
        AND ((entry.document#>>'{value,occurredAt}')::timestamptz AT TIME ZONE 'UTC') + interval '12 months'
          > ($4::timestamptz AT TIME ZONE 'UTC')`,
      [selection.storeId, marketingNoticeVersion, selection.customerId ?? null, selection.at], "marketing-completions")) orderIds.add(id);
  }
  if ("orderId" in selection && selection.orderId && selection.kind !== "email") orderIds.add(selection.orderId);
  if (reading && selection.kind === "group" && selection.operation === "tenant") {
    const [storeId] = await ids("SELECT document#>>'{value,storeId}' AS id FROM ordering_entity_records WHERE namespace='ordering-groups' AND id=$1", [mapRef("groups", selection.groupId).id], "group-tenant");
    if (storeId) own(state, "groups", { [selection.groupId]: { storeId } });
  } else if ("groupId" in selection && selection.groupId) groupIds.add(selection.groupId);
  for (const request of selection.requests ?? []) {
    const receipt = await loadMap(request.collection, request.key);
    if (receipt) {
      const value = object(receipt.document.value);
      if (typeof value.orderId === "string") orderIds.add(value.orderId);
      if (typeof value.groupId === "string") groupIds.add(value.groupId);
    }
  }
  for (const created of selection.creates ?? []) {
    if (created.collection === "orders") orderIds.add(created.id);
    if (created.collection === "groups") groupIds.add(created.id);
  }
  for (const groupId of groupIds) {
    const record = await get(mapRef("groups", groupId));
    const storeId = record ? string(object(record.document.value).storeId) : undefined;
    if (storeId) storeIds.add(storeId);
  }
  if (selection.kind === "store-offers" && selection.activationId) {
    await loadMap("offerActivations", selection.activationId);
    const grant = object(object(state.offerActivations)[selection.activationId]);
    if (typeof grant.groupId === "string") { loadedGroupIds.add(grant.groupId); await loadMap("groups", grant.groupId); }
  }
  for (const orderId of orderIds) {
    const record = await get(mapRef("orders", orderId));
    const storeId = record ? string(object(record.document.value).storeId) : undefined;
    if (storeId) storeIds.add(storeId);
    if (selection.kind === "order" && !["notes", "read", "authorize", "addition-quote"].includes(selection.operation)) {
      for (const groupId of await ids("SELECT group_id AS id FROM ordering_entity_group_orders WHERE order_id=$1", [orderId], "group-orders")) groupIds.add(groupId);
    }
  }
  if (mayFinishDelivery(selection) ||
    selection.kind === "delivery" && ["activate", "assign"].includes(selection.operation)) {
    for (const storeId of storeIds) {
      await loadRows("ordering-delivery-riders", "store_id=$2", [storeId]);
      const active = await ids(`SELECT id FROM ordering_entity_order_index WHERE store_id=$1
        AND status IN ('accepted','preparing','ready','out_for_delivery')
        AND (NOT is_group OR submitted_at IS NOT NULL) ORDER BY created_at,id`, [storeId], "operational-orders");
      for (const id of active) orderIds.add(id);
    }
  }
  if (selection.kind === "preferences") await loadMap("foodPreferences", selection.customerId);
  else if (selection.kind === "identity" && selection.operation === "withdrawal-stores") {
    if (!reading || !selection.customerId) throw orderingSelectionError();
    if (selection.assignedStore) await loadMap("customerMemberships", customerMembershipKey(selection.customerId, selection.assignedStore));
    else await loadRows("ordering-customerMemberships", "customer_id=$2", [selection.customerId]);
  }
  else if (selection.kind === "identity") {
    if (selection.superadmin && reading) await projectStores(["id", "siteVisibility", "cashAuthorization"]);
    else if (selection.superadmin) await loadRows("ordering-stores");
    else if (selection.actorEmail) await loadRows("ordering-memberships", "lower(document->'value'->>'email')=lower($2)", [selection.actorEmail]);
  } else if (reading && selection.kind === "site") {
    await projectStores(["id", "name", "orderingSubdomain", "siteVisibility", "headerImageId", "logoImageId", "clientPalette", "logoBackgroundColor", "logoCrop"],
      "document->'value'->>'orderingSubdomain'=$2", [selection.subdomain]);
  } else if (selection.kind === "site") await loadRows("ordering-stores", "document->'value'->>'orderingSubdomain'=$2", [selection.subdomain]);
  else if (selection.kind === "stores") {
    if (reading && selection.operation === "boundaries") {
      if (!selection.storeIds) throw orderingSelectionError();
      await projectStores(["id", "siteVisibility", "slots", "timeZone", "orderSchedule"], "id=ANY($2::text[])",
        [selection.storeIds.map(id => mapRef("stores", id).id)]);
    }
    if (selection.storeIds) for (const id of selection.storeIds) storeIds.add(id);
    else { for (const record of await loadRows("ordering-stores")) storeIds.add(sourcePath(record)[1]); }
  } else if (selection.kind === "operational-board") {
    await loadRows("ordering-delivery-riders", "store_id=$2", [selection.storeId]);
    if (["read", "work", "depart", "settings"].includes(selection.operation)) {
      for (const id of await ids(`SELECT id FROM ordering_entity_order_index WHERE store_id=$1
        AND status IN ('awaiting_acceptance','awaiting_customer','accepted','preparing','ready','out_for_delivery')
        AND (NOT is_group OR submitted_at IS NOT NULL) ORDER BY created_at,id`, [selection.storeId], "operational-orders")) orderIds.add(id);
    }
  } else if (selection.kind === "orders") {
    const clauses = selection.storeId ? ["store_id=$1", [selection.storeId]] as const
      : selection.customerStoreId ? ["customer_id=$1 AND store_id=$2", [selection.actorId ?? "", selection.customerStoreId]] as const
        : ["customer_id=$1", [selection.actorId ?? ""]] as const;
    for (const id of await ids(`SELECT id FROM ordering_entity_order_index WHERE ${clauses[0]} ORDER BY created_at,id`, [...clauses[1]], "orders")) orderIds.add(id);
  } else if (selection.kind === "groups") {
    for (const id of await ids("SELECT id FROM ordering_entity_group_index WHERE store_id=$1 AND visible ORDER BY id", [selection.storeId], "groups")) groupIds.add(id);
  } else if (selection.kind === "provider") {
    const targets = (await connection.query<{ kind: string; entity_id: string }>("SELECT DISTINCT kind,entity_id FROM ordering_entity_provider_targets WHERE provider_id=$1", [selection.providerId ?? ""])).rows;
    observeBatch(hooks, "read", "provider-targets", targets.length);
    for (const target of targets) (target.kind === "order" ? orderIds : groupIds).add(target.entity_id);
    if (selection.referencedId) {
      if ((await ids("SELECT id FROM ordering_entity_order_index WHERE id=$1", [selection.referencedId], "orders")).length) orderIds.add(selection.referencedId);
      if ((await ids("SELECT id FROM ordering_entity_group_index WHERE id=$1", [selection.referencedId], "groups")).length) groupIds.add(selection.referencedId);
    }
    if (orderIds.size) for (const id of await ids("SELECT DISTINCT group_id AS id FROM ordering_entity_group_orders WHERE order_id=ANY($1::text[])", [[...orderIds]], "group-orders")) groupIds.add(id);
  } else if (selection.kind === "delivery" && selection.operation === "dispatch-options") {
    for (const storeId of storeIds) {
      const riders = await loadRows("ordering-delivery-riders", "store_id=$2 AND document->'value'->'active'='true'::jsonb", [storeId]);
      if (riders.length < 2) continue;
      const [lastOrderId] = await ids(`SELECT o.id
        FROM ordering_entity_order_index o
        JOIN ordering_entity_records entry ON entry.namespace='ordering-analytics-entries' AND entry.order_id=o.id
        JOIN ordering_entity_records assignment ON assignment.namespace='ordering-delivery-assignments' AND assignment.id=o.id
        JOIN ordering_entity_records canonical ON canonical.namespace='ordering-orders' AND canonical.id=o.id
        WHERE o.store_id=$1 AND o.status='completed' AND entry.document->'value'->>'status'='completed'
          AND canonical.document->'value'->'cart'->>'mode'='delivery'
          AND entry.document->'value'->>'occurredAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$'
        ORDER BY entry.document->'value'->>'occurredAt' DESC, o.id COLLATE "C" DESC LIMIT 1`, [storeId], "last-completed-delivery");
      if (lastOrderId) {
        await loadMap("orders", lastOrderId);
        await loadRows("ordering-analytics-entries", "order_id=$2", [lastOrderId]);
        const assignment = await get({ namespace: "ordering-delivery-assignments", id: lastOrderId });
        if (assignment) await inject(assignment);
      }
    }
  } else if (selection.kind === "delivery") {
    const riderIds = await ids(`SELECT id FROM ordering_entity_records WHERE namespace='ordering-delivery-riders'${selection.storeId ? " AND store_id=$1" : " AND lower(document->'value'->>'email')=lower($1)"}`, [selection.storeId ?? selection.actorEmail ?? ""], "riders");
    for (const id of riderIds) { const record = await get({ namespace: "ordering-delivery-riders", id }); if (record) await inject(record); }
    if (["deliveries", "assignments"].includes(selection.operation)) {
      const assigned = await ids(`SELECT assignment.id FROM ordering_entity_records assignment
        ${selection.operation === "deliveries" ? "JOIN ordering_entity_order_index target ON target.id=assignment.id" : ""}
        WHERE assignment.namespace='ordering-delivery-assignments' AND assignment.document->'value'->>'riderId'=ANY($1::text[])
        ${selection.operation === "deliveries" ? "AND target.status IN ('ready','out_for_delivery')" : ""}`, [riderIds], "assignments");
      for (const id of assigned) orderIds.add(id);
    }
  } else if (selection.kind === "maintenance") {
    if (["cleanup", "import"].includes(selection.operation)) {
      for (const record of await loadRows("ordering-stores")) storeIds.add(sourcePath(record)[1]);
      for (const storeId of storeIds) await loadMap("menuDrafts", storeId);
    }
    if (selection.operation === "order-targets") for (const id of await ids(`SELECT id FROM ordering_entity_order_index WHERE needs_work${selection.storeId ? " AND store_id=$1" : ""}`, selection.storeId ? [selection.storeId] : [], "orders")) orderIds.add(id);
    if (["group-targets", "group-cleanup"].includes(selection.operation)) for (const id of await ids(`SELECT id FROM ordering_entity_group_index WHERE ${selection.operation === "group-cleanup" ? "TRUE" : "status NOT IN ('submitted','cancelled')"}${selection.storeId ? " AND store_id=$1" : ""}`, selection.storeId ? [selection.storeId] : [], "groups")) groupIds.add(id);
    if (selection.operation === "email-targets") {
      const heads = await ids(`SELECT DISTINCT ON(order_id,recipient_hash) id FROM ordering_entity_email_index WHERE status<>'sent' ORDER BY order_id,recipient_hash,position,id`, [], "email-heads");
      for (const id of heads) { const record = await get({ namespace: "ordering-operationalEmails-messages", id }); if (record) await inject(record); }
    }
  }
  const principalStore = [...storeIds][0];
  if (principalStore && principals.length && ["pricing", "checkout", "group-context", "group"].includes(selection.kind)) {
    activeGroupIds = await ids("SELECT DISTINCT group_id AS id FROM ordering_entity_group_members WHERE store_id=$1 AND principal=ANY($2::text[]) ORDER BY id", [principalStore, principals], "group-memberships");
    for (const id of activeGroupIds) groupIds.add(id);
    if (selection.kind === "group-context" && selection.operation === "create" && selection.creationKey) for (const id of await ids("SELECT group_id AS id FROM ordering_entity_group_creations WHERE store_id=$1 AND principal=ANY($2::text[]) AND request_key=$3", [principalStore, principals, selection.creationKey], "group-creation-requests")) groupIds.add(id);
    for (const principal of principals) await loadMap("groupContexts", plainHash([principal, principalStore]));
    if (selection.actorId) {
      const pending = (await connection.query<{ id: string; is_group: boolean; submitted_at: string | null; payment: string }>("SELECT id,is_group,submitted_at,payment FROM ordering_entity_order_index WHERE customer_id=$1 AND store_id=$2 AND status='pending_payment'", [selection.actorId, principalStore])).rows;
      observeBatch(hooks, "read", "pending-checkouts", pending.length);
      pendingCheckoutOrderIds = pending.map(row => row.id);
      pendingIndividualCheckoutOrderIds = pending.filter(row => !row.is_group && !row.submitted_at && ["processing", "requires_action"].includes(row.payment)).map(row => row.id);
    }
    if (selection.kind === "group-context" && ["create", "join"].includes(selection.operation) || selection.kind === "group" && selection.operation === "join") {
      const operation = selection.operation;
      for (const principal of principals) await loadMap("groupLimits", `${operation}:${principal}`);
      if (selection.networkKey) await loadMap("groupLimits", `${operation}-network:${selection.networkKey}`);
    }
  }
  for (const groupId of groupIds) {
    loadedGroupIds.add(groupId); await loadMap("groups", groupId);
    const group = object(object(state.groups)[groupId]); if (typeof group.storeId === "string") storeIds.add(group.storeId);
    if (!["read", "rename", "edit", "quote"].includes(selection.operation)) {
      for (const id of await ids("SELECT order_id AS id FROM ordering_entity_group_orders WHERE group_id=$1", [groupId], "group-orders")) orderIds.add(id);
    }
    await loadRows("ordering-groupReservations", "group_id=$2", [groupId]);
    if (Array.isArray(group.payments)) for (const payment of group.payments) {
      const paymentId = string(object(payment).id); if (paymentId) await loadMap("groupReservations", paymentId);
    }
    await loadRows("ordering-groupPaymentNotifications", "group_id=$2", [groupId]);
    await loadRows("ordering-operationalEmails-messages", "order_id=$2", [groupId]);
    if (selection.kind === "group" && ["cancel", "refund", "reconcile", "settlement"].includes(selection.operation)) {
      // The awarded line may have been removed while a refund was uncertain.
      await loadRows("ordering-offerActivations", "group_id=$2 AND document#>>'{value,promotion,audience}'='monthly-award'", [groupId]);
    }
  }
  for (const orderId of orderIds) {
    loadedOrderIds.add(orderId); await loadMap("orders", orderId);
    const order = object(object(state.orders)[orderId]); if (typeof order.storeId === "string") storeIds.add(order.storeId);
    for (const field of ["assignments", "issues"]) {
      const record = await get({ namespace: `ordering-delivery-${field}`, id: orderId }); if (record) await inject(record);
    }
    const projectionOnly = selection.kind === "operational-board"
      && (selection.operation === "read" || (selection.operation === "work" && selection.orderId !== orderId));
    if (projectionOnly) continue;
    await loadMap("reservations", orderId); await loadMap("groupCheckouts", orderId);
    for (const addition of Array.isArray(order.additions) ? order.additions : []) {
      const additionId = string(object(addition).id); if (additionId) await loadMap("reservations", additionId);
    }
    const intents = [string(order.providerIntentId), ...(Array.isArray(order.additions) ? order.additions.map(addition => string(object(addition).providerIntentId)) : [])];
    for (const intentId of intents) if (intentId) await loadMap("providerCancellationConfirmations", intentId);
    await loadRows("ordering-promotions-terms", "order_id=$2", [orderId]);
    await loadRows("ordering-promotions-movements", "order_id=$2", [orderId]);
    await loadRows("ordering-analytics-entries", "order_id=$2", [orderId]);
    await loadRows("ordering-operationalEmails-messages", "order_id=$2", [orderId]);
    await loadRows("ordering-orderPush-messages", "order_id=$2", [orderId]);
    if (typeof order.customerId === "string" && typeof order.storeId === "string") await loadRows("ordering-orderPush-subscriptions", "customer_id=$2 AND store_id=$3", [order.customerId, order.storeId]);
  }
  for (const providerId of "providerIds" in selection ? selection.providerIds ?? [] : []) await loadMap("providerCancellationConfirmations", providerId);
  async function loadCalendar(storeId: string) {
    const at = selection.at && Number.isFinite(Date.parse(selection.at)) ? Date.parse(selection.at) : Date.now();
    const from = new Date(at - 2 * 86400000).toISOString().slice(0, 10); const through = new Date(at + 16 * 86400000).toISOString().slice(0, 10);
    await loadRows("ordering-calendar", "store_id=$2 AND document->'sourcePath'->>2 >= $3 AND document->'sourcePath'->>2 <= $4", [storeId, from, through]);
    return { at, from, through };
  }
  const availabilityByStore: Record<string, OrderingAvailability> = {}; const benefitsByStore: Record<string, OrderingBenefitContext> = {};
  const storeRead = { connection, hooks, state, selection, orderIds, reader };
  for (const storeId of storeIds) {
    if (selection.kind === "store" && selection.operation === "duplicate") {
      await loadMap("stores", storeId);
      await loadMap("storeOffers", storeId);
      continue;
    }
    // These lock plans depend on the explicit store/receipt keys and the actor's
    // membership, never on products or draft contents. The locked pass stays complete.
    if (phase === "planning" && selection.kind === "store" && ["save-draft", "access"].includes(selection.operation)) {
      if (selection.actorId) await loadMap("customerMemberships", customerMembershipKey(selection.actorId, storeId));
      continue;
    }
    if (reading && selection.kind === "group-context" && selection.operation === "context" && !groupIds.size) {
      await projectStores(["id"], "id=$2", [mapRef("stores", storeId).id]);
      continue;
    }
    const boundaries = reading && selection.kind === "stores" && selection.operation === "boundaries";
    if (reading && selection.kind === "store" && ["image", "image-upload", "menu-read"].includes(selection.operation)) {
      const fields = selection.operation === "menu-read" ? ["id", "products", "menu"]
        : selection.operation === "image" ? ["id", "siteVisibility"] : ["id"];
      await projectStores(fields, "id=$2", [mapRef("stores", storeId).id], selection.operation === "image");
      await loadRows("ordering-memberships", "store_id=$2", [storeId]);
      if (selection.operation === "image") await loadMap("storeClassification", storeId);
      if (selection.operation === "menu-read") await loadMap("menuDrafts", storeId);
      continue;
    }
    if (boundaries) {
      await loadRows("ordering-coupon", "store_id=$2", [storeId]);
      await loadCalendar(storeId);
      continue;
    }
    if (["classification", "store", "stores", "pricing", "checkout", "order", "group", "group-context"].includes(selection.kind)) {
      await loadMap("storeClassification", storeId);
    }
    if (selection.kind === "classification") {
      await loadRows("ordering-memberships", "store_id=$2", [storeId]);
      await loadMap("stores", storeId);
      continue;
    }
    await loadMap("storeOffers", storeId);
    if (selection.kind === "store-offers" && selection.activationId) await loadMap("offerActivations", selection.activationId);
    const activationIds = new Set<string>();
    for (const id of selection.offerActivationIds ?? []) activationIds.add(id);
    if (selection.kind === "store-offers" && selection.offerAwardList && selection.actorId) {
      const awards = object(object(object(state.storeOffers)[storeId]).monthlyAwards);
      for (const [awardId, award] of Object.entries(awards)) {
        if (object(award).customerId === selection.actorId) activationIds.add(monthlyOfferActivationId(storeId, awardId));
      }
    }
    const inspectOfferLines = (value: unknown) => {
      if (Array.isArray(value)) for (const line of value) { const id = string(object(line).promotionActivationId); if (id) activationIds.add(id); }
    };
    if ("cart" in selection) inspectOfferLines(selection.cart?.lines);
    for (const group of Object.values(object(state.groups))) for (const person of Array.isArray(object(group).participants) ? object(group).participants as JsonValue[] : []) inspectOfferLines(object(person).lines);
    for (const order of Object.values(object(state.orders))) inspectOfferLines(object(object(order).cart).lines);
    for (const activationId of activationIds) await loadMap("offerActivations", activationId);
    if (selection.kind === "customer-membership") {
      await loadRows("ordering-customerPlans", "store_id=$2", [storeId]);
      if (["memberships", "refund"].includes(selection.operation)) await loadRows("ordering-customerMemberships", "store_id=$2", [storeId]);
      else if (selection.customerId) await loadMap("customerMemberships", customerMembershipKey(selection.customerId, storeId));
    }
    await loadRows("ordering-memberships", "store_id=$2", [storeId]);
    if (selection.kind === "order" && ["notes", "read", "authorize"].includes(selection.operation)) continue;
    await loadMap("stores", storeId);
    if (selection.kind === "store" || !reading && ["stores", "pricing", "checkout", "group", "group-context", "order"].includes(selection.kind)) {
      await loadMap("menuDrafts", storeId);
    }
    await loadRows("ordering-promotions-programs", "store_id=$2", [storeId]);
    await loadRows("ordering-coupon", "store_id=$2", [storeId]);
    const promotionState = object(state.promotions); const programs = object(promotionState.programs);
    if (!Object.hasOwn(programs, storeId)) own(programs, storeId, { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 0 });
    own(promotionState, "programs", programs); own(state, "promotions", promotionState);
    availabilityByStore[storeId] = await readAvailability(storeRead, storeId, ordering, await loadCalendar(storeId));
    const benefits = await readBenefits(storeRead, storeId);
    benefitsByStore[storeId] = benefits;
    const { customerId } = benefits;
    if (selection.kind === "promotions" && selection.operation === "wallet" && customerId) await loadRows("ordering-promotions-movements", "store_id=$2 AND customer_id=$3", [storeId, customerId]);
    if (selection.kind === "analytics") await loadRows("ordering-analytics-entries", "store_id=$2", [storeId]);
    if (profiling) await loadRows("ordering-analytics-entries", "store_id=$2 AND order_id=ANY($3::text[])", [storeId, [...orderIds]]);
    if (selection.kind === "email-list") {
      await loadRows("ordering-operationalEmails-messages", "store_id=$2", [storeId]);
      await loadRows("ordering-operationalEmails-revisions", "store_id=$2", [storeId]);
    }
  }
  if (selection.kind === "email") {
    const head = await ids("SELECT id FROM ordering_entity_email_index WHERE order_id=$1 AND recipient_hash=$2 AND status<>'sent' ORDER BY position,id LIMIT 1", [selection.orderId, selection.recipientHash], "email-head");
    for (const id of [...head, ...(selection.messageId ? [selection.messageId] : [])]) { const record = await get({ namespace: "ordering-operationalEmails-messages", id }); if (record) await inject(record); }
  }
  if (selection.kind === "push" && selection.storeId && selection.actorEmail) {
    await loadRows("ordering-delivery-riders", "store_id=$2 AND lower(document->'value'->>'email')=lower($3)", [selection.storeId, selection.actorEmail]);
  }
  if (selection.kind === "push") {
    const predicates: string[] = []; const params: unknown[] = [];
    const filter = (sql: string, value: unknown) => { params.push(value); predicates.push(sql.replace("?", `$${params.length + 1}`)); };
    if (selection.subscriptionId) filter("id=?", selection.subscriptionId);
    else if (selection.endpointHash) filter("id IN(SELECT id FROM ordering_entity_subscription_index WHERE endpoint_hash=?)", selection.endpointHash);
    else if (selection.sessionId) filter("document->'value'->>'sessionId'=?", selection.sessionId);
    else { if (selection.customerId) filter("customer_id=?", selection.customerId); if (selection.storeId) filter("store_id=?", selection.storeId); }
    if (!predicates.length) throw orderingSelectionError();
    await loadRows("ordering-orderPush-subscriptions", predicates.join(" AND "), params);
    if (selection.subscriptionId) {
      const head = await ids("SELECT id FROM ordering_entity_push_index WHERE subscription_id=$1 AND status='pending' ORDER BY position,id LIMIT 1", [selection.subscriptionId], "push-head");
      for (const id of [...head, ...(selection.messageId ? [selection.messageId] : [])]) { const record = await get({ namespace: "ordering-orderPush-messages", id }); if (record) await inject(record); }
    }
  }
  for (const orderId of orderIds) {
    const assignment = object(object(object(state.delivery).assignments)[orderId]); const riderId = string(assignment.riderId);
    if (riderId) { const record = await get({ namespace: "ordering-delivery-riders", id: riderId }); if (record) await inject(record); }
  }
  if (!reading && (selection.kind === "operational-board" || mayFinishDelivery(selection) ||
    selection.kind === "delivery" && ["assign", "activate"].includes(selection.operation))) {
    for (const storeId of storeIds) await loadRows("ordering-orderPush-subscriptions",
      "store_id=$2 AND document->'value'->>'riderId' IS NOT NULL", [storeId]);
  }
  const requestedRiderIds = selection.kind === "order" ? selection.dispatchRiderIds
    : selection.kind === "delivery" && selection.riderId ? [selection.riderId] : undefined;
  for (const id of requestedRiderIds ?? []) {
    const record = await get({ namespace: "ordering-delivery-riders", id });
    if (record) await inject(record);
  }
  // Empty containers are explicit local working sets, never claims of global completeness.
  if (state.promotions) {
    const promotions = document(state.promotions);
    for (const field of ["programs", "coupons", "terms"]) if (!promotions[field]) own(promotions, field, {});
    if (!promotions.movements) own(promotions, "movements", []);
  }
  if (state.operationalEmails) {
    const emails = document(state.operationalEmails); if (!emails.messages) own(emails, "messages", []); if (!emails.revisions) own(emails, "revisions", {});
    const values = emails.messages as JsonDocument[]; values.sort((left, right) => Number(left.sequence) - Number(right.sequence));
    own(emails, "sequence", Math.max(0, ...values.map(value => Number(value.sequence) || 0)));
  }
  if (state.orderPush) { const push = document(state.orderPush); if (!push.subscriptions) own(push, "subscriptions", []); if (!push.messages) own(push, "messages", []); }
  const queues = await readOrderingQueueContexts(connection, orderingQueueSpecs(ordering, selection), hooks);
  let classificationCustomerLinked: boolean | undefined;
  if (selection.kind === "classification" && selection.targetCustomerId) {
    const { rows } = await connection.query<{ linked: boolean }>(`SELECT EXISTS (
      SELECT 1 FROM users u WHERE u.id::text=$2 AND u.id::text IN (${linkedCustomerAccountsSql})
    ) AS linked`, [selection.storeId, selection.targetCustomerId]);
    classificationCustomerLinked = rows[0]?.linked === true;
  }
  let registrationPending = false;
  if (selection.kind === "customer-membership" && selection.operation === "purchase" && selection.requireRegisteredCustomer) {
    // Registration is completed once. Later updates govern new food orders independently.
    const { rows } = await connection.query<{ pending: boolean }>(
      `SELECT u.adult_declared_at IS NULL OR (u.customer_registration_started AND
        (SELECT count(DISTINCT action) FROM customer_document_evidence WHERE user_id=u.id) < 2) AS pending
       FROM users u WHERE u.id=$1 AND lower(u.email)=lower($2) ${phase === "locked" ? "FOR SHARE OF u" : ""}`,
      [selection.customerId, selection.actorEmail]);
    if (!rows[0]) throw new OrderingError("unauthorized", "Accedi di nuovo per continuare.");
    registrationPending = rows[0].pending;
  }
  const context: OrderingContext = { selection, registrationPending, classificationCustomerLinked, loadedOrderIds, loadedGroupIds, createdOrderIds: new Set((selection.creates ?? []).filter(item => item.collection === "orders").map(item => item.id)), createdGroupIds: new Set((selection.creates ?? []).filter(item => item.collection === "groups").map(item => item.id)),
    ...(storeIds.size === 1 ? { availability: availabilityByStore[[...storeIds][0]], benefits: benefitsByStore[[...storeIds][0]] } : {}), availabilityByStore, benefitsByStore,
    activeGroupIds, pendingCheckoutOrderIds, pendingIndividualCheckoutOrderIds, queues };
  Object.defineProperty(state, "__context", { value: context, enumerable: false });
  return { state: ordering, context, records };
}
