import { pilotOrigins, type ReleaseTarget } from "@pizzaos/domain";
import { commercialDatabase, productionProject } from "./commercial-binding";

function invalid(): never { throw new Error("Rilascio commerciale non abilitato o incoerente."); }

export function checkProductionProfile(env: NodeJS.ProcessEnv, target: ReleaseTarget | null) {
  if (env.PIZZAOS_PAYMENTS_DISABLED !== undefined && (target !== "production" || env.PIZZAOS_PAYMENTS_DISABLED !== "true")) invalid();
  if (target !== "production") {
    if (env.PIZZAOS_PRODUCTION_MODE !== undefined || productionProject(env)) invalid();
    return;
  }
  if (env.PIZZAOS_PRODUCTION_MODE !== "public" || env.PIZZAOS_COPY_RECEIVER !== undefined
    || env.PIZZAOS_PILOT_ALIASES !== undefined || env.PIZZAOS_MCP_ENABLED === "true"
    || Object.keys(env).some(k => env[k] !== undefined && /^(PIZZAOS_(SANDBOX_|DEMO_|COMMERCIAL_DEMO_)|SANDBOX_|ANALYTICS_WAREHOUSE_)/.test(k))
    || env.PIZZAOS_SITE_MEDIA_ORIGIN !== undefined && env.PIZZAOS_SITE_MEDIA_ORIGIN !== "https://api.pizzaos.app"
    || env.PIZZAOS_ONBOARDING_ORIGIN && env.PIZZAOS_ONBOARDING_ORIGIN !== pilotOrigins.admin.original
    || env.PIZZAOS_RIDER_ORIGIN && env.PIZZAOS_RIDER_ORIGIN !== pilotOrigins.rider.original) invalid();
  commercialDatabase(env, target);
  if (!env.PIZZAOS_COPY_PRIVATE_KEY || !env.PIZZAOS_COPY_PILOT_PUBLIC_KEY || !env.PIZZAOS_COPY_SANDBOX_PUBLIC_KEY
    || !env.PIZZAOS_COPY_PILOT_PRIVATE_ORIGIN || !env.PIZZAOS_COPY_SANDBOX_PRIVATE_ORIGIN) invalid();
  const siteProxySecret = env.PIZZAOS_SITE_PROXY_SECRET?.trim();
  if (!siteProxySecret || siteProxySecret.length < 32 ||
    [env.AUTH_SECRET?.trim(), env.PIZZAOS_PROXY_SECRET?.trim()].includes(siteProxySecret)) invalid();
  if (env.PIZZAOS_PAYMENTS_DISABLED === "true") {
    if (Object.keys(env).some(key => /(^|_)STRIPE(_|$)/.test(key) && env[key] !== undefined)) invalid();
    return { siteProxySecret, publicReleaseSha: env.PIZZAOS_RELEASE_SHA, paymentsDisabled: true };
  }
  if (!env.STRIPE_WEBHOOK_SECRET?.trim().startsWith("whsec_")
    || env.PIZZAOS_STRIPE_PUBLISHABLE_KEY !== undefined && !env.PIZZAOS_STRIPE_PUBLISHABLE_KEY.startsWith("pk_live_")
    || env.PIZZAOS_STRIPE_CONNECT_WEBHOOK_SECRET?.trim() === env.STRIPE_WEBHOOK_SECRET.trim()) invalid();
  return { siteProxySecret, publicReleaseSha: env.PIZZAOS_RELEASE_SHA };
}

export function checkDedicatedOrigins(env: NodeJS.ProcessEnv, target: ReleaseTarget | null,
  origins: string[], domain?: string, authOrigin?: string) {
  const dedicated = env.PIZZAOS_PILOT_ALIASES === "dedicated";
  if (dedicated && (target !== "pilot" ||
    env.PIZZAOS_ONBOARDING_ORIGIN && env.PIZZAOS_ONBOARDING_ORIGIN !== pilotOrigins.admin.pilot ||
    env.PIZZAOS_SITE_MEDIA_ORIGIN !== undefined && env.PIZZAOS_SITE_MEDIA_ORIGIN !== "https://api.pilot.pizzaos.app" ||
    env.PIZZAOS_MCP_ORIGIN && env.PIZZAOS_MCP_ORIGIN !== "https://api.pilot.pizzaos.app" ||
    env.PIZZAOS_DEMO_LANDING_ORIGIN && env.PIZZAOS_DEMO_LANDING_ORIGIN !== pilotOrigins.landing.pilot)) invalid();
  if (!dedicated && target !== "production") return false;
  const key = dedicated ? "pilot" : "original";
  if (domain !== (dedicated ? "pilot.pizzaos.app" : "pizzaos.app") || authOrigin !== pilotOrigins.client[key]
    || origins.length !== 3 || ![pilotOrigins.admin, pilotOrigins.rider, pilotOrigins.client].every(pair => origins.includes(pair[key]))) invalid();
  return true;
}
