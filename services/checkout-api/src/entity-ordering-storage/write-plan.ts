import type { OrderingSql } from "./sql";
import type { OrderingState } from "../ordering-contract";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import type { JsonDocument } from "../persistence";
import { canonicalEntityDocument } from "../persistence";
import { orderingSelectionError } from "../ordering-selection";
import type { SnapshotEntity } from "../ordering-snapshot-conversion";
import { compositeId, encodeCanonicalSnapshot, key, layoutRef, sourcePath } from "./records";
import type { MaterializedOrdering } from "./materialize";
import { observeBatch } from "./materialize";
import { observeDuration, stringifyOrderingValue } from "./diagnostics";
import type { OrderingResource } from "./resources";
import { emailQueueId, recipientHash, projectEmail, projectGroup, projectMovement, projectOrder, projectPush, projectSubscription } from "./projections";

const object = (value: unknown): JsonDocument => value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonDocument : {};
const array = (value: unknown): JsonDocument[] => Array.isArray(value) ? value.map(object) : [];
const equal = (left: unknown, right: unknown) => canonicalEntityDocument({ value: left ?? null }) === canonicalEntityDocument({ value: right ?? null });
const ignored = (entity: SnapshotEntity) => key(entity.ref) === key(layoutRef) || sourcePath(entity).length === 1 || entity.ref.namespace === "ordering-operationalEmails-revisions";
function encode(state: OrderingState) { return new Map(encodeCanonicalSnapshot({ ...state }).filter(entity => !ignored(entity)).map(entity => [key(entity.ref), entity])); }
export interface OrderingWritePlan { changes: { before?: SnapshotEntity; after?: SnapshotEntity }[]; }
export function planOrderingWrite(before: OrderingState, after: OrderingState): OrderingWritePlan {
  const initial = encode(before); const final = encode(after); const changes: OrderingWritePlan["changes"] = [];
  for (const refKey of new Set([...initial.keys(), ...final.keys()])) {
    const previous = initial.get(refKey); const next = final.get(refKey);
    if (!equal(previous?.document, next?.document) || !equal(previous?.dimensions, next?.dimensions)) changes.push({ before: previous, after: next });
  }
  return { changes };
}
function ensureAuthorized(entity: SnapshotEntity, before: OrderingState, after: OrderingState, resources: readonly OrderingResource[]) {
  const exclusive = new Set(resources.filter(resource => resource.mode === "exclusive").map(resource => key(resource.ref)));
  const has = (namespace: string, id: string) => exclusive.has(key({ namespace, id }));
  const path = sourcePath(entity); const field = path[0]; const rawBefore = before as unknown as JsonDocument; const rawAfter = after as unknown as JsonDocument;
  const orderOwned = (id: string) => has("ordering-orders", id);
  const groupOwned = (id: string) => has("ordering-groups", id);
  if (exclusive.has(key(entity.ref))) return;
  if (field === "customerPlans") {
    const value = object(entity.document.value); if (typeof value.storeId === "string" && has("ordering-customer-plan-configuration", value.storeId)) return;
  }
  if (field === "stores") {
    if (has("ordering-stores", path[1])) return;
    const value = object(entity.document.value);
    if (path[2] === "ingredients" && typeof value.id === "string" && has("ordering-stock", compositeId(path[1], value.id))) return;
  }
  if (["menuDrafts", "protectedOrderCalendars"].includes(field) && (has("ordering-stores", path[1]) || has("ordering-menuDrafts", path[1]))) return;
  if (field === "memberships") {
    const value = object(entity.document.value); if (typeof value.storeId === "string" && has("ordering-access", value.storeId)) return;
  }
  if (field === "orders" && orderOwned(path[1])) return;
  if (field === "groups" && groupOwned(path[1])) return;
  if (["reservations", "groupCheckouts"].includes(field)) {
    for (const state of [rawBefore, rawAfter]) for (const [orderId, order] of Object.entries(object(state.orders))) {
      if ((path[1] === orderId || array(object(order).additions).some(addition => addition.id === path[1])) && orderOwned(orderId)) return;
    }
  }
  if (field === "groupReservations") for (const state of [rawBefore, rawAfter]) for (const [groupId, group] of Object.entries(object(state.groups))) if (array(object(group).payments).some(payment => payment.id === path[1]) && groupOwned(groupId)) return;
  if (field === "providerCancellationConfirmations" && [...Object.keys(before.orders), ...Object.keys(after.orders)].some(orderOwned)) return;
  if (field === "promotions") {
    const value = object(entity.document.value);
    if (["programs", "coupons"].includes(path[1]) && has("ordering-promotion-configuration", path[2])) return;
    if (["terms", "movements"].includes(path[1]) && typeof value.orderId === "string" && orderOwned(value.orderId)) return;
    if (path[1] === "terms" && orderOwned(path[2])) return;
  }
  if (field === "analytics" && orderOwned(path[2])) return;
  if (field === "groupPaymentNotifications") {
    const value = object(entity.document.value); if (typeof value.groupId === "string" && groupOwned(value.groupId)) return;
  }
  if (field === "operationalEmails" && path[1] === "messages") {
    const value = object(entity.document.value); if (typeof value.orderId === "string" && (orderOwned(value.orderId) || groupOwned(value.orderId))) return;
    if (typeof value.orderId === "string" && typeof value.recipient === "string" && has("ordering-queue-email", emailQueueId(value.orderId, recipientHash(value.recipient)))) return;
  }
  if (field === "orderPush") {
    const value = object(entity.document.value);
    if (path[1] === "messages" && typeof value.orderId === "string" && orderOwned(value.orderId)) return;
    if (typeof value.subscriptionId === "string" && has("ordering-queue-push", value.subscriptionId)) return;
    if (path[1] === "subscriptions" && (typeof value.id === "string" && has("ordering-subscription", value.id)
      || typeof value.customerId === "string" && typeof value.storeId === "string" && has("ordering-push-recipients", compositeId(value.customerId, value.storeId)))) return;
  }
  if (field === "delivery") {
    const value = object(entity.document.value);
    if (["assignments", "issues"].includes(path[1]) && orderOwned(path[2])) return;
    if (path[1] === "riders" && typeof value.storeId === "string" && has("ordering-rider-list", value.storeId)) return;
  }
  throw orderingSelectionError();
}

function orderProjection(state: OrderingState, id: string): JsonDocument {
  const raw = state as unknown as JsonDocument; const order = object(object(raw.orders)[id]); const quote = object(order.quote);
  const window = order.fulfillmentWindow ? object(order.fulfillmentWindow) : quote;
  const reservationIds = [id, ...array(order.additions).map(value => String(value.id))];
  return { id, refundAttempt: order.refundAttempt ?? null, storeId: order.storeId ?? null, customerId: order.customerId ?? null, status: order.status ?? null, payment: order.payment ?? null,
    submittedAt: order.submittedAt ?? null, providerIntentId: order.providerIntentId ?? null, reservationReleased: order.reservationReleased ?? null,
    slotId: window.slotId ?? null, slotStartsAt: window.slotStartsAt ?? null, createdAt: order.createdAt ?? null, settlement: order.settlement ?? null,
    coupons: object(quote.promotions).coupons ?? [], additions: array(order.additions).map(value => ({ id: value.id ?? null, refundAttempt: value.refundAttempt ?? null, providerIntentId: value.providerIntentId ?? null, payment: value.payment ?? null, applied: value.applied ?? null, reservationReleased: value.reservationReleased ?? null })),
    reservations: Object.fromEntries(reservationIds.filter(ownerId => Object.hasOwn(object(raw.reservations), ownerId)).map(ownerId => [ownerId, object(raw.reservations)[ownerId]])) };
}
function groupProjection(state: OrderingState, id: string): JsonDocument {
  const raw = state as unknown as JsonDocument; const group = object(object(raw.groups)[id]);
  const paymentIds = array(group.payments).map(payment => String(payment.id));
  return { id, revision: group.revision ?? null, storeId: group.storeId ?? null, hostId: group.hostId ?? null, status: group.status ?? null, orderId: group.orderId ?? null,
    previousOrderIds: group.previousOrderIds ?? [], creationKey: group.creationKey ?? null,
    participants: array(group.participants).map(person => ({ actorId: person.actorId ?? null, capabilityHash: person.capabilityHash ?? null, host: person.host ?? null })),
    payments: array(group.payments).map(payment => ({ id: payment.id ?? null, providerId: payment.providerId ?? null, status: payment.status ?? null, refundKey: payment.refundKey ?? null })),
    reservations: Object.fromEntries(paymentIds.filter(ownerId => Object.hasOwn(object(raw.groupReservations), ownerId)).map(ownerId => [ownerId, object(raw.groupReservations)[ownerId]])) };
}
export async function applyOrderingWrite(connection: OrderingSql, materialized: MaterializedOrdering, before: OrderingState, after: OrderingState, resources: readonly OrderingResource[], hooks: OrderingRepositoryHooks): Promise<OrderingWritePlan> {
  const serializationStarted = performance.now();
  const plan = planOrderingWrite(before, after);
  observeDuration(hooks, "entitySerializationCpu", performance.now() - serializationStarted);
  for (const change of plan.changes) ensureAuthorized(change.after ?? change.before!, before, after, resources);
  for (const change of plan.changes) {
    const entity = change.after ?? change.before!; const original = materialized.records.get(key(entity.ref));
    if (!change.after) {
      if (!original) continue;
      const deleted = await connection.query("DELETE FROM ordering_entity_records WHERE namespace=$1 AND id=$2 AND version=$3", [entity.ref.namespace, entity.ref.id, original.version]);
      if (deleted.rowCount !== 1) throw orderingSelectionError();
    } else if (original) {
      const updated = await connection.query(`UPDATE ordering_entity_records SET document=$4::jsonb,store_id=$5,customer_id=$6,order_id=$7,group_id=$8,version=version+1 WHERE namespace=$1 AND id=$2 AND version=$3`, [entity.ref.namespace, entity.ref.id, original.version, stringifyOrderingValue(change.after.document, hooks), change.after.dimensions.storeId ?? null, change.after.dimensions.customerId ?? null, change.after.dimensions.orderId ?? null, change.after.dimensions.groupId ?? null]);
      if (updated.rowCount !== 1) throw orderingSelectionError();
    } else {
      await connection.query(`INSERT INTO ordering_entity_records(namespace,id,version,document,store_id,customer_id,order_id,group_id) VALUES($1,$2,1,$3::jsonb,$4,$5,$6,$7)`, [entity.ref.namespace, entity.ref.id, stringifyOrderingValue(change.after.document, hooks), change.after.dimensions.storeId ?? null, change.after.dimensions.customerId ?? null, change.after.dimensions.orderId ?? null, change.after.dimensions.groupId ?? null]);
    }
    observeBatch(hooks, "write", entity.ref.namespace.replace(/^ordering-/, ""), 1);
  }
  const rawBefore = before as unknown as JsonDocument; const rawAfter = after as unknown as JsonDocument;
  for (const id of new Set([...Object.keys(before.orders), ...Object.keys(after.orders)])) if (!equal(orderProjection(before, id), orderProjection(after, id))) await projectOrder(connection, id, Object.hasOwn(after.orders, id) ? object(object(rawAfter.orders)[id]) : undefined, object(rawAfter.reservations));
  for (const id of new Set([...Object.keys(object(rawBefore.groups)), ...Object.keys(object(rawAfter.groups))])) if (!equal(groupProjection(before, id), groupProjection(after, id))) await projectGroup(connection, id, Object.hasOwn(object(rawAfter.groups), id) ? object(object(rawAfter.groups)[id]) : undefined, object(rawAfter.groupReservations));
  for (const change of plan.changes) {
    const path = sourcePath(change.after ?? change.before!);
    if (path[0] === "promotions" && path[1] === "movements") await projectMovement(connection, change.before ? object(change.before.document.value) : undefined, change.after ? object(change.after.document.value) : undefined);
    if (path[0] === "operationalEmails" && path[1] === "messages" && change.after) await projectEmail(connection, object(change.after.document.value));
    if (path[0] === "orderPush" && path[1] === "messages" && change.after) await projectPush(connection, object(change.after.document.value));
    if (path[0] === "orderPush" && path[1] === "subscriptions" && change.after) await projectSubscription(connection, object(change.after.document.value));
  }
  return plan;
}

/** Shared store metadata is published only after Workflow admission, atomically. */
export async function publishOrderingEmailRevisions(connection: OrderingSql, before: OrderingState, after: OrderingState, hooks: OrderingRepositoryHooks) {
  const initial = object(object((before as unknown as JsonDocument).operationalEmails).revisions);
  const final = object(object((after as unknown as JsonDocument).operationalEmails).revisions);
  for (const storeId of Object.keys(final).sort()) {
    const delta = Number(final[storeId]) - Number(initial[storeId] ?? 0);
    if (!Number.isSafeInteger(delta) || delta < 0) throw orderingSelectionError();
    if (!delta) continue;
    const value = { value: delta, children: {}, sourcePath: ["operationalEmails", "revisions", storeId] };
    await connection.query(`INSERT INTO ordering_entity_records(namespace,id,version,document,store_id) VALUES('ordering-operationalEmails-revisions',$1,1,$2::jsonb,$1)
      ON CONFLICT(namespace,id) DO UPDATE SET version=ordering_entity_records.version+1,
        document=jsonb_set(ordering_entity_records.document,'{value}',to_jsonb((ordering_entity_records.document->>'value')::bigint+$3::bigint))`, [storeId, JSON.stringify(value), delta]);
    observeBatch(hooks, "write", "operationalEmails", 1);
  }
}

/** Local queue order and the admin's store-wide publication order are distinct. */
export async function publishOrderingEmailSequences(connection: OrderingSql, plan: OrderingWritePlan, after: OrderingState, hooks: OrderingRepositoryHooks) {
  const byStore = new Map<string, SnapshotEntity[]>();
  for (const change of plan.changes) if (!change.before && change.after?.ref.namespace === "ordering-operationalEmails-messages") {
    const value = object(change.after.document.value); const storeId = String(value.storeId);
    const messages = byStore.get(storeId) ?? []; messages.push(change.after); byStore.set(storeId, messages);
  }
  for (const [storeId, messages] of [...byStore].sort(([left], [right]) => left.localeCompare(right))) {
    await connection.query("INSERT INTO ordering_entity_email_store_sequence(store_id,next_sequence) VALUES($1,1) ON CONFLICT DO NOTHING", [storeId]);
    const next = (await connection.query<{ next_sequence: string }>("UPDATE ordering_entity_email_store_sequence SET next_sequence=next_sequence+$2 WHERE store_id=$1 RETURNING next_sequence", [storeId, messages.length])).rows[0];
    const start = Number(next.next_sequence) - messages.length;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(start + messages.length)) throw orderingSelectionError();
    for (const [index, entity] of messages.entries()) {
      const value = object(entity.document.value); const queuePosition = value.queuePosition ?? value.sequence; const sequence = start + index;
      await connection.query(`UPDATE ordering_entity_records SET document=jsonb_set(jsonb_set(document,'{value,sequence}',to_jsonb($3::bigint)),'{value,queuePosition}',to_jsonb($4::bigint)) WHERE namespace=$1 AND id=$2`, [entity.ref.namespace, entity.ref.id, sequence, queuePosition]);
      const stateMessages = array(object((after as unknown as JsonDocument).operationalEmails).messages);
      const stateMessage = stateMessages.find(message => message.id === value.id);
      if (stateMessage) { stateMessage.sequence = sequence; stateMessage.queuePosition = queuePosition; }
      observeBatch(hooks, "write", "operationalEmails", 1);
    }
  }
}
