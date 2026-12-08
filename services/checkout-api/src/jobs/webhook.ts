import type { Pool } from "pg";
import type { OrderingRepository, OrderingService } from "../ordering-contract";
import type { GroupOrderingService } from "../group/group-service";
import { record } from "./planner";
import { readOrdering } from "../ordering-read";

export interface VerifiedStripeEvent {
  id: string;
  type: string;
  livemode: boolean;
  account?: string | null;
  data: { object: unknown };
}

/** The caller must verify Stripe's signature against the original request bytes first. */
export function createTargetedStripeWebhook(options: {
  pool: Pool; repository: OrderingRepository; service: OrderingService; groups: GroupOrderingService;
  environment: "test" | "production";
}) {
  return async (event: VerifiedStripeEvent): Promise<void> => {
    if (event.livemode !== (options.environment === "production")) {
      throw Object.assign(new Error("Evento di pagamento non valido per questo ambiente."), { code: "invalid_input", statusCode: 400 });
    }
    if (!/^(?:payment_intent\.|refund\.|charge\.refund(?:ed$|\.))/.test(event.type)) return;
    if ((await options.pool.query("SELECT id FROM runtime_stripe_events WHERE id=$1", [event.id])).rowCount) return;
    const remote = record(event.data.object);
    const paymentId = typeof remote.payment_intent === "string" ? remote.payment_intent
      : String(remote.id ?? "").startsWith("pi_") ? String(remote.id) : undefined;
    const accountId = event.account ?? undefined;
    const referencedId = accountId ? undefined : record(remote.metadata).individualOrderId;
    const matchesAccount = (account: unknown) => (account ?? undefined) === accountId;
    const targets = await readOrdering(options.repository, state => {
      const orders = Object.values(state.orders).filter(order =>
        (matchesAccount(order.stripeAccount) && (order.id === referencedId || paymentId && order.providerIntentId === paymentId))
        || (paymentId && order.additions?.some(addition => matchesAccount(addition.stripeAccount) && addition.providerIntentId === paymentId))).map(order => order.id);
      const groups = Object.entries(record(record(state).groups)).flatMap(([id, value]) => {
        const group = record(value);
        const payments = Array.isArray(group.payments) ? group.payments.map(record) : [];
        const selected = payments.filter(payment => matchesAccount(payment.stripeAccount) && (paymentId && payment.providerId === paymentId
          || id === referencedId && ["processing", "requires_action", "refund_pending"].includes(String(payment.status))));
        return selected.length || orders.includes(String(group.orderId)) ? [{ id, paymentIds: selected.map(payment => String(payment.id)) }] : [];
      });
      return { orders, groups };
    }, { kind: "provider", operation: "lookup", providerId: paymentId, referencedId: typeof referencedId === "string" ? referencedId : undefined });
    for (const id of targets.orders) await options.service.reconcileJob(id);
    for (const group of targets.groups) {
      for (const id of group.paymentIds) await options.groups.reconcileJob("group-payment", group.id, id);
      await options.groups.reconcileJob("group-settlement", group.id);
    }
    if (!targets.orders.length && !targets.groups.length) return;
    // Economic writes carry their own admitted jobs. A crash before this receipt merely repeats idempotent reconciliation.
    await options.pool.query("INSERT INTO runtime_stripe_events (id) VALUES ($1) ON CONFLICT DO NOTHING", [event.id]);
  };
}
