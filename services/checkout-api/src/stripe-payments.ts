import { createHash } from "node:crypto";
import Stripe from "stripe";
import type { OrderingPayments, ProviderPayment, ProviderRefund } from "./ordering-contract";
import type { Diagnostics } from "./diagnostics";

function payment(intent: Stripe.PaymentIntent): ProviderPayment {
  const status: ProviderPayment["status"] = intent.status === "succeeded" ? "paid" : intent.status === "canceled" ? "cancelled" : intent.status === "requires_payment_method" && intent.last_payment_error ? "failed" : ["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status) ? "requires_action" : "processing";
  return { id: intent.id, status, ...(intent.client_secret && status === "requires_action" ? { clientSecret: intent.client_secret } : {}),
    ...(intent.status === "requires_action" ? { authenticationRequired: true } : {}) };
}
function refund(value: Stripe.Refund): ProviderRefund {
  return { id: value.id, status: value.status === "succeeded" ? "succeeded" : ["failed", "canceled"].includes(value.status ?? "") ? "failed" : "pending" };
}

export function createStripeOrderingPayments(stripe: Stripe, diagnostics?: Diagnostics, { requireConnectedAccount = true } = {}): OrderingPayments {
  const request = (stripeAccount?: string): Stripe.RequestOptions | undefined => stripeAccount ? { stripeAccount } : undefined;
  const retrieve = (id: string, stripeAccount?: string) => stripeAccount
    ? stripe.paymentIntents.retrieve(id, undefined, request(stripeAccount)) : stripe.paymentIntents.retrieve(id);
  return {
    async create(input) {
      if (requireConnectedAccount && !input.stripeAccount) {
        throw new Error("Un nuovo pagamento richiede un conto Stripe della sede.");
      }
      const chargeKey = input.reservedAt && input.stripeAccount ? createHash("sha256").update(input.key).digest("hex") : undefined;
      if (chargeKey && input.reservedAt && Date.now() - Date.parse(input.reservedAt) >= 23 * 60 * 60_000) {
        const matches = await stripe.paymentIntents.search({ query: `metadata['pizzaosChargeKey']:'${chargeKey}'`, limit: 2 }, request(input.stripeAccount));
        const found = matches.data[0];
        if (!matches.has_more && matches.data.length === 1 && found.amount === input.totalCents && found.currency === "eur") return payment(found);
        throw new Error("Il tentativo Stripe richiede una verifica prima di essere ripetuto.");
      }
      try {
        return payment(await stripe.paymentIntents.create({ amount: input.totalCents, currency: "eur", payment_method_types: ["card"],
          metadata: { individualOrderId: input.orderId, ...(chargeKey ? { pizzaosChargeKey: chargeKey } : {}) }
        }, { ...request(input.stripeAccount), idempotencyKey: input.key }));
      } catch (error) {
        if (error instanceof Stripe.errors.StripeInvalidRequestError || error instanceof Stripe.errors.StripeCardError) {
          throw Object.assign(new Error("Pagamento rifiutato dal provider.", { cause: error }), { definitive: true });
        }
        throw error;
      }
    },
    async read(id, stripeAccount) { return payment(await retrieve(id, stripeAccount)); },
    async cancel(id, stripeAccount) {
      try { return payment(await stripe.paymentIntents.cancel(id, {}, { ...request(stripeAccount), idempotencyKey: `cancel:${id}` })); }
      catch (error) {
        const recovered = payment(await retrieve(id, stripeAccount));
        diagnostics?.report(error, { operation: "cancel_payment", code: "payment_uncertain", provider: "stripe", category: "dependency" });
        return recovered;
      }
    },
    async refund(input) {
      // Recover an acknowledged operation even after the provider's idempotency
      // cache expires. A failed lookup remains uncertain and never starts a refund.
      let startingAfter: string | undefined;
      for (;;) {
        const params = { payment_intent: input.intentId, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) };
        const previous = input.stripeAccount ? await stripe.refunds.list(params, request(input.stripeAccount)) : await stripe.refunds.list(params);
        const existing = previous.data.find(value => value.metadata?.pizzaosOperationKey === input.key);
        if (existing) return refund(existing);
        if (!previous.has_more) break;
        const last = previous.data.at(-1)?.id;
        if (!last || last === startingAfter) throw new Error("Elenco rimborsi incompleto.");
        startingAfter = last;
      }
      try { return refund(await stripe.refunds.create({ payment_intent: input.intentId, ...(input.amountCents === undefined ? {} : { amount: input.amountCents }), metadata: { pizzaosOperationKey: input.key } }, { ...request(input.stripeAccount), idempotencyKey: input.key })); }
      catch (error) {
        if (error instanceof Stripe.errors.StripeInvalidRequestError || error instanceof Stripe.errors.StripeCardError) {
          throw Object.assign(new Error("Rimborso rifiutato dal provider.", { cause: error }), { definitive: true });
        }
        throw error;
      }
    },
    async readRefund(id, stripeAccount) { return refund(stripeAccount
      ? await stripe.refunds.retrieve(id, undefined, request(stripeAccount)) : await stripe.refunds.retrieve(id)); }
  };
}
