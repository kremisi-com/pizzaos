import { createHash } from "node:crypto";
import type Stripe from "stripe";
import type { MembershipProvider, MembershipProviderState } from "./contract";
import { OrderingError } from "../ordering-service";

export interface StripeMembershipIntent {
  id: string; status: Stripe.PaymentIntent.Status; created: number; metadata: Stripe.Metadata;
  latest_charge: string | Pick<Stripe.Charge, "created" | "refunded"> | null; client_secret: string | null;
}
export interface StripeMembershipInvoice { id: string; paid: boolean; payment_intent: string | StripeMembershipIntent | null; }
export interface StripeMembershipSubscription {
  id: string; status: Stripe.Subscription.Status; current_period_start: number; current_period_end: number;
  cancel_at_period_end: boolean; latest_invoice: string | StripeMembershipInvoice | null;
}
/** Only the provider operations used by this adapter; a real Stripe client satisfies it. */
export interface StripeMembershipGateway {
  paymentIntents: {
    create(input: Stripe.PaymentIntentCreateParams, options?: Stripe.RequestOptions): Promise<{ id: string }>;
    retrieve(id: string, input: Stripe.PaymentIntentRetrieveParams): Promise<StripeMembershipIntent>;
  };
  customers: { create(input: Stripe.CustomerCreateParams, options?: Stripe.RequestOptions): Promise<{ id: string }> };
  products: { create(input: Stripe.ProductCreateParams, options?: Stripe.RequestOptions): Promise<{ id: string }> };
  subscriptions: {
    create(input: Stripe.SubscriptionCreateParams, options?: Stripe.RequestOptions): Promise<{ id: string }>;
    retrieve(id: string, input: Stripe.SubscriptionRetrieveParams): Promise<StripeMembershipSubscription>;
    update(id: string, input: Stripe.SubscriptionUpdateParams, options?: Stripe.RequestOptions): Promise<unknown>;
    cancel(id: string, input: Stripe.SubscriptionCancelParams, options?: Stripe.RequestOptions): Promise<unknown>;
  };
  invoices: { retrieve(id: string, input: Stripe.InvoiceRetrieveParams): Promise<StripeMembershipInvoice> };
  refunds: {
    create(input: Stripe.RefundCreateParams, options?: Stripe.RequestOptions): Promise<{ id: string }>;
    retrieve(id: string): Promise<{ id: string; status: Stripe.Refund["status"] }>;
  };
}

const key = (operation: string, value: unknown) => `customer-membership:${operation}:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
function addMonths(timestamp: number, months: number): string {
  const date = new Date(timestamp * 1000); const day = date.getUTCDate(); date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate(); date.setUTCDate(Math.min(day, last)); return date.toISOString();
}
function reference(value: string) {
  const [kind, id, invoiceId] = value.split(":"); if (!["pi", "sub"].includes(kind) || !id) throw new OrderingError("invalid_input", "Riferimento pagamento non valido."); return { kind, id, invoiceId };
}
/** Server-only Stripe Billing/PaymentIntent adapter. No secret is retained in state. */
export function createStripeMembershipProvider(stripe: StripeMembershipGateway): MembershipProvider {
  async function single(id: string): Promise<MembershipProviderState> {
    const intent = await stripe.paymentIntents.retrieve(id, { expand: ["latest_charge"] });
    const charge = typeof intent.latest_charge === "object" ? intent.latest_charge : null;
    const start = charge?.created ?? intent.created;
    return { reference: `pi:${intent.id}`, status: charge?.refunded ? "refunded" : intent.status === "succeeded" ? "active" : intent.status === "canceled" ? "expired" : "pending",
      startsAt: intent.status === "succeeded" ? new Date(start * 1000).toISOString() : null,
      endsAt: intent.status === "succeeded" ? addMonths(start, Number(intent.metadata.months)) : null,
      cancelAtPeriodEnd: true, ...(intent.client_secret && intent.status !== "succeeded" && intent.status !== "canceled" ? { clientSecret: intent.client_secret } : {}) };
  }
  async function recurring(id: string): Promise<MembershipProviderState> {
    const subscription = await stripe.subscriptions.retrieve(id, { expand: ["latest_invoice.payment_intent"] });
    const invoice = typeof subscription.latest_invoice === "object" ? subscription.latest_invoice : null;
    const intent = invoice && typeof invoice.payment_intent === "object" ? invoice.payment_intent : null;
    const active = subscription.status === "active" && invoice?.paid === true;
    return { reference: `sub:${subscription.id}${invoice ? `:${invoice.id}` : ""}`, status: active ? "active" : ["canceled", "incomplete_expired"].includes(subscription.status) ? "expired" : ["past_due", "unpaid", "paused"].includes(subscription.status) ? "past_due" : "pending",
      startsAt: active || subscription.status !== "incomplete" ? new Date(subscription.current_period_start * 1000).toISOString() : null,
      endsAt: active || subscription.status !== "incomplete" ? new Date(subscription.current_period_end * 1000).toISOString() : null,
      cancelAtPeriodEnd: subscription.cancel_at_period_end,
      ...(intent?.client_secret && intent.status !== "succeeded" ? { clientSecret: intent.client_secret } : {}) };
  }
  async function read(value: string): Promise<MembershipProviderState> { const ref = reference(value); return ref.kind === "pi" ? single(ref.id) : recurring(ref.id); }
  return {
    async create(input) {
      const metadata = { pizzaosKind: "customer-membership", membershipId: input.membershipId, customerId: input.customerId, storeId: input.storeId, months: String(input.plan.months) };
      if (!input.plan.recurring) {
        const intent = await stripe.paymentIntents.create({ amount: input.plan.priceCents, currency: "eur", payment_method_types: ["card"], metadata }, { idempotencyKey: key("purchase", [input.customerId, input.storeId, input.requestId]) });
        return single(intent.id);
      }
      const customer = await stripe.customers.create({ email: input.email, metadata: { pizzaosKind: "customer-membership", customerId: input.customerId, storeId: input.storeId } }, { idempotencyKey: key("customer", [input.customerId, input.storeId]) });
      const product = await stripe.products.create({ name: input.plan.name, metadata }, { idempotencyKey: key("product", input.membershipId) });
      const subscription = await stripe.subscriptions.create({ customer: customer.id, items: [{ price_data: { product: product.id, currency: "eur", unit_amount: input.plan.priceCents, recurring: { interval: "month", interval_count: input.plan.months } } }],
        payment_behavior: "default_incomplete", payment_settings: { payment_method_types: ["card"], save_default_payment_method: "on_subscription" }, metadata,
        expand: ["latest_invoice.payment_intent"] }, { idempotencyKey: key("purchase", [input.customerId, input.storeId, input.requestId]) });
      return recurring(subscription.id);
    },
    read,
    async cancel(value, requestId) {
      const ref = reference(value); if (ref.kind !== "sub") return read(value);
      await stripe.subscriptions.update(ref.id, { cancel_at_period_end: true }, { idempotencyKey: key("cancel", [value, requestId]) }); return read(value);
    },
    async refund(value, requestId) {
      const ref = reference(value); let intentId = ref.id;
      if (ref.kind === "sub") {
        const subscription = ref.invoiceId ? null : await stripe.subscriptions.retrieve(ref.id, { expand: ["latest_invoice.payment_intent"] });
        const invoice = ref.invoiceId ? await stripe.invoices.retrieve(ref.invoiceId, { expand: ["payment_intent"] }) : typeof subscription?.latest_invoice === "object" ? subscription.latest_invoice : null;
        const intent = invoice?.payment_intent; intentId = typeof intent === "string" ? intent : intent?.id ?? "";
      }
      if (!intentId) throw new OrderingError("payment_unresolved", "Pagamento del periodo non disponibile.");
      const created = await stripe.refunds.create({ payment_intent: intentId }, { idempotencyKey: key("refund", [value, requestId]) });
      const refund = await stripe.refunds.retrieve(created.id);
      if (refund.status === "failed" || refund.status === "canceled") return { ...(await read(value)), refundFailed: true };
      if (refund.status !== "succeeded") return read(value);
      if (ref.kind === "sub") await stripe.subscriptions.cancel(ref.id, {}, { idempotencyKey: key("refund-cancel", [value, requestId]) });
      return { ...(await read(value)), status: "refunded", cancelAtPeriodEnd: true };
    }
  };
}
