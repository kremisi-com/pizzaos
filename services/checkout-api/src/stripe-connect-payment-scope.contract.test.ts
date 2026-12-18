// @vitest-environment node
import Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { createStripeOrderingPayments } from "./stripe-payments";

const accountA = "acct_sedeA";
const accountB = "acct_sedeB";
const intentId = "pi_ordine";
const refundId = "re_ordine";
const checkout = { orderId: "order-a", totalCents: 1200, key: "payment:order-a" };
const refundKey = "refund:order-a";

function fixture() {
  const intent = { id: intentId, status: "requires_action", client_secret: "secret_conferma", last_payment_error: null };
  const refund = { id: refundId, status: "succeeded", metadata: { pizzaosOperationKey: refundKey } };
  const sdk = {
    accounts: { retrieveCapability: vi.fn(async () => ({ status: "active" })) },
    paymentIntents: {
      create: vi.fn<(...args: unknown[]) => Promise<typeof intent>>(async () => intent),
      retrieve: vi.fn<(...args: unknown[]) => Promise<typeof intent>>(async () => intent),
      cancel: vi.fn<(...args: unknown[]) => Promise<typeof intent>>(async () => ({ ...intent, status: "canceled" })),
    },
    refunds: {
      list: vi.fn<(...args: unknown[]) => Promise<{ data: typeof refund[]; has_more: boolean }>>(async () => ({ data: [], has_more: false })),
      create: vi.fn<(...args: unknown[]) => Promise<typeof refund>>(async () => refund),
      retrieve: vi.fn<(...args: unknown[]) => Promise<typeof refund>>(async () => refund),
    },
  };
  return {
    sdk, intent, refund,
    payments: createStripeOrderingPayments(sdk as unknown as Stripe),
  };
}

describe("ambito Stripe degli incassi e dei rimborsi", () => {
  it("limita Satispay al conto attivo e riconcilia il rimborso senza cambiare conto", async () => {
    const { sdk, payments, refund } = fixture();
    expect(await payments.acceptsSatispay?.(accountA)).toBe(true);
    expect(sdk.accounts.retrieveCapability).toHaveBeenCalledWith(accountA, "satispay_payments", expect.anything());
    sdk.accounts.retrieveCapability.mockResolvedValueOnce({ status: "pending" }).mockRejectedValueOnce(new Error());
    expect(await payments.acceptsSatispay?.(accountB)).toBe(false);
    expect(await payments.acceptsSatispay?.(accountB)).toBe(false);
    for (const extra of [{}, { stripeAccount: accountA, totalCents: 49 }, { stripeAccount: accountA, totalCents: 100_000_000 }]) {
      await expect(payments.create({ ...checkout, wallet: "satispay", ...extra })).rejects.toMatchObject({ definitive: true });
    }
    expect(sdk.paymentIntents.create).not.toHaveBeenCalled();
    const charge = await payments.create({ ...checkout, wallet: "satispay", stripeAccount: accountA });
    expect(sdk.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({
      amount: 1200, currency: "eur", payment_method_types: ["satispay"]
    }), { stripeAccount: accountA, idempotencyKey: checkout.key });
    refund.status = "pending";
    const pending = await payments.refund({ intentId: charge.id, amountCents: 300, key: refundKey });
    expect(pending.status).toBe("pending");
    refund.status = "failed";
    expect((await payments.readRefund(pending.id)).status).toBe("failed");
    expect(sdk.refunds.retrieve).toHaveBeenCalledWith(refundId, { stripeAccount: accountA });
  });

  it("crea addebiti diretti su conti diversi e conserva il conto durante lettura e annullamento", async () => {
    const { sdk, payments } = fixture();
    for (const [order, stripeAccount] of [[checkout, accountA], [{ ...checkout, orderId: "order-b", key: "payment:order-b" }, accountB]] as const) {
      await expect(payments.create({ ...order, stripeAccount })).resolves.toMatchObject({
        id: `${stripeAccount}:${intentId}`, status: "requires_action", clientSecret: "secret_conferma",
      });
      expect(sdk.paymentIntents.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: 1200, currency: "eur" }),
        expect.objectContaining({ stripeAccount, idempotencyKey: order.key }),
      );
      const createCall = sdk.paymentIntents.create.mock.lastCall;
      expect(createCall?.[0]).not.toHaveProperty("transfer_data");
      expect(createCall?.[0]).not.toHaveProperty("application_fee_amount");

      await payments.read(`${stripeAccount}:${intentId}`);
      expect(sdk.paymentIntents.retrieve.mock.lastCall?.[0]).toBe(intentId);
      expect(sdk.paymentIntents.retrieve.mock.lastCall?.slice(1)).toContainEqual(expect.objectContaining({ stripeAccount }));

      await expect(payments.cancel(`${stripeAccount}:${intentId}`)).resolves.toMatchObject({ status: "cancelled" });
      expect(sdk.paymentIntents.cancel.mock.lastCall?.[0]).toBe(intentId);
      expect(sdk.paymentIntents.cancel.mock.lastCall?.slice(1)).toContainEqual(
        expect.objectContaining({ stripeAccount, idempotencyKey: expect.any(String) }),
      );
    }
  });

  it("conserva il percorso piattaforma del pilota quando il servizio autorevole non assegna un conto", async () => {
    const { sdk, payments } = fixture();
    await expect(payments.create(checkout)).resolves.toMatchObject({ id: intentId });
    expect(sdk.paymentIntents.create.mock.lastCall?.[1]).not.toHaveProperty("stripeAccount");
  });

  it("dopo un tentativo di annullamento non riuscito rilegge l'intento sul conto originale", async () => {
    const { sdk, intent, payments } = fixture();
    sdk.paymentIntents.cancel.mockRejectedValueOnce(new Stripe.errors.StripeInvalidRequestError({
      type: "invalid_request_error", message: "Intent already succeeded",
    }));
    sdk.paymentIntents.retrieve.mockResolvedValueOnce({ ...intent, status: "succeeded" });
    await expect(payments.cancel(`${accountA}:${intentId}`)).resolves.toMatchObject({ status: "paid" });
    expect(sdk.paymentIntents.retrieve).toHaveBeenCalledOnce();
    expect(sdk.paymentIntents.retrieve.mock.lastCall?.slice(1)).toContainEqual(expect.objectContaining({ stripeAccount: accountA }));
  });

  it("cerca, crea e rilegge un rimborso parziale sul conto dell'intento", async () => {
    const { sdk, payments } = fixture();
    await expect(payments.refund({ intentId: `${accountA}:${intentId}`, key: refundKey, amountCents: 200 }))
      .resolves.toMatchObject({ id: `${accountA}:${refundId}`, status: "succeeded" });
    expect(sdk.refunds.list).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: intentId }), expect.objectContaining({ stripeAccount: accountA }),
    );
    expect(sdk.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: intentId, amount: 200 }),
      expect.objectContaining({ stripeAccount: accountA, idempotencyKey: refundKey }),
    );
    await payments.readRefund(`${accountA}:${refundId}`);
    expect(sdk.refunds.retrieve.mock.lastCall?.[0]).toBe(refundId);
    expect(sdk.refunds.retrieve.mock.lastCall?.slice(1)).toContainEqual(expect.objectContaining({ stripeAccount: accountA }));
  });

  it("recupera e rimborsa un intento storico sul conto piattaforma anche quando i nuovi incassi richiedono Connect", async () => {
    const { sdk, payments } = fixture();
    await payments.read(intentId);
    await payments.refund({ intentId, key: refundKey });
    await payments.readRefund(refundId);
    for (const operation of [sdk.paymentIntents.retrieve, sdk.refunds.list, sdk.refunds.create, sdk.refunds.retrieve]) {
      expect(operation).toHaveBeenCalledOnce();
      expect(operation.mock.lastCall).not.toContainEqual(expect.objectContaining({ stripeAccount: expect.anything() }));
    }
    expect(sdk.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: intentId }), expect.objectContaining({ idempotencyKey: refundKey }),
    );
  });
});
