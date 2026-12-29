// @vitest-environment node
import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { createStripeMembershipProvider, type StripeMembershipGateway, type StripeMembershipIntent, type StripeMembershipSubscription } from "./stripe";
import type { CustomerPlan } from "@pizzaos/domain";

const plan: CustomerPlan = { id: "plan", name: "Offerta scelta", revision: 1, published: true, recurring: false, months: 1, priceCents: 1500, kind: "percent", value: 1000, productIds: [], orderLimit: null };
const input = { membershipId: "membership", customerId: "customer", email: "customer@example.test", storeId: "store", requestId: "purchase-request", plan };
function client(): StripeMembershipGateway {
  return {
    paymentIntents: { create: async () => ({ id: "pi_membership" }), retrieve: async () => intent() },
    customers: { create: async () => ({ id: "cus_membership" }) }, products: { create: async () => ({ id: "prod_membership" }) },
    subscriptions: { create: async () => ({ id: "sub_membership" }), retrieve: async () => subscription(), update: async () => undefined, cancel: async () => undefined },
    invoices: { retrieve: async () => ({ id: "in_frozen", paid: true, payment_intent: "pi_frozen" }) },
    refunds: { create: async () => ({ id: "re_period" }), retrieve: async () => ({ id: "re_period", status: "succeeded" }) }
  };
}
function intent(status: Stripe.PaymentIntent.Status = "requires_payment_method"): StripeMembershipIntent {
  return { id: "pi_membership", status, created: Date.parse("2027-01-31T12:00:00Z") / 1000, metadata: { months: "1" }, latest_charge: null, client_secret: "transient-secret" };
}
function subscription(): StripeMembershipSubscription {
  return { id: "sub_membership", status: "active", current_period_start: 1798804800, current_period_end: 1801483200, cancel_at_period_end: false,
    latest_invoice: { id: "in_current", paid: true, payment_intent: intent("succeeded") } };
}
describe("adapter Stripe piani, senza rete", () => {
  it("crea un pagamento carta idempotente e restituisce il secret soltanto finché serve", async () => {
    const stripe = client();
    const create = vi.spyOn(stripe.paymentIntents, "create").mockResolvedValue(intent());
    const retrieve = vi.spyOn(stripe.paymentIntents, "retrieve").mockResolvedValue(intent());
    const provider = createStripeMembershipProvider(stripe);
    const first = await provider.create(input); const second = await provider.create(input);
    expect(first).toMatchObject({ reference: "pi:pi_membership", status: "pending", clientSecret: "transient-secret", startsAt: null, endsAt: null });
    expect(second).toEqual(first);
    expect(create.mock.calls[0]?.[0]).toMatchObject({ amount: 1500, currency: "eur", payment_method_types: ["card"], metadata: { pizzaosKind: "customer-membership", membershipId: "membership", customerId: "customer", storeId: "store" } });
    expect(create.mock.calls[0]?.[1]).toEqual(create.mock.calls[1]?.[1]);
    retrieve.mockResolvedValue(intent("succeeded"));
    expect(await provider.read(first.reference)).toMatchObject({ status: "active", startsAt: "2027-01-31T12:00:00.000Z", endsAt: "2027-02-28T12:00:00.000Z" });
    expect(await provider.read(first.reference)).not.toHaveProperty("clientSecret");
  });
  it("identifica i tentativi iniziali mai perfezionati per card e abbonamenti", async () => {
    const stripe = client();
    vi.spyOn(stripe.paymentIntents, "retrieve").mockResolvedValue(intent("canceled"));
    vi.spyOn(stripe.subscriptions, "retrieve").mockResolvedValue({ ...subscription(), status: "incomplete_expired" });
    const provider = createStripeMembershipProvider(stripe);
    for (const reference of ["pi:pi_membership", "sub:sub_membership:in_initial"]) {
      expect(await provider.read(reference)).toMatchObject({ status: "expired", initialPaymentAbandoned: true });
    }
  });
  it("congela il prezzo ricorrente e prepara un PaymentIntent confermabile con Stripe Elements", async () => {
    const stripe = client();
    vi.spyOn(stripe.customers, "create").mockResolvedValue({ id: "cus_membership" });
    vi.spyOn(stripe.products, "create").mockResolvedValue({ id: "prod_membership" });
    const create = vi.spyOn(stripe.subscriptions, "create").mockResolvedValue(subscription());
    const pending = subscription(); pending.status = "incomplete";
    pending.latest_invoice = { id: "in_initial", paid: false, payment_intent: intent() };
    vi.spyOn(stripe.subscriptions, "retrieve").mockResolvedValue(pending);
    const provider = createStripeMembershipProvider(stripe);
    expect(await provider.create({ ...input, plan: { ...plan, recurring: true, months: 3 } })).toMatchObject({ status: "pending", clientSecret: "transient-secret", reference: "sub:sub_membership:in_initial" });
    expect(create.mock.calls[0]?.[0]).toMatchObject({ customer: "cus_membership", payment_behavior: "default_incomplete", payment_settings: { save_default_payment_method: "on_subscription" }, items: [{ price_data: { product: "prod_membership", currency: "eur", unit_amount: 1500, recurring: { interval: "month", interval_count: 3 } } }] });
  });
  it("rimborsa la fattura congelata e rilegge l'esito anche se la risposta idempotente iniziale era pending", async () => {
    const stripe = client();
    const invoice = vi.spyOn(stripe.invoices, "retrieve").mockResolvedValue({ id: "in_frozen", paid: true, payment_intent: "pi_frozen" });
    const refund = vi.spyOn(stripe.refunds, "create").mockResolvedValue({ id: "re_period" });
    vi.spyOn(stripe.refunds, "retrieve").mockResolvedValue({ id: "re_period", status: "succeeded" });
    vi.spyOn(stripe.subscriptions, "cancel").mockResolvedValue(subscription());
    vi.spyOn(stripe.subscriptions, "retrieve").mockResolvedValue(subscription());
    const result = await createStripeMembershipProvider(stripe).refund("sub:sub_membership:in_frozen", "refund-request");
    expect(invoice).toHaveBeenCalledWith("in_frozen", { expand: ["payment_intent"] });
    expect(refund.mock.calls[0]?.[0]).toEqual({ payment_intent: "pi_frozen" });
    expect(result).toMatchObject({ status: "refunded", cancelAtPeriodEnd: true });
  });
  it("distingue il fallimento definitivo da un rimborso pending senza dichiarare revoca", async () => {
    const stripe = client();
    vi.spyOn(stripe.paymentIntents, "retrieve").mockResolvedValue(intent("succeeded"));
    vi.spyOn(stripe.refunds, "retrieve").mockResolvedValue({ id: "re_period", status: "failed" });
    const result = await createStripeMembershipProvider(stripe).refund("pi:pi_membership", "refund-failed");
    expect(result).toMatchObject({ status: "active", refundFailed: true });
  });
});
