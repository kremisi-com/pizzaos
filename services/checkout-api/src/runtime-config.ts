import { createPublicKey, type KeyObject } from "node:crypto";
import { checkDedicatedOrigins, checkProductionProfile } from "./public-production";
import { classifyReleaseTarget, pilotOrigins, type ReleaseTarget } from "@pizzaos/domain";

export interface RuntimeConfiguration {
  releaseTarget?: ReleaseTarget;
  publicReleaseSha?: string;
  siteProxySecret?: string;
  databaseUrl: string;
  authSecret: string;
  proxySecret: string;
  origins: string[];
  orderingDomain?: string;
  orderingAuthOrigin?: string;
  superadminEmails: string[];
  googleClientId: string;
  googleClientSecret: string;
  smtpUrl: string;
  emailFrom: string;
  paymentsDisabled?: boolean;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  environment: "test" | "production";
  reservationMs: number;
  pocPublicKey?: KeyObject;
  demoPassword?: string;
  demoHandoff?: { secret: string; origin: string };
  geoapifyApiKey?: string;
  googleMapsApiKey?: string;
  realtime?: { url: string; secret: string; database: string };
}

function pilotPocKey(env: NodeJS.ProcessEnv, target: ReleaseTarget | null) {
  const encoded = env.PIZZAOS_POC_PUBLIC_KEY;
  if (env.PIZZAOS_POC_PRIVATE_KEY !== undefined) throw new Error("Chiave privata POC non ammessa.");
  if (encoded === undefined) return;
  try {
    if (target === "pilot") {
      const pem = Buffer.from(encoded, "base64");
      if (pem.toString("base64") === encoded && pem.toString().startsWith("-----BEGIN PUBLIC KEY-----")) {
        const key = createPublicKey(pem);
        if (key.asymmetricKeyType === "ed25519" && key.export({ type: "spki", format: "pem" }).toString().trim() === pem.toString().trim()) {
          // A staged verification key must not activate cross-origin passes on the historical Pilot.
          return env.PIZZAOS_PILOT_ALIASES === "dedicated" ? key : undefined;
        }
      }
    }
  } catch { /* No key material in diagnostics. */ }
  throw new Error("Configurazione della chiave pubblica POC non valida.");
}

/** Validate server configuration without opening resources or revealing values. */
export function readRuntimeConfiguration(env: Record<string, string | undefined>): RuntimeConfiguration {
  const releaseTarget = classifyReleaseTarget(env);
  if (!releaseTarget && (env.PIZZAOS_RELEASE_TARGET !== undefined || env.VERCEL_ENV === "production")) {
    throw new Error("PIZZAOS_RELEASE_TARGET non coerente con PIZZAOS_ENVIRONMENT.");
  }
  const pocPublicKey = pilotPocKey(env, releaseTarget);
  const production = checkProductionProfile(env, releaseTarget);
  if (releaseTarget === "sandbox") {
    throw new Error("Rilascio commerciale non abilitato.");
  }
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`Configurazione obbligatoria: ${name}`);
    return value;
  };
  const databaseUrl = required("DATABASE_URL");
  const authSecret = required("AUTH_SECRET");
  const proxySecret = required("PIZZAOS_PROXY_SECRET");
  if (authSecret.length < 32) throw new Error("AUTH_SECRET richiede almeno 32 caratteri.");
  if (proxySecret.length < 32) throw new Error("PIZZAOS_PROXY_SECRET richiede almeno 32 caratteri.");
  if (authSecret === proxySecret) throw new Error("AUTH_SECRET e PIZZAOS_PROXY_SECRET devono essere distinti.");
  const origins = required("PIZZAOS_ALLOWED_ORIGINS").split(",").map(value => {
    try {
      const url = new URL(value.trim());
      const loopback = url.hostname === "localhost" || url.hostname.endsWith(".localhost") || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
      if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.hostname.includes("*")
        || (url.protocol !== "https:" && !(env.NODE_ENV !== "production" && loopback && url.protocol === "http:"))) throw new Error();
      return url.origin;
    } catch { throw new Error("PIZZAOS_ALLOWED_ORIGINS contiene un'origine non valida."); }
  });
  const orderingDomain = env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase() || undefined;
  const orderingAuthOrigin = env.PIZZAOS_ORDERING_AUTH_ORIGIN?.trim() || undefined;
  const dedicated = checkDedicatedOrigins(env, releaseTarget, origins, orderingDomain, orderingAuthOrigin);
  for (const pair of dedicated ? [] : [pilotOrigins.admin, pilotOrigins.rider, pilotOrigins.client]) {
    if (origins.includes(pair.pilot)) throw new Error("Origine Pilot riservata al rilascio tecnico.");
    if (releaseTarget === "pilot" && origins.includes(pair.original)) {
      if (pair === pilotOrigins.client && (orderingAuthOrigin !== pair.original || orderingDomain !== "pizzaos.app")) {
        throw new Error("Origine di accesso del client Pilot non verificata.");
      }
      origins.push(pair.pilot);
    }
  }
  if (orderingDomain && (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(orderingDomain)
    || !orderingAuthOrigin?.startsWith("https://") || !origins.includes(orderingAuthOrigin))) {
    throw new Error("Configura un dominio ordini e un’origine client HTTPS già consentita per Google.");
  }
  const superadminEmails = required("PIZZAOS_SUPERADMIN_EMAILS").split(",").map(value => value.trim().toLowerCase());
  if (superadminEmails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email === "poc@pizzaos.app")) throw new Error("PIZZAOS_SUPERADMIN_EMAILS non valida.");
  const environment = env.PIZZAOS_ENVIRONMENT?.trim() ?? "production";
  if (environment !== "test" && environment !== "production") throw new Error("PIZZAOS_ENVIRONMENT non valido.");
  const stripeSecretKey = production?.paymentsDisabled ? undefined : required("STRIPE_SECRET_KEY");
  if (environment === "test" && !stripeSecretKey?.startsWith("sk_test_")) throw new Error("STRIPE_SECRET_KEY deve essere una chiave test.");
  if (environment === "production" && !production?.paymentsDisabled && !stripeSecretKey?.startsWith("sk_live_")) throw new Error("STRIPE_SECRET_KEY deve essere una chiave operativa.");
  const reservationMs = Number(env.PAYMENT_RESERVATION_MINUTES ?? 10) * 60_000;
  if (!Number.isFinite(reservationMs) || reservationMs <= 0) throw new Error("PAYMENT_RESERVATION_MINUTES non valido.");
  const geoapifyApiKey = env.GEOAPIFY_API_KEY?.trim();
  const realtimeUrl = env.NEON_REALTIME_URL?.trim();
  const realtimeSecret = env.NEON_REALTIME_SECRET?.trim();
  if (Boolean(realtimeUrl) !== Boolean(realtimeSecret)) throw new Error("Configurazione Realtime incompleta.");
  const realtime = realtimeUrl && realtimeSecret ? { url: realtimeUrl, secret: realtimeSecret, database: decodeURIComponent(new URL(databaseUrl).pathname.slice(1)) } : undefined;
  const handoffSecret = env.PIZZAOS_DEMO_HANDOFF_SECRET?.trim();
  const landingOrigin = env.PIZZAOS_DEMO_LANDING_ORIGIN?.trim();
  const demoHandoff = handoffSecret && handoffSecret.length >= 32 && landingOrigin
    ? { secret: handoffSecret, origin: landingOrigin } : undefined;
  return {
    ...production, ...(releaseTarget && { releaseTarget }),
    databaseUrl, authSecret, proxySecret, origins, orderingDomain, orderingAuthOrigin, superadminEmails, environment, reservationMs,
    googleClientId: required("AUTH_GOOGLE_ID"), googleClientSecret: required("AUTH_GOOGLE_SECRET"),
    smtpUrl: required("SMTP_URL"), emailFrom: required("AUTH_EMAIL_FROM"),
    ...(stripeSecretKey && { stripeSecretKey, stripeWebhookSecret: required("STRIPE_WEBHOOK_SECRET") }),
    ...(geoapifyApiKey ? { geoapifyApiKey } : {}),
    ...(env.GOOGLE_MAPS_API_KEY?.trim() ? { googleMapsApiKey: env.GOOGLE_MAPS_API_KEY.trim() } : {}),
    ...(realtime ? { realtime } : {}),
    ...(env.PIZZAOS_DEMO_PASSWORD ? { demoPassword: env.PIZZAOS_DEMO_PASSWORD } : {}),
    ...(pocPublicKey && { pocPublicKey }),
    ...(demoHandoff ? { demoHandoff } : {})
  };
}
