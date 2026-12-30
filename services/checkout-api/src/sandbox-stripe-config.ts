export function sandboxStripeConfig(env: Record<string, string | undefined>) {
  const {
    PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID: platform,
    PIZZAOS_SANDBOX_STRIPE_SECRET_KEY: secret,
    PIZZAOS_SANDBOX_STRIPE_WEBHOOK_SECRET: webhook,
  } = env;
  if (platform === undefined && secret === undefined && webhook === undefined) return;
  if (env.PIZZAOS_RELEASE_TARGET !== "sandbox" || env.PIZZAOS_SANDBOX_MODE !== "operational"
    || env.PIZZAOS_ENVIRONMENT !== "test" || env.STRIPE_SECRET_KEY || env.STRIPE_WEBHOOK_SECRET
    || env.PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET
    || !env.PIZZAOS_SANDBOX_RECONCILE_AUTH || !/^[\x21-\x7e]{32,}$/.test(env.PIZZAOS_SANDBOX_RECONCILE_AUTH)
    || [env.AUTH_SECRET, env.PIZZAOS_PROXY_SECRET, secret, webhook].includes(env.PIZZAOS_SANDBOX_RECONCILE_AUTH)
    || !platform || !/^acct_[a-zA-Z0-9]+$/.test(platform)
    || !secret || !/^sk_test_[a-zA-Z0-9]{16,}$/.test(secret)
    || !webhook || !/^whsec_[a-zA-Z0-9]{16,}$/.test(webhook)) {
    throw new Error("Configurazione Stripe Sandbox non valida.");
  }
  return { platform, secret, webhook };
}
