// @vitest-environment node
import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { createConnectTipWebhook, createStripeTipProvider } from "./stripe";

const tipId = "e8f65370-a8ae-4945-93e3-a923521ea6db";
function intent(status: Stripe.PaymentIntent.Status): Stripe.Response<Stripe.PaymentIntent> {
  return {
    id: "pi_tip", object: "payment_intent", amount: 301, currency: "eur", status, client_secret: "pi_tip_secret_example",
    metadata: { pizzaosDeliveryTipId: tipId }, latest_charge: null, capture_method: "automatic", confirmation_method: "automatic",
    amount_capturable: 0, amount_received: 0, application: null, application_fee_amount: null, automatic_payment_methods: null,
    canceled_at: null, cancellation_reason: null, created: 1796644800, customer: null, description: null, invoice: null,
    last_payment_error: null, livemode: false, next_action: null, on_behalf_of: null, payment_method: null,
    payment_method_configuration_details: null, payment_method_options: null, payment_method_types: ["card"], processing: null,
    receipt_email: null, review: null, setup_future_usage: null, shipping: null, source: null, statement_descriptor: null,
    statement_descriptor_suffix: null, transfer_data: null, transfer_group: null,
    lastResponse: { headers: {}, requestId: "req_tip", statusCode: 200 },
  };
}

describe("Stripe Connect per le mance", () => {
  it("usa l'account del locale e la chiave del tentativo per l'addebito diretto", async () => {
    const stripe = new Stripe("sk_test_fixture");
    const create = vi.spyOn(stripe.paymentIntents, "create").mockResolvedValue(intent("requires_action"));
    const provider = createStripeTipProvider(stripe);
    await expect(provider.create({ account: "acct_roma", tipId, amountCents: 301 })).resolves.toMatchObject({
      id: "pi_tip", tipId, amountCents: 301, status: "action", authenticationRequired: true, clientSecret: "pi_tip_secret_example"
    });
    expect(create).toHaveBeenCalledWith(
      { amount: 301, currency: "eur", metadata: { pizzaosDeliveryTipId: tipId }, payment_method_types: ["card"] },
      { stripeAccount: "acct_roma", idempotencyKey: `delivery-tip:${tipId}` }
    );
  });

  it("verifica la firma sul corpo originale e inoltra solo eventi dell'ambiente corretto", async () => {
    const stripe = new Stripe("sk_test_fixture");
    const providerEvent = vi.fn(async () => {});
    const secret = "whsec_fixture";
    const webhook = createConnectTipWebhook(stripe, secret, false, { providerEvent });
    const object = intent("succeeded");
    const message = (account?: string, livemode = false) => JSON.stringify({
      id: "evt_tip", type: "payment_intent.succeeded", account, livemode, data: { object }
    }, null, 2);
    const signature = (payload: string) => stripe.webhooks.generateTestHeaderString({ payload, secret });
    const raw = message("acct_roma");
    await webhook(Buffer.from(raw), signature(raw));
    expect(providerEvent).toHaveBeenCalledWith("acct_roma", "pi_tip", tipId);
    await expect(webhook(Buffer.from(raw + " "), signature(raw))).rejects.toMatchObject({ code: "invalid_input" });
    for (const payload of [message(), message("acct_roma", true)]) {
      await expect(webhook(Buffer.from(payload), signature(payload))).rejects.toMatchObject({ code: "invalid_input" });
    }
    expect(providerEvent).toHaveBeenCalledTimes(1);
  });
});
