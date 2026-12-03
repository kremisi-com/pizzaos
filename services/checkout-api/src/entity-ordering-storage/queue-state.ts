import type { OrderingSql } from "./sql";
import type { OrderingState } from "../ordering-contract";
import type { OrderingContext, OrderingQueueContext, OrderingSelection } from "../ordering-selection";
import type { JsonDocument } from "../persistence";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import { emailQueueId, recipientHash } from "./projections";
import { observeBatch } from "./diagnostics";
const object = (value: unknown): JsonDocument => value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonDocument : {};
const array = (value: unknown): JsonDocument[] => Array.isArray(value) ? value.map(object) : [];
export function orderingQueueSpecs(state: OrderingState, selection: OrderingSelection): Record<string, OrderingQueueContext> {
  const raw = state as unknown as JsonDocument; const queues: Record<string, OrderingQueueContext> = {};
  function email(orderId: string, digest: string) {
    const id = emailQueueId(orderId, digest); queues[`email:${id}`] = { kind: "email", id, orderId, recipientHash: digest, headId: null, pendingCount: 0, nextPosition: 1, membershipGeneration: 0 };
  }
  function push(subscriptionId: string, active = true) { queues[`push:${subscriptionId}`] = { kind: "push", id: subscriptionId, subscriptionId, active, headId: null, pendingCount: 0, nextPosition: 1, membershipGeneration: 0 }; }
  if (selection.kind === "email") email(selection.orderId, selection.recipientHash);
  if (selection.kind === "push" && selection.subscriptionId) push(selection.subscriptionId);
  for (const message of array(object(raw.operationalEmails).messages)) if (typeof message.orderId === "string" && typeof message.recipient === "string") email(message.orderId, recipientHash(message.recipient));
  for (const [orderId, order] of Object.entries(object(raw.orders))) {
    const contact = object(object(order).contact); if (typeof contact.email === "string") email(orderId, recipientHash(contact.email));
  }
  for (const created of selection.creates ?? []) if (created.collection === "orders" && selection.actorEmail) email(created.id, recipientHash(selection.actorEmail));
  for (const [groupId, group] of Object.entries(object(raw.groups))) {
    for (const payment of array(object(group).payments)) {
      const payer = object(payment.actor); if (typeof payer.email === "string") email(groupId, recipientHash(payer.email));
    }
    if (selection.actorEmail) email(groupId, recipientHash(selection.actorEmail));
  }
  for (const created of selection.creates ?? []) if (created.collection === "groups" && selection.actorEmail) email(created.id, recipientHash(selection.actorEmail));
  for (const subscription of array(object(raw.orderPush).subscriptions)) if (typeof subscription.id === "string") push(subscription.id, subscription.active === true);
  return queues;
}
export async function readOrderingQueueContexts(connection: OrderingSql, specs: Record<string, OrderingQueueContext>, hooks: OrderingRepositoryHooks): Promise<Record<string, OrderingQueueContext>> {
  if (!Object.keys(specs).length) return specs;
  const rows = (await connection.query<{ id: string; kind: "email" | "push"; head_id: string | null; next_position: string | null; membership_generation: string | null; pending_count: string; next_attempt_at: string | null; lease_until: string | null }>(`
    SELECT specs.id,specs.kind,queue.head_id,queue.next_position,queue.membership_generation,
      CASE WHEN specs.kind='email' THEN (SELECT count(*) FROM ordering_entity_email_index e WHERE e.order_id=specs."orderId" AND e.recipient_hash=specs."recipientHash" AND e.status<>'sent')
        ELSE (SELECT count(*) FROM ordering_entity_push_index p WHERE p.subscription_id=specs."subscriptionId" AND p.status='pending') END AS pending_count,
      head.document->'value'->>'nextAttemptAt' AS next_attempt_at,head.document->'value'->>'leaseUntil' AS lease_until
    FROM jsonb_to_recordset($1::jsonb) AS specs(id text,kind text,"orderId" text,"recipientHash" text,"subscriptionId" text)
    LEFT JOIN ordering_entity_queues queue ON queue.id=specs.id AND queue.kind=specs.kind
    LEFT JOIN ordering_entity_records head ON head.id=queue.head_id AND head.namespace=CASE WHEN specs.kind='email' THEN 'ordering-operationalEmails-messages' ELSE 'ordering-orderPush-messages' END`, [JSON.stringify(Object.values(specs))])).rows;
  observeBatch(hooks, "read", "queues", rows.length);
  const result: Record<string, OrderingQueueContext> = {};
  for (const row of rows) {
    const queueKey = `${row.kind}:${row.id}`;
    result[queueKey] = { ...specs[queueKey], headId: row.head_id, nextPosition: Number(row.next_position ?? 1), pendingCount: Number(row.pending_count), membershipGeneration: Number(row.membership_generation ?? 0), nextAttemptAt: row.next_attempt_at, leaseUntil: row.lease_until };
  }
  return result;
}
export async function refreshOrderingQueueContext(connection: OrderingSql, state: OrderingState, context: OrderingContext, hooks: OrderingRepositoryHooks) {
  context.queues = await readOrderingQueueContexts(connection, orderingQueueSpecs(state, context.selection), hooks);
}
