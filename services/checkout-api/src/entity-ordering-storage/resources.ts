import { createHash } from "node:crypto";
import type { OrderingSql } from "./sql";
import type { EntityRef } from "../persistence";
import type { OrderingSelection } from "../ordering-selection";
import { mayFinishDelivery, orderingSelectionError } from "../ordering-selection";
import { compositeId, key, mapRef } from "./records";
import type { MaterializedOrdering } from "./materialize";
import { customerMembershipKey } from "../customer-memberships";

export interface OrderingResource { ref: EntityRef; mode: "shared" | "exclusive"; }
import { array, object } from "./document-fields";

export function recoversOrderingRequest(materialized: MaterializedOrdering): boolean {
  const { state, context: { selection } } = materialized; const raw = object(state);
  if (selection.kind === "checkout") return (selection.requests ?? []).some(request => request.collection === "idempotency" && Object.hasOwn(state.idempotency, request.key));
  if (selection.kind === "order" && selection.operation === "addition") return (selection.requests ?? []).some(request => request.collection === "additionIdempotency" && Object.hasOwn(object(raw.additionIdempotency), request.key));
  if (selection.kind === "group" && selection.operation === "pay-share" && selection.paymentRequestKey && selection.actorId) return array(object(object(raw.groups)[selection.groupId]).payments).some(payment => payment.kind === "share" && object(payment.actor).id === selection.actorId && payment.clientKey === selection.paymentRequestKey);
  return false;
}
export function selectionIsValid(input: OrderingSelection | undefined): asserts input is OrderingSelection {
  if (!input || typeof input !== "object" || typeof input.kind !== "string" || typeof input.operation !== "string") throw orderingSelectionError();
  const operations: Record<string, readonly string[]> = {
    "customer-of-month": ["rank", "award"],
    classification: ["read", "write"],
    "store-offers": ["read", "write", "activate"],
    identity: ["session", "withdrawal-stores"], preferences: ["read", "save"], "customer-membership": ["plans", "save-plan", "publish", "current", "purchase", "reconcile", "cancel", "memberships", "refund"], site: ["lookup"], stores: ["catalogs", "boundaries"],
    store: ["catalog", "menu-read", "workspace", "save", "save-draft", "remove-draft", "publish", "update-published", "update-suggestions", "ingredient-preview", "ingredient-remove", "access", "image", "image-upload", "invite", "site-visibility", "cash-orders", "duplicate"],
    pricing: ["quote", "preflight", "cart-prices"], checkout: ["lookup", "reserve"], order: ["read", "authorize", "notes", "transition", "reconcile", "addition-quote", "addition", "refund"],
    "operational-board": ["read", "setup", "settings", "work", "depart", "reschedule"],
    orders: ["history"], "group-context": ["context", "assert-individual", "create", "join", "transfer", "leave", "link"],
    group: ["tenant", "read", "edit", "rename", "join", "transfer", "leave", "cancel", "close", "quote", "pay-share", "checkout", "recover", "refund", "settlement", "reconcile", "prices"],
    groups: ["operations"], promotions: ["configuration", "save-program", "save-coupon", "wallet", "completions", "automatic-coupon"], email: ["claim", "finalize", "status"], "email-list": ["overview"],
    push: ["configuration", "subscribe", "unsubscribe", "deactivate-session", "claim", "finalize"],
    delivery: ["session", "deliveries", "riders", "invite", "activate", "assignments", "dispatch-options", "assign", "failure"], analytics: ["report"], provider: ["lookup"],
    maintenance: ["order-targets", "group-targets", "email-targets", "group-cleanup", "bootstrap", "import", "cleanup"]
  };
  if (!operations[input.kind]?.includes(input.operation)) throw orderingSelectionError();
  const required: Partial<Record<OrderingSelection["kind"], readonly string[]>> = { "operational-board": ["storeId"], preferences: ["customerId"], site: ["subdomain"], store: ["storeId"], pricing: ["storeId"], checkout: ["storeId"], order: ["orderId"], "group-context": ["storeId"], group: ["groupId"], groups: ["storeId"], promotions: ["storeId"], email: ["orderId", "recipientHash"], "email-list": ["storeId"], analytics: ["storeId"] };
  if (input.kind === "classification" && (typeof input.storeId !== "string" || !input.storeId)) throw orderingSelectionError();
  if (input.kind === "customer-of-month" && (typeof input.storeId !== "string" || !input.storeId)) throw orderingSelectionError();
  for (const field of required[input.kind] ?? []) {
    const value: unknown = Reflect.get(input, field);
    if (typeof value !== "string" || !value) throw orderingSelectionError();
  }
  for (const field of ["requests", "creates", "principals"] as const) if (input[field] !== undefined && !Array.isArray(input[field])) throw orderingSelectionError();
  if (input.plan && (!Array.isArray(input.plan.ingredientIds) || !Array.isArray(input.plan.slotIds) || typeof input.plan.configurationRevision !== "string")) throw orderingSelectionError();
}
/** Planning reads may discover identities; authoritative callbacks are never replayed. */
export function orderingResources(materialized: MaterializedOrdering): OrderingResource[] {
  const { state, context } = materialized; const selection = context.selection;
  const resources = new Map<string, OrderingResource>();
  function add(ref: EntityRef, mode: "shared" | "exclusive" = "exclusive") {
    const current = resources.get(key(ref)); if (!current || mode === "exclusive") resources.set(key(ref), { ref, mode });
  }
  const raw = object(state);
  const stores = object(raw.stores); const groups = object(raw.groups); const orders = object(raw.orders);
  if (recoversOrderingRequest(materialized)) {
    for (const request of selection.requests ?? []) add(mapRef(request.collection, request.key));
    if (selection.kind === "order") add(mapRef("orders", selection.orderId));
    if (selection.kind === "group") add(mapRef("groups", selection.groupId));
    return [...resources.values()].sort((left, right) => key(left.ref).localeCompare(key(right.ref)));
  }
  const storeScopes = new Set([...Object.keys(stores), ...Object.values(orders).flatMap(order => typeof object(order).storeId === "string" ? [String(object(order).storeId)] : []), ...("storeId" in selection && selection.storeId ? [selection.storeId] : [])]);
  const noEffects = selection.kind === "order" && ["notes", "read", "authorize", "addition-quote"].includes(selection.operation)
    || selection.kind === "group" && ["read", "rename", "edit", "quote", "close"].includes(selection.operation);
  addStoreResources();
  addOperations();
  addEconomicResources();
  addDeliveryAndNotifications();
  return [...resources.values()].sort((left, right) => Buffer.compare(Buffer.from(left.ref.namespace), Buffer.from(right.ref.namespace)) || Buffer.compare(Buffer.from(left.ref.id), Buffer.from(right.ref.id)));

  function addStoreResources() {
    for (const storeId of storeScopes) {
      if (["classification", "store", "stores", "pricing", "checkout", "order", "group", "group-context"].includes(selection.kind)) {
        add(mapRef("storeClassification", storeId), selection.kind === "classification" && selection.operation === "write" ? "exclusive" : "shared");
      }
      const maintenanceEdit = selection.kind === "maintenance" && ["cleanup", "import"].includes(selection.operation);
      const edit = maintenanceEdit || (selection.kind === "operational-board" && selection.operation === "settings") || selection.kind === "store" && !["workspace", "access", "ingredient-preview"].includes(selection.operation);
      add(mapRef("stores", storeId), edit ? "exclusive" : "shared");
      if ((object(object(object(stores[storeId]).operationalSettings).planning).enabled === true ||
          object(object(stores[storeId]).orderSchedule).services) &&
          ["checkout","order","group","operational-board"].includes(selection.kind)) {
        add({ namespace: "ordering-production", id: storeId });
        add({ namespace: "ordering-rider-list", id: storeId }, "shared");
      }
      if (mayFinishDelivery(selection) || selection.kind === "operational-board" && selection.operation === "work"
        || selection.kind === "delivery" && ["activate", "assign"].includes(selection.operation)) {
        add({ namespace: "ordering-production", id: storeId });
        add({ namespace: "ordering-rider-list", id: storeId }, "shared");
      }
      if (selection.kind === "operational-board" && selection.operation === "depart" ||
        selection.kind === "order" && selection.action === "complete" ||
        selection.kind === "delivery" && selection.operation === "assign") {
        add({ namespace: "ordering-rider-list", id: storeId });
      }
      const awarding = selection.kind === "customer-of-month" && selection.operation === "award";
      add(mapRef("storeOffers", storeId), awarding || selection.kind === "store-offers" && selection.operation === "write" || selection.kind === "store" && ["publish", "save", "duplicate"].includes(selection.operation) ? "exclusive" : "shared");
      add({ namespace: "ordering-access", id: storeId }, selection.kind === "store" && selection.operation === "invite" ? "exclusive" : "shared");
      add({ namespace: "ordering-promotion-configuration", id: storeId }, awarding || selection.kind === "promotions" && ["save-program", "save-coupon", "automatic-coupon"].includes(selection.operation) ? "exclusive" : "shared");
      if (selection.kind === "promotions" && selection.operation === "automatic-coupon" && selection.customerId) add({ namespace: "ordering-customer-completion", id: compositeId(storeId, selection.customerId) });
      if (selection.kind === "store" && ["save-draft", "remove-draft", "publish", "update-published", "update-suggestions", "ingredient-remove", "save"].includes(selection.operation)) add(mapRef("menuDrafts", storeId));
      if (maintenanceEdit) add(mapRef("menuDrafts", storeId));
      for (const principal of ["checkout", "group", "group-context"].includes(selection.kind) ? [...new Set([...(selection.principals ?? []), ...(selection.actorId ? [`actor:${selection.actorId}`] : [])])] : []) {
        add({ namespace: "ordering-cart-context", id: compositeId(principal, storeId) });
        // The persisted pointer key uses the original group's hash convention.
        const pointer = requirePointer(principal, storeId);
        add(mapRef("groupContexts", pointer));
        if (selection.kind === "group-context" && ["create", "join"].includes(selection.operation) || selection.kind === "group" && selection.operation === "join") add(mapRef("groupLimits", `${selection.operation}:${principal}`));
      }
      if ((selection.kind === "group-context" && ["create", "join"].includes(selection.operation) || selection.kind === "group" && selection.operation === "join") && selection.networkKey) add(mapRef("groupLimits", `${selection.operation}-network:${selection.networkKey}`));
    }
  }

  function addOperations() {
    for (const request of selection.requests ?? []) add(mapRef(request.collection, request.key));
    for (const id of Object.keys(object(raw.offerActivations))) add(mapRef("offerActivations", id));
    for (const id of selection.offerActivationIds ?? []) add(mapRef("offerActivations", id));
    if (selection.kind === "store-offers" && selection.activationId) add(mapRef("offerActivations", selection.activationId));
    if (selection.kind === "customer-membership") {
      add({ namespace: "ordering-customer-plan-configuration", id: selection.storeId }, ["save-plan", "publish"].includes(selection.operation) ? "exclusive" : "shared");
      if (selection.customerId) add(mapRef("customerMemberships", customerMembershipKey(selection.customerId, selection.storeId)));
    }
    for (const [memberKey] of Object.entries(object(raw.customerMemberships))) add(mapRef("customerMemberships", memberKey));
    if (["checkout", "pricing", "group"].includes(selection.kind) && selection.actorId) for (const storeId of storeScopes) add(mapRef("customerMemberships", customerMembershipKey(selection.actorId, storeId)));
    for (const orderId of context.loadedOrderIds) {
      const capacityOnly = selection.kind === "operational-board" && selection.operation === "work" && selection.orderId !== orderId;
      add(mapRef("orders", orderId), capacityOnly ? "shared" : "exclusive");
      const order = object(orders[orderId]);
      if (selection.kind === "order" && !["read", "authorize", "notes", "addition-quote"].includes(selection.operation) && typeof order.storeId === "string" && typeof order.customerId === "string") add({ namespace: "ordering-customer-completion", id: compositeId(order.storeId, order.customerId) });
    }
    for (const groupId of context.loadedGroupIds) add(mapRef("groups", groupId));
    for (const created of selection.creates ?? []) {
      if (created.collection === "orders" || created.collection === "groups") add(mapRef(created.collection, created.id));
      else if (created.ownerId) add(mapRef(created.collection === "additions" ? "orders" : "groups", created.ownerId));
    }
    if (selection.kind === "operational-board") {
      add({ namespace: "ordering-production", id: selection.storeId });
      if (selection.operation === "reschedule" && selection.orderId && selection.slotId) {
        const order = object(orders[selection.orderId]);
        const current = object(order.fulfillmentWindow).slotId ?? object(order.quote).slotId;
        add({ namespace: "ordering-slot", id: compositeId(selection.storeId, selection.slotId) });
        if (typeof current === "string") add({ namespace: "ordering-slot", id: compositeId(selection.storeId, current) });
      }
    }
    if (!noEffects) for (const queue of Object.values(context.queues ?? {})) add({ namespace: `ordering-queue-${queue.kind}`, id: queue.id });
  }

  function addEconomicResources() {
    const economic = !noEffects && (selection.kind === "order" || selection.kind === "group") || selection.kind === "checkout" && selection.operation === "reserve"
      || selection.kind === "operational-board" && ["work", "depart", "reschedule"].includes(selection.operation);
    if (selection.plan) {
      const storeId = "storeId" in selection && selection.storeId ? selection.storeId : Object.keys(stores)[0];
      if (!storeId) throw orderingSelectionError();
      for (const id of selection.plan.ingredientIds) add({ namespace: "ordering-stock", id: compositeId(storeId, id) });
      for (const id of selection.plan.slotIds) add({ namespace: "ordering-slot", id: compositeId(storeId, id) });
      for (const id of selection.plan.couponIds ?? []) add({ namespace: "ordering-coupon-use", id: compositeId(storeId, id) });
      if (selection.plan.walletCustomerId) add({ namespace: "ordering-wallet", id: compositeId(storeId, selection.plan.walletCustomerId) });
    }
    if (economic) {
      for (const [orderId, inputOrder] of Object.entries(orders)) {
        if (selection.kind === "operational-board" && selection.operation === "work" && selection.orderId !== orderId) continue;
        const order = object(inputOrder); const storeId = String(order.storeId); const quote = object(order.quote);
        const ownIds = [orderId, ...array(order.additions).map(addition => String(addition.id))];
        for (const ownerId of ownIds) for (const ingredientId of Object.keys(object(object(object(raw.reservations)[ownerId]).ingredients))) add({ namespace: "ordering-stock", id: compositeId(storeId, ingredientId) });
        const slotId = object(order.fulfillmentWindow).slotId ?? quote.slotId;
        if (typeof slotId === "string") add({ namespace: "ordering-slot", id: compositeId(storeId, slotId) });
        for (const coupon of array(object(quote.promotions).coupons)) if (typeof coupon.id === "string") add({ namespace: "ordering-coupon-use", id: compositeId(storeId, coupon.id) });
        if (typeof order.customerId === "string") add({ namespace: "ordering-wallet", id: compositeId(storeId, order.customerId) });
      }
      for (const group of Object.values(groups).map(object)) for (const payment of array(group.payments)) {
        const reservation = object(object(raw.groupReservations)[String(payment.id)]);
        for (const ingredientId of Object.keys(object(reservation.recipe))) add({ namespace: "ordering-stock", id: compositeId(String(group.storeId), ingredientId) });
      }
    }
  }

  function addDeliveryAndNotifications() {
    for (const order of Object.values(orders).map(object)) if (typeof order.customerId === "string" && typeof order.storeId === "string") add({ namespace: "ordering-push-recipients", id: compositeId(order.customerId, order.storeId) }, "shared");
    // An operator dispatch can only write against its expected assignment. A rider
    // appearing after the order lock was planned is read to detect that conflict.
    const dispatchRiders = selection.kind === "order" ? selection.dispatchRiderIds : undefined;
    for (const id of dispatchRiders ?? []) add({ namespace: "ordering-rider", id }, "shared");
    if (!dispatchRiders) for (const rider of Object.values(object(object(raw.delivery).riders)).map(object)) {
      if (typeof rider.id === "string") add({ namespace: "ordering-rider", id: rider.id },
        (selection.kind === "operational-board" && selection.operation === "depart")
        || (selection.kind === "order" && selection.action === "complete")
        || selection.kind === "delivery" && ["activate", "assign"].includes(selection.operation) && selection.riderId === rider.id ? "exclusive" : "shared");
    }
    if (selection.kind === "preferences") add(mapRef("foodPreferences", selection.customerId));
    if (selection.kind === "delivery" && ["invite", "activate"].includes(selection.operation) && selection.storeId) add({ namespace: "ordering-rider-list", id: selection.storeId });
    if (selection.kind === "push") {
      if (selection.endpointHash) add({ namespace: "ordering-push-endpoint", id: selection.endpointHash });
      if (selection.customerId && selection.storeId) add({ namespace: "ordering-push-recipients", id: compositeId(selection.customerId, selection.storeId) });
      if (selection.sessionId) add({ namespace: "ordering-push-session", id: selection.sessionId });
      for (const subscriber of array(object(raw.orderPush).subscriptions)) if (typeof subscriber.id === "string") { add({ namespace: "ordering-subscription", id: subscriber.id }); add({ namespace: "ordering-queue-push", id: subscriber.id }); }
    }
  }
}
const requirePointer = (principal: string, storeId: string) => createHash("sha256").update(JSON.stringify([principal, storeId])).digest("hex");

export async function acquireOrderingResources(connection: OrderingSql, resources: readonly OrderingResource[]) {
  if (!resources.length) return;
  const refs = [resources.map(resource => resource.ref.namespace), resources.map(resource => resource.ref.id)];
  await connection.query(`INSERT INTO ordering_entity_resources(namespace,id) SELECT namespace,id FROM unnest($1::text[],$2::text[]) AS refs(namespace,id)
    ORDER BY namespace COLLATE "C",id COLLATE "C" ON CONFLICT DO NOTHING`, refs);
  for (let start = 0; start < resources.length;) {
    const mode = resources[start].mode; let end = start + 1;
    while (end < resources.length && resources[end].mode === mode) end++;
    const batch = resources.slice(start, end); const clause = mode === "shared" ? "FOR SHARE" : "FOR UPDATE";
    await connection.query(`SELECT namespace,id FROM ordering_entity_resources WHERE (namespace,id) IN (SELECT * FROM unnest($1::text[],$2::text[])) ORDER BY namespace COLLATE "C",id COLLATE "C" ${clause}`, [batch.map(resource => resource.ref.namespace), batch.map(resource => resource.ref.id)]);
    start = end;
  }
}
export function resourcesCover(held: readonly OrderingResource[], required: readonly OrderingResource[]): boolean {
  const modes = new Map(held.map(resource => [key(resource.ref), resource.mode]));
  return required.every(resource => modes.get(key(resource.ref)) === "exclusive" || resource.mode === "shared" && modes.get(key(resource.ref)) === "shared");
}
