import { classifyReleaseTarget, pilotOrigins } from "@pizzaos/domain";
import { createDemoSuccessLinks } from "../home/demo-links";

type Environment = Readonly<Record<string, string | undefined>>;

type Binding = { admin: string; api: string; demoAdmin: string; demoClient: string };

const pilot: Binding = {
  admin: "https://admin.pizzaos.app",
  api: "https://api.pizzaos.app",
  demoAdmin: "https://admin.pizzaos.app",
  demoClient: "https://client.pizzaos.app",
};

export function publicLandingRequested() {
  return process.env.PIZZAOS_RELEASE_TARGET === "production" || process.env.PIZZAOS_ENVIRONMENT === "production"
    || Boolean(process.env.PIZZAOS_PRODUCTION_MODE || process.env.PIZZAOS_COPY_RECEIVER);
}

// Literal reads are replaced by Next at compile time for hosted releases.
export function deployedDestinations(host?: string | null) {
  return landingDestinations({
    NODE_ENV: process.env.NODE_ENV,
    VERCEL_ENV: process.env.VERCEL_ENV,
    PIZZAOS_RELEASE_TARGET: process.env.PIZZAOS_RELEASE_TARGET,
    PIZZAOS_ENVIRONMENT: process.env.PIZZAOS_ENVIRONMENT,
    PIZZAOS_SERVICE_URL: process.env.PIZZAOS_SERVICE_URL,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    PIZZAOS_PILOT_ALIASES: process.env.PIZZAOS_PILOT_ALIASES,
    PIZZAOS_PRODUCTION_MODE: process.env.PIZZAOS_PRODUCTION_MODE,
    PIZZAOS_SANDBOX_MODE: process.env.PIZZAOS_SANDBOX_MODE,
    PIZZAOS_COPY_RECEIVER: process.env.PIZZAOS_COPY_RECEIVER,
    LINK_ADMIN: process.env.LINK_ADMIN,
    LINK_CLIENT: process.env.LINK_CLIENT,
  }, host);
}

export function landingDestinations(env: Environment, host?: string | null) {
  const target = classifyReleaseTarget(env);
  const dedicated = env.PIZZAOS_PILOT_ALIASES === "dedicated";
  if (target === "production" || env.PIZZAOS_PRODUCTION_MODE || env.PIZZAOS_COPY_RECEIVER) {
    if (target !== "production" || env.PIZZAOS_PRODUCTION_MODE !== "public" || dedicated || env.PIZZAOS_COPY_RECEIVER ||
      env.PIZZAOS_SANDBOX_MODE || env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || env.PIZZAOS_SERVICE_URL !== "https://api.pizzaos.app" ||
      (host !== undefined && host?.toLowerCase() !== "www.pizzaos.app") ||
      (env.LINK_ADMIN && env.LINK_ADMIN !== pilotOrigins.admin.pilot + "/poc") ||
      (env.LINK_CLIENT && env.LINK_CLIENT !== pilotOrigins.client.pilot + "/poc")) {
      throw new Error("Destinazioni landing non verificate.");
    }
    return { client: pilotOrigins.client.pilot, admin: pilotOrigins.admin.pilot, cms: "https://admin.pizzaos.app",
      registration: "https://admin.pizzaos.app", api: env.PIZZAOS_SERVICE_URL };
  }
  if (dedicated) {
    if (target !== "pilot" || env.PIZZAOS_SANDBOX_MODE || env.PIZZAOS_SERVICE_URL !== "https://api.pilot.pizzaos.app" ||
      (host !== undefined && host?.toLowerCase() !== "pilot.pizzaos.app") ||
      env.LINK_ADMIN !== pilotOrigins.admin.pilot + "/poc" || env.LINK_CLIENT !== pilotOrigins.client.pilot + "/poc") {
      throw new Error("Destinazioni landing non verificate.");
    }
    return { client: pilotOrigins.client.pilot, admin: pilotOrigins.admin.pilot, cms: pilotOrigins.admin.pilot,
      registration: pilotOrigins.admin.pilot, api: env.PIZZAOS_SERVICE_URL };
  }
  const [client, admin] = createDemoSuccessLinks({
    clientHref: env.LINK_CLIENT,
    adminHref: env.LINK_ADMIN,
  });
  const demo = { client: new URL(client.href).origin, admin: new URL(admin.href).origin };
  if ((env.NODE_ENV === "development" || env.NODE_ENV === "test") && !env.VERCEL_ENV && env.PIZZAOS_RELEASE_TARGET === undefined && env.PIZZAOS_ENVIRONMENT === undefined) {
    return { ...demo, cms: demo.admin, registration: demo.admin, api: env.PIZZAOS_SERVICE_URL };
  }
  const binding = target === "pilot" ? pilot : undefined;
  const validLink = (raw: string | undefined, origin: string) =>
    raw === undefined || [origin, origin + "/", origin + "/poc"].includes(raw);
  if (!binding || !validLink(env.LINK_ADMIN, binding.demoAdmin) || !validLink(env.LINK_CLIENT, binding.demoClient) || (env.PIZZAOS_SERVICE_URL ?? binding.api) !== binding.api ||
    demo.admin !== binding.demoAdmin || demo.client !== binding.demoClient) {
    throw new Error("Destinazioni landing non verificate.");
  }
  if (target === "pilot" && host?.toLowerCase() === new URL(pilotOrigins.landing.pilot).host) {
    return { client: pilotOrigins.client.pilot, admin: pilotOrigins.admin.pilot, cms: pilotOrigins.admin.pilot,
      registration: pilotOrigins.admin.pilot, api: binding.api };
  }
  return { ...demo, cms: binding.admin, registration: binding.admin, api: binding.api };
}
