import type { RuntimeConfiguration } from "../runtime-config";

export interface RestaurantStripeConfiguration {
  adminOrigin: string;
  priceId: string;
  connectClientId: string;
  connectWebhookSecret: string;
  portalConfigurationId: string;
}

export function restaurantStripeConfiguration(env: Record<string, string | undefined>, runtime: RuntimeConfiguration) {
  const adminOrigin = env.PIZZAOS_ONBOARDING_ORIGIN?.trim() || (runtime.origins.includes("https://admin.pizzaos.app") ? "https://admin.pizzaos.app" : undefined);
  const priceId = env.PIZZAOS_GROW_STRIPE_PRICE_ID?.trim();
  const connectClientId = env.PIZZAOS_STRIPE_CONNECT_CLIENT_ID?.trim();
  const connectWebhookSecret = env.PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET?.trim();
  const portalConfigurationId = env.PIZZAOS_STRIPE_BILLING_PORTAL_CONFIGURATION?.trim();
  if (adminOrigin && !runtime.origins.includes(adminOrigin)) throw new Error("Origine onboarding non consentita.");
  if (!priceId && !connectClientId && !connectWebhookSecret && !portalConfigurationId) return { adminOrigin, stripeConfiguration: undefined };
  if (!adminOrigin || !priceId?.startsWith("price_") || !connectClientId?.startsWith("ca_") || !connectWebhookSecret?.startsWith("whsec_")
    || !portalConfigurationId?.startsWith("bpc_")) {
    throw new Error("Configurazione Stripe onboarding incompleta.");
  }
  if (runtime.environment !== "test") throw new Error("L’onboarding è abilitato soltanto in ambiente test.");
  const stripeConfiguration: RestaurantStripeConfiguration = { adminOrigin, priceId, connectClientId, connectWebhookSecret, portalConfigurationId };
  return { adminOrigin, stripeConfiguration };
}
