import type { Pool } from "pg";
import type { OrderingRepository, OrderingService } from "../ordering-contract";
import type { GroupOrderingService } from "../group/group-service";
import { record } from "./planner";
import { OrderingError } from "../ordering-error";
import { readOrdering } from "../ordering-read";
import { stripeReference } from "../stripe-account-reference";

export interface VerifiedStripeEvent {
  id: string;
  type: string;
  livemode: boolean;
  account?: string;
  data: { object: unknown };
}

/** The caller must verify Stripe's signature against the original request bytes first. */
export function createTargetedStripeWebhook(options: {
  pool: Pool; repository: OrderingRepository; service: OrderingService; groups: GroupOrderingService;
  environment: "test" | "production";
  /** Without durable background jobs, a terminal event must remain retryable after a failed provider read. */
  requireTerminalReceipt?: boolean;
}) {
  return async (event: VerifiedStripeEvent): Promise<void> => {
    if (event.livemode !== (options.environment === "production")) {
      throw Object.assign(new Error("Evento di pagamento non valido per questo ambiente."), { code: "invalid_input", statusCode: 400 });
    }
    if (!/^(?:payment_intent\.|refund\.|charge\.refund(?:ed$|\.))/.test(event.type)) return;
    if ((await options.pool.query("SELECT id FROM runtime_stripe_events WHERE id=$1", [event.id])).rowCount) return;
    const remote = record(event.data.object);
    const rawPaymentId = typeof remote.payment_intent === "string" ? remote.payment_intent
      : String(remote.id ?? "").startsWith("pi_") ? String(remote.id) : undefined;
    const paymentId = rawPaymentId ? stripeReference(rawPaymentId, event.account) : undefined;
    const referencedId = record(remote.metadata).individualOrderId;
    const targets = await readOrdering(options.repository, state => {
      const orders = Object.values(state.orders).filter(order => order.id === referencedId && (
        order.stripeAccount === event.account || order.additions?.some(addition => addition.stripeAccount === event.account)
      )
        || paymentId && (order.providerIntentId === paymentId || order.additions?.some(addition => addition.providerIntentId === paymentId))).map(order => order.id);
      const groups = Object.entries(record(record(state).groups)).flatMap(([id, value]) => {
        const group = record(value);
        const payments = Array.isArray(group.payments) ? group.payments.map(record) : [];
        const selected = payments.filter(payment => paymentId && payment.providerId === paymentId
          || id === referencedId && payment.stripeAccount === event.account && ["processing", "requires_action", "refund_pending"].includes(String(payment.status)));
        return selected.length || orders.includes(String(group.orderId)) ? [{ id, paymentIds: selected.map(payment => String(payment.id)) }] : [];
      });
      return { orders, groups };
    }, { kind: "provider", operation: "lookup", providerId: paymentId, referencedId: typeof referencedId === "string" ? referencedId : undefined });
    const terminal = /^payment_intent\.(succeeded|payment_failed|canceled)$/.test(event.type)
      || event.type === "charge.refunded"
      || event.type.startsWith("refund.") && ["succeeded", "failed", "canceled"].includes(String(remote.status));
    for (const id of targets.orders) {
      await options.service.reconcileJob(id);
      if (options.requireTerminalReceipt && terminal && paymentId) {
        const pending = await readOrdering(options.repository, state => {
          const order = state.orders[id];
          if (!order) return true;
          return [order, ...(order.additions ?? [])].some(attempt =>
            (attempt.providerIntentId === paymentId || !attempt.providerIntentId && id === referencedId)
            && ["requires_action", "processing", "refund_pending"].includes(attempt.payment));
        }, { kind: "order", operation: "reconcile", orderId: id });
        if (pending) throw new OrderingError("service_unavailable", "Pagamento ancora in verifica.");
      }
    }
    for (const group of targets.groups) {
      for (const id of group.paymentIds) await options.groups.reconcileJob("group-payment", group.id, id);
      await options.groups.reconcileJob("group-settlement", group.id);
    }
    // A crash before this receipt merely repeats idempotent reconciliation.
    await options.pool.query("INSERT INTO runtime_stripe_events (id) VALUES ($1) ON CONFLICT DO NOTHING", [event.id]);
  };
}
