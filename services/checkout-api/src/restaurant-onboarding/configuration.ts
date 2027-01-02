import type { RuntimeConfiguration } from "../runtime-config";

export interface RestaurantStripeConfiguration {
  adminOrigin: string;
  priceId: string;
  connectClientId: string;
  connectWebhookSecret: string;
  /** Omitted only by existing local fixtures, which use Stripe test objects. */
  environment?: "test" | "production";
}

export function restaurantStripeConfiguration(env: Record<string, string | undefined>, runtime: RuntimeConfiguration) {
  const allowedOrigins = new Set(runtime.origins);
  const adminOrigin = env.PIZZAOS_ONBOARDING_ORIGIN?.trim() || (env.PIZZAOS_PILOT_ALIASES === "dedicated"
    ? "https://admin.pilot.pizzaos.app" : allowedOrigins.has("https://admin.pizzaos.app") ? "https://admin.pizzaos.app" : undefined);
  const priceId = env.PIZZAOS_GROW_STRIPE_PRICE_ID?.trim();
  const connectClientId = env.PIZZAOS_STRIPE_CONNECT_CLIENT_ID?.trim();
  const connectWebhookSecret = env.PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET?.trim();
  if (adminOrigin && !allowedOrigins.has(adminOrigin)) throw new Error("Origine onboarding non consentita.");
  if (runtime.paymentsDisabled || (!priceId && !connectClientId && !connectWebhookSecret)) return { adminOrigin, stripeConfiguration: undefined };
  if (!adminOrigin || !priceId?.startsWith("price_") || !connectClientId?.startsWith("ca_") || !connectWebhookSecret?.startsWith("whsec_")) {
    throw new Error("Configurazione Stripe onboarding incompleta.");
  }
  const stripeConfiguration: RestaurantStripeConfiguration = { adminOrigin, priceId, connectClientId, connectWebhookSecret, environment: runtime.environment };
  return { adminOrigin, stripeConfiguration };
}
