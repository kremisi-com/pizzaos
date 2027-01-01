import type Stripe from "stripe";
import { OrderingError } from "./ordering-error";

interface WebhookOptions {
  stripe: Pick<Stripe, "webhooks">;
  live: boolean;
  secret: string;
  onboarding: {
    billingWebhook(event: Stripe.Event): Promise<unknown>;
    connectWebhook(event: Stripe.Event): Promise<unknown>;
  };
  membershipEvent(event: Stripe.Event): Promise<unknown>;
  orderEvent(event: Stripe.Event): Promise<void>;
  connect?: {
    secret: string;
    tipEvent(body: Buffer, signature: string): Promise<void>;
  };
}

/** Verify the raw request and endpoint before dispatching any economic effects. */
export function createStripeWebhookHandlers(options: WebhookOptions) {
  const { stripe, live, onboarding, membershipEvent, orderEvent, connect } = options;
  const stripeEvent = (body: Buffer, signature: string, secret: string): Stripe.Event => {
    let event: Stripe.Event;
    try { event = stripe.webhooks.constructEvent(body, signature, secret); }
    catch (error) {
      if (error !== null && typeof error === "object" && "type" in error && error.type === "StripeSignatureVerificationError") throw new OrderingError("invalid_input", "Firma webhook non valida.");
      throw error;
    }
    if (event.livemode !== live) throw new OrderingError("invalid_input", "Evento di un ambiente diverso.");
    return event;
  };

  return {
    async webhook(body: Buffer, signature: string) {
      const event = stripeEvent(body, signature, options.secret);
      if (event.account) throw new OrderingError("invalid_input", "Evento Connect su un ingresso diverso.");
      await onboarding.billingWebhook(event);
      await membershipEvent(event);
      await orderEvent(event);
    },
    connectWebhook: connect ? async (body: Buffer, signature: string) => {
      const event = stripeEvent(body, signature, connect.secret);
      if (!event.account) throw new OrderingError("invalid_input", "Evento senza conto Stripe Connect.");
      await onboarding.connectWebhook(event);
      await membershipEvent(event);
      await connect.tipEvent(body, signature);
      await orderEvent(event);
    } : undefined
  };
}
