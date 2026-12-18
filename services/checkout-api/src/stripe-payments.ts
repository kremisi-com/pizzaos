import { createHash } from "node:crypto";
import Stripe from "stripe";
import type { OrderingPayments, ProviderPayment, ProviderRefund } from "./ordering-contract";
import type { Diagnostics } from "./diagnostics";
import { splitStripeReference, stripeReference } from "./stripe-account-reference";

function payment(intent: Stripe.PaymentIntent, account?: string): ProviderPayment {
  const status: ProviderPayment["status"] = intent.status === "succeeded" ? "paid" : intent.status === "canceled" ? "cancelled" : intent.status === "requires_payment_method" && intent.last_payment_error ? "failed" : ["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status) ? "requires_action" : "processing";
  return { id: stripeReference(intent.id, account), status, ...(intent.client_secret && status === "requires_action" ? { clientSecret: intent.client_secret, ...(account ? { stripeAccount: account } : {}) } : {}),
    ...(intent.status === "requires_action" ? { authenticationRequired: true } : {}) };
}
function refund(value: Stripe.Refund, account?: string): ProviderRefund {
  return { id: stripeReference(value.id, account), status: value.status === "succeeded" ? "succeeded" : ["failed", "canceled"].includes(value.status ?? "") ? "failed" : "pending" };
}

export function createStripeOrderingPayments(stripe: Stripe, diagnostics?: Diagnostics): OrderingPayments {
  const read = async (reference: string) => {
    const { id, account } = splitStripeReference(reference);
    return payment(await (account ? stripe.paymentIntents.retrieve(id, { stripeAccount: account }) : stripe.paymentIntents.retrieve(id)), account);
  };
  return {
    async acceptsSatispay(account) {
      try {
        return (await stripe.accounts.retrieveCapability(account, "satispay_payments", { timeout: 2500, maxNetworkRetries: 0 })).status === "active";
      } catch { return false; }
    },
    async create(input) {
      if (input.wallet && (!input.stripeAccount || input.totalCents < 50 || input.totalCents > 99_999_999)) {
        throw Object.assign(new Error("Pagamento non disponibile."), { definitive: true });
      }
      const chargeKey = input.reservedAt && input.stripeAccount ? createHash("sha256").update(input.key).digest("hex") : undefined;
      if (chargeKey && input.reservedAt && Date.now() - Date.parse(input.reservedAt) >= 23 * 60 * 60_000) {
        const matches = await stripe.paymentIntents.search({ query: `metadata['pizzaosChargeKey']:'${chargeKey}'`, limit: 2 }, { stripeAccount: input.stripeAccount });
        const found = matches.data[0];
        if (!matches.has_more && matches.data.length === 1 && found.amount === input.totalCents && found.currency === "eur"
          && found.metadata.individualOrderId === input.orderId) return payment(found, input.stripeAccount);
        throw new Error("Il tentativo Stripe richiede una verifica prima di essere ripetuto.");
      }
      try {
        return payment(await stripe.paymentIntents.create({ amount: input.totalCents, currency: "eur", payment_method_types: [input.wallet ?? "card"], metadata: { individualOrderId: input.orderId, ...(chargeKey ? { pizzaosChargeKey: chargeKey } : {}) } }, { idempotencyKey: input.key, ...(input.stripeAccount ? { stripeAccount: input.stripeAccount } : {}) }), input.stripeAccount);
      } catch (error) {
        if (error instanceof Stripe.errors.StripeInvalidRequestError || error instanceof Stripe.errors.StripeCardError) {
          throw Object.assign(new Error("Pagamento rifiutato dal provider.", { cause: error }), { definitive: true });
        }
        throw error;
      }
    },
    read,
    async cancel(reference) {
      const { id, account } = splitStripeReference(reference);
      try { return payment(await stripe.paymentIntents.cancel(id, {}, { idempotencyKey: `cancel:${id}`, ...(account ? { stripeAccount: account } : {}) }), account); }
      catch (error) {
        const recovered = await read(reference);
        diagnostics?.report(error, { operation: "cancel_payment", code: "payment_uncertain", provider: "stripe", category: "dependency" });
        return recovered;
      }
    },
    async refund(input) {
      const { id, account } = splitStripeReference(input.intentId);
      // Recover an acknowledged operation even after the provider's idempotency
      // cache expires. A failed lookup remains uncertain and never starts a refund.
      let startingAfter: string | undefined;
      for (;;) {
        const query: Stripe.RefundListParams = { payment_intent: id, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) };
        const previous = await (account ? stripe.refunds.list(query, { stripeAccount: account }) : stripe.refunds.list(query));
        const existing = previous.data.find(value => value.metadata?.pizzaosOperationKey === input.key);
        if (existing) return refund(existing, account);
        if (!previous.has_more) break;
        const last = previous.data.at(-1)?.id;
        if (!last || last === startingAfter) throw new Error("Elenco rimborsi incompleto.");
        startingAfter = last;
      }
      try { return refund(await stripe.refunds.create({ payment_intent: id, ...(input.amountCents === undefined ? {} : { amount: input.amountCents }), metadata: { pizzaosOperationKey: input.key } }, { idempotencyKey: input.key, ...(account ? { stripeAccount: account } : {}) }), account); }
      catch (error) {
        if (error instanceof Stripe.errors.StripeInvalidRequestError || error instanceof Stripe.errors.StripeCardError) {
          throw Object.assign(new Error("Rimborso rifiutato dal provider.", { cause: error }), { definitive: true });
        }
        throw error;
      }
    },
    async readRefund(reference) {
      const { id, account } = splitStripeReference(reference);
      return refund(await (account ? stripe.refunds.retrieve(id, { stripeAccount: account }) : stripe.refunds.retrieve(id)), account);
    }
  };
}
