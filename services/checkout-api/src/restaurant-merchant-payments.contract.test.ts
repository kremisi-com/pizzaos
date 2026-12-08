// @vitest-environment node
import type Stripe from "stripe";
import type { CustomerPlan } from "@pizzaos/domain";
import { describe, expect, it, vi } from "vitest";
import { createStripeOrderingPayments } from "./stripe-payments";
import { createStripeMembershipProvider, type StripeMembershipGateway } from "./customer-memberships/stripe";

const firstMerchant = "acct_first";
const secondMerchant = "acct_second";
const stripeIntentId = "pi_MerchantIntent";
const stripeRefundId = "re_MerchantRefund";

function orderingProvider() {
  const stripe = {
    paymentIntents: {
      create: vi.fn(async () => ({ id: stripeIntentId, status: "requires_action", client_secret: "action-secret" })),
      retrieve: vi.fn(async () => ({ id: stripeIntentId, status: "succeeded", client_secret: "unused-secret" })),
      cancel: vi.fn(async () => ({ id: stripeIntentId, status: "canceled" }))
    },
    refunds: {
      list: vi.fn(async () => ({ data: [], has_more: false })),
      create: vi.fn(async () => ({ id: stripeRefundId, status: "pending" })),
      retrieve: vi.fn(async () => ({ id: stripeRefundId, status: "succeeded" }))
    }
  };
  return { stripe, payments: createStripeOrderingPayments(stripe as unknown as Stripe) };
}

describe("incassi Stripe sul conto della pizzeria", () => {
  it("conserva il conto originario in conferma, riconciliazione e rimborso, anche dopo il riavvio", async () => {
    const initial = orderingProvider();
    const intent = await initial.payments.create({ orderId: "order-1", totalCents: 1600, key: "charge-1", stripeAccount: firstMerchant });
    expect(intent).toMatchObject({ status: "requires_action", clientSecret: "action-secret", stripeAccount: firstMerchant });
    expect(initial.stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1600, currency: "eur" }),
      expect.objectContaining({ stripeAccount: firstMerchant, idempotencyKey: "charge-1" })
    );

    const restarted = orderingProvider();
    expect(await restarted.payments.read(intent.id)).toMatchObject({ id: intent.id, status: "paid" });
    expect(restarted.stripe.paymentIntents.retrieve).toHaveBeenCalledWith(stripeIntentId, expect.objectContaining({ stripeAccount: firstMerchant }));
    const refund = await restarted.payments.refund({ intentId: intent.id, amountCents: 600, key: "refund-1" });
    expect(refund.status).toBe("pending");
    expect(restarted.stripe.refunds.list).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: stripeIntentId }), expect.objectContaining({ stripeAccount: firstMerchant }));
    expect(restarted.stripe.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: stripeIntentId, amount: 600 }),
      expect.objectContaining({ stripeAccount: firstMerchant, idempotencyKey: "refund-1" })
    );
    expect(await restarted.payments.readRefund(refund.id)).toMatchObject({ id: refund.id, status: "succeeded" });
    expect(restarted.stripe.refunds.retrieve).toHaveBeenCalledWith(stripeRefundId, expect.objectContaining({ stripeAccount: firstMerchant }));
    await restarted.payments.cancel(intent.id);
    expect(restarted.stripe.paymentIntents.cancel).toHaveBeenCalledWith(stripeIntentId, expect.anything(), expect.objectContaining({ stripeAccount: firstMerchant }));
  });

  it("mantiene distinti i riferimenti di due pizzerie e dei pagamenti legacy", async () => {
    const { payments, stripe } = orderingProvider();
    const request = { orderId: "order", totalCents: 1600, key: "charge" };
    const first = await payments.create({ ...request, stripeAccount: firstMerchant });
    const second = await payments.create({ ...request, stripeAccount: secondMerchant });
    const legacy = await payments.create(request);
    expect(new Set([first.id, second.id, legacy.id]).size).toBe(3);
    expect(legacy).not.toHaveProperty("stripeAccount");
    await Promise.all([payments.read(first.id), payments.read(second.id), payments.read(legacy.id)]);
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith(stripeIntentId, expect.objectContaining({ stripeAccount: firstMerchant }));
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith(stripeIntentId, expect.objectContaining({ stripeAccount: secondMerchant }));
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith(stripeIntentId);
  });

  it("crea anche il piano ricorrente del cliente sul conto della sede e rimborsa lì la fattura acquistata", async () => {
    const plan: CustomerPlan = {
      id: "plan-a", name: "Piano cliente", revision: 1, published: true, recurring: true, months: 1,
      priceCents: 1500, kind: "percent", value: 1000, productIds: [], orderLimit: null
    };
    const initialInvoice = { id: "in_initial", paid: false, payment_intent: {
      id: "pi_initial", status: "requires_payment_method" as const, client_secret: "membership-action-secret", created: 1798804800, metadata: { months: "1" }, latest_charge: null
    } };
    const subscription = {
      id: "sub_customer", status: "incomplete" as const, current_period_start: 1798804800, current_period_end: 1801483200,
      cancel_at_period_end: false, latest_invoice: initialInvoice
    };
    const stripe = {
      paymentIntents: { create: vi.fn(async () => ({ id: "pi_initial" })), retrieve: vi.fn(async () => initialInvoice.payment_intent) },
      products: { create: vi.fn(async () => ({ id: "prod_customer" })) },
      customers: { create: vi.fn(async () => ({ id: "cus_customer" })) },
      subscriptions: {
        create: vi.fn(async () => subscription), retrieve: vi.fn(async () => subscription),
        update: vi.fn(async () => undefined), cancel: vi.fn(async () => undefined)
      },
      invoices: { retrieve: vi.fn(async () => ({ ...initialInvoice, paid: true, payment_intent: "pi_initial" })) },
      refunds: { create: vi.fn(async () => ({ id: "re_customer" })), retrieve: vi.fn(async () => ({ id: "re_customer", status: "succeeded" })) }
    } satisfies StripeMembershipGateway;
    const provider = createStripeMembershipProvider(stripe);
    const result = await provider.create({ membershipId: "membership-a", customerId: "customer-a", email: "customer@example.test", storeId: "store-a", requestId: "charge-a", plan, stripeAccount: firstMerchant });
    expect(result).toMatchObject({ status: "pending", clientSecret: "membership-action-secret", stripeAccount: firstMerchant });
    for (const create of [stripe.products.create, stripe.customers.create, stripe.subscriptions.create]) {
      expect(create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ stripeAccount: firstMerchant }));
    }
    const restarted = createStripeMembershipProvider(stripe);
    expect(await restarted.refund(result.reference, "refund-a")).toMatchObject({ status: "refunded" });
    expect(stripe.invoices.retrieve).toHaveBeenCalledWith("in_initial", expect.anything(), expect.objectContaining({ stripeAccount: firstMerchant }));
    expect(stripe.refunds.create).toHaveBeenCalledWith({ payment_intent: "pi_initial" }, expect.objectContaining({ stripeAccount: firstMerchant }));
    expect(stripe.refunds.retrieve).toHaveBeenCalledWith("re_customer", expect.objectContaining({ stripeAccount: firstMerchant }));
  });
});
