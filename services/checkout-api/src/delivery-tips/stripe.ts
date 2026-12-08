import Stripe from "stripe";
import type { DeliveryTip } from "@pizzaos/domain";
import type { VerifiedStripeEvent } from "../jobs/webhook";
import { OrderingError } from "../ordering-service";
import type { DeliveryTipService, TipIntent, TipProvider } from "./service";

export function readTipConfiguration(env: Record<string, string | undefined>) {
  const text = env.PIZZAOS_TIP_STRIPE_ACCOUNTS?.trim();
  const webhookSecret = env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim();
  const accounts = new Map<string, string>();
  if (text) {
    let config: unknown;
    try { config = JSON.parse(text); }
    catch { throw new Error("Configurazione conti Stripe delle mance non valida."); }
    if (!config || typeof config !== "object" || Array.isArray(config)) throw new Error("Configurazione conti Stripe delle mance non valida.");
    for (const [store, account] of Object.entries(config)) {
      if (!store || store.trim() !== store || store.length > 200 || store.includes("\0")
        || typeof account !== "string" || !/^acct_[a-zA-Z0-9]+$/.test(account)) {
        throw new Error("Configurazione conti Stripe delle mance non valida.");
      }
      accounts.set(store, account);
    }
  }
  if ((accounts.size && !webhookSecret) || (webhookSecret && !webhookSecret.startsWith("whsec_"))) {
    throw new Error("Configurazione webhook Stripe Connect per le mance non valida.");
  }
  return { accounts, webhookSecret };
}

const remoteUnavailable = () => new OrderingError("service_unavailable", "Stripe non riesce a verificare la mancia. Riprova.");

export function createStripeTipProvider(stripe: Stripe): TipProvider {
  async function adjustment(intent: Stripe.PaymentIntent, account: string): Promise<DeliveryTip["adjustment"]> {
    if (intent.status !== "succeeded") return null;
    const charge = typeof intent.latest_charge === "string" ? await stripe.charges.retrieve(intent.latest_charge, { stripeAccount: account }) : intent.latest_charge;
    if (!charge) throw remoteUnavailable();
    if (charge.amount_refunded >= intent.amount) return "refunded";
    if (charge.disputed) {
      const disputes = await stripe.disputes.list({ charge: charge.id, limit: 100 }, { stripeAccount: account });
      if (!disputes.data.length || disputes.has_more) throw remoteUnavailable();
      if (disputes.data.some(dispute => dispute.status === "lost")) return "dispute_lost";
      if (disputes.data.some(dispute => !["won", "warning_closed"].includes(dispute.status))) return "disputed";
    }
    if (charge.amount_refunded) return "partial_refund";
    return null;
  }

  async function state(intent: Stripe.PaymentIntent, account: string): Promise<TipIntent> {
    const status = intent.status === "succeeded" ? "paid" : intent.status === "canceled" ? "cancelled"
      : ["requires_payment_method", "requires_confirmation", "requires_action"].includes(intent.status) ? "action" : "processing";
    return { id: intent.id, tipId: intent.metadata.pizzaosDeliveryTipId ?? "", amountCents: intent.amount, currency: intent.currency,
      status, adjustment: await adjustment(intent, account), ...(status === "action" && intent.client_secret ? { clientSecret: intent.client_secret } : {}),
      ...(intent.status === "requires_action" ? { authenticationRequired: true } : {}) };
  }

  async function read(account: string, id: string) {
    return state(await stripe.paymentIntents.retrieve(id, { expand: ["latest_charge"] }, { stripeAccount: account }), account);
  }

  async function safe<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); } catch { throw remoteUnavailable(); }
  }

  return {
    ready: account => safe(async () => {
      const result = await stripe.accounts.retrieve(account);
      return result.charges_enabled && result.payouts_enabled && result.capabilities?.card_payments === "active"
        && result.controller?.fees?.payer === "account";
    }),
    create: input => safe(async () => {
      const params = { amount: input.amountCents, currency: "eur", payment_method_types: ["card"],
        metadata: { pizzaosDeliveryTipId: input.tipId } };
      const options = { stripeAccount: input.account, idempotencyKey: `delivery-tip:${input.tipId}` };
      // Stripe can briefly reject a concurrent request while it creates the original intent.
      for (let attempt = 0; ; attempt++) {
        try { return await state(await stripe.paymentIntents.create(params, options), input.account); }
        catch (error) {
          if (!(error instanceof Stripe.errors.StripeError) || error.code !== "idempotency_key_in_use" || attempt >= 3) throw error;
          await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
        }
      }
    }),
    read: (account, id) => safe(() => read(account, id)),
    cancel: (account, id) => safe(async () => {
      try {
        return await state(await stripe.paymentIntents.cancel(id, {}, { stripeAccount: account,
          idempotencyKey: `delivery-tip:cancel:${id}` }), account);
      } catch {
        return read(account, id);
      }
    })
  };
}

export function createConnectTipWebhook(stripe: Stripe, secret: string, live: boolean, tips: Pick<DeliveryTipService, "providerEvent">, handlers?: {
  accountUpdated?: (accountId: string) => Promise<void>;
  orderEvent?: (event: VerifiedStripeEvent) => Promise<void>;
}) {
  return async (body: Buffer, signature: string) => {
    let event: Stripe.Event;
    try { event = stripe.webhooks.constructEvent(body, signature, secret); }
    catch (error) {
      if (error instanceof Stripe.errors.StripeSignatureVerificationError) throw new OrderingError("invalid_input", "Firma webhook non valida.");
      throw error;
    }
    if (!event.account || !/^acct_[a-zA-Z0-9]+$/.test(event.account) || event.livemode !== live) throw new OrderingError("invalid_input", "Evento Stripe Connect non valido.");
    const object = event.data.object;
    if (event.type === "account.updated" && object.object === "account" && object.id === event.account) {
      await handlers?.accountUpdated?.(event.account);
      return;
    }
    if (object.object === "payment_intent" && event.type.startsWith("payment_intent.")) {
      await tips.providerEvent(event.account, object.id, object.metadata.pizzaosDeliveryTipId);
    } else if ((object.object === "charge" && event.type === "charge.refunded") || object.object === "refund" || object.object === "dispute") {
      const intent = object.payment_intent;
      if (intent) await tips.providerEvent(event.account, typeof intent === "string" ? intent : intent.id);
    }
    await handlers?.orderEvent?.(event);
  };
}
