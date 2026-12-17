import { nextShiftCheck } from "../planning-time";
import type { OperationalSettings } from "@pizzaos/domain";
import { createHash } from "node:crypto";
import type { RuntimeJobKind, RuntimeJobSpec } from "./contract";
import type { OrderingQueueContext } from "../ordering-selection";

type Row = Readonly<Record<string, unknown>>;
export function record(value: unknown): Row { return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : {}; }
function rows(value: unknown): Row[] { return Array.isArray(value) ? value.map(record) : Object.values(record(value)).map(record); }
function text(value: unknown): string | undefined { return typeof value === "string" && value.length > 0 ? value : undefined; }
function hash(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function paymentState(value: Row) {
  return [value.id, value.status, value.payment, value.method, value.providerIntentId, value.providerId,
    value.refundId, value.refundAttempt, value.refundKey, value.expiresAt, value.reservationExpiresAt,
    value.reservationReleased, value.applied];
}
function pending(value: Row): boolean {
  return ["processing", "requires_action", "refund_pending"].includes(String(value.payment ?? value.status));
}
function due(instant: number, dates: unknown[]): string {
  const valid = dates.filter((date): date is string => typeof date === "string").map(Date.parse).filter(Number.isFinite);
  return new Date(Math.max(instant, Math.min(...valid))).toISOString();
}
function retryAt(instant: number, dates: unknown[] = []): string { return due(instant, [new Date(instant + 30_000).toISOString(), ...dates]); }

/** Pure work projection. Cosmetic state never changes an economic job generation. */
export function planRuntimeJobs(snapshot: Row, now: Date, queueMetadata?: Readonly<Record<string, OrderingQueueContext>>): RuntimeJobSpec[] {
  const instant = now.getTime();
  if (!Number.isFinite(instant)) throw new Error("Data pianificazione non valida.");
  const jobs: RuntimeJobSpec[] = [];
  const add = (kind: RuntimeJobKind, entityId: string, dueAt: string, semantic: unknown, relatedId?: string) => {
    jobs.push({ key: hash([kind, entityId, relatedId ?? null]), kind, entityId, ...(relatedId ? { relatedId } : {}), dueAt, fingerprint: hash([kind, entityId, relatedId ?? null, semantic]) });
  };
  const orders = record(snapshot.orders);
  for (const member of rows(snapshot.customerMemberships)) {
    const customerId = text(member.customerId); const storeId = text(member.storeId);
    if (!customerId || !storeId || member.status === "refunded" || member.status === "expired" && !(member.refundRequestId && member.refundFailed !== true)) continue;
    const endsAt = text(member.endsAt);
    const unresolved = Boolean(member.refundRequestId) && member.refundFailed !== true || Boolean(member.cancelRequestId) && member.cancelAtPeriodEnd !== true;
    add("customer-membership", customerId, member.status === "active" && endsAt && !unresolved ? due(instant, [endsAt]) : retryAt(instant),
      [member.id, member.status, member.reference, member.startsAt, endsAt, member.cancelAtPeriodEnd, member.cancelRequestId, member.refundRequestId, member.refundFailed], storeId);
  }
  const cancellations = record(snapshot.providerCancellationConfirmations);
  const unconfirmedFailedPayment = (payment: Row): boolean => {
    const intentId = text(payment.providerIntentId);
    return payment.payment === "failed" && intentId !== undefined && cancellations[intentId] !== true;
  };
  for (const order of rows(orders)) {
    const id = text(order.id);
    if (!id) continue;
    const additions = rows(order.additions);
    const uncertain = order.status === "pending_payment" || order.payment === "refund_pending"
      || (order.status === "cancelled" && unconfirmedFailedPayment(order))
      || additions.some(addition => pending(addition) || order.status === "cancelled" && unconfirmedFailedPayment(addition));
    const acceptance = order.status === "awaiting_acceptance" ? text(order.acceptanceDeadline) : undefined;
    if (!uncertain && order.status === "ready" && record(order.cart).mode === "delivery") {
      const store = record(record(snapshot.stores)[String(order.storeId)]);
      const settings = store.operationalSettings as OperationalSettings | undefined;
      if (settings?.planning?.enabled) {
        const at = nextShiftCheck(settings, text(store.timeZone), now);
        add("order", id, at, ["ready", settings.week, settings.exceptions, store.timeZone]);
      }
    }
    if (!uncertain && !acceptance) continue;
    const dates = [order.reservationExpiresAt, acceptance, ...additions.map(item => item.reservationExpiresAt)];
    add("order", id, uncertain ? retryAt(instant, dates) : due(instant, [acceptance]),
      [order.status, paymentState(order), acceptance, additions.map(paymentState)]);
  }
  for (const group of rows(snapshot.groups)) {
    const id = text(group.id);
    if (!id) continue;
    const payments = rows(group.payments);
    for (const payment of payments) {
      const paymentId = text(payment.id);
      if (!paymentId || payment.method === "cash" || !pending(payment)) continue;
      if (payment.kind === "balance" && payment.status !== "refund_pending") continue;
      add("group-payment", id, retryAt(instant, [payment.expiresAt]), paymentState(payment), paymentId);
    }
    if (group.frozen && !group.checkoutCompleted) add("group-checkout", id, retryAt(instant), [true, group.status, group.orderId]);
    const orderId = text(group.orderId);
    if (orderId) {
      const order = record(orders[orderId]);
      if (Object.keys(order).length) add("group-settlement", id, now.toISOString(),
        [order.status, order.submittedAt, paymentState(order), order.settlement, rows(order.additions).map(paymentState), payments.map(paymentState)], orderId);
    }
  }
  if (queueMetadata !== undefined) {
    for (const queue of Object.values(queueMetadata)) {
      if (!queue.headId || queue.pendingCount === 0 || queue.kind === "push" && queue.active === false) continue;
      const next = Math.max(instant, Date.parse(queue.nextAttemptAt ?? "") || 0, Date.parse(queue.leaseUntil ?? "") || 0);
      if (queue.kind === "email" && queue.orderId && queue.recipientHash) add("email", queue.orderId, new Date(next).toISOString(), queue.membershipGeneration, queue.recipientHash);
      else if (queue.kind === "push" && queue.subscriptionId) add("push", queue.subscriptionId, new Date(next).toISOString(), queue.membershipGeneration);
      else throw new Error("Metadati della coda durevole incompleti.");
    }
    return jobs.sort((left, right) => left.key.localeCompare(right.key));
  }
  const emailQueues = new Map<string, Row[]>();
  for (const message of rows(record(snapshot.operationalEmails).messages)) {
    const orderId = text(message.orderId); const recipient = text(message.recipient);
    if (!orderId || !recipient || message.status === "sent") continue;
    const recipientHash = createHash("sha256").update(recipient.trim().toLowerCase()).digest("hex");
    const key = JSON.stringify([orderId, recipientHash]);
    const queue = emailQueues.get(key) ?? []; queue.push(message); emailQueues.set(key, queue);
  }
  for (const [key, queue] of emailQueues) {
    queue.sort((left, right) => Number(left.sequence) - Number(right.sequence));
    const first = queue[0];
    const [orderId, recipientHash] = JSON.parse(key) as [string, string];
    const next = Math.max(instant, Date.parse(String(first.nextAttemptAt)) || 0, Date.parse(String(first.leaseUntil)) || 0);
    // The membership of a queue changes its generation. Claim/retry fields are owned by its running job.
    add("email", orderId, new Date(next).toISOString(), queue.map(item => [item.id, item.sequence]), recipientHash);
  }
  const pushQueues = new Map<string, Row[]>();
  const push = record(snapshot.orderPush);
  const activePush = new Set(rows(push.subscriptions).filter(item => item.active === true).map(item => item.id));
  for (const message of rows(push.messages)) {
    const subscriptionId = text(message.subscriptionId);
    if (!subscriptionId || message.status !== "pending" || !activePush.has(subscriptionId)) continue;
    const queue = pushQueues.get(subscriptionId) ?? []; queue.push(message); pushQueues.set(subscriptionId, queue);
  }
  for (const [subscriptionId, queue] of pushQueues) {
    const first = queue[0];
    const next = Math.max(instant, Date.parse(String(first.nextAttemptAt)) || 0, Date.parse(String(first.leaseUntil)) || 0);
    add("push", subscriptionId, new Date(next).toISOString(), queue.map(item => item.id));
  }
  return jobs.sort((left, right) => left.key.localeCompare(right.key));
}
