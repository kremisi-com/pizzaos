import { classifyReleaseTarget, commercialReleaseEnabled, pilotOrigins } from "@pizzaos/domain";
import { createDemoSuccessLinks } from "../home/demo-links";

type Environment = Readonly<Record<string, string | undefined>>;
type Binding = { admin: string; api: string; demoAdmin: string; demoClient: string };

const pilot: Binding = {
  admin: "https://admin.pizzaos.app",
  api: "https://api.pizzaos.app",
  demoAdmin: "https://admin.pizzaos.app",
  demoClient: "https://client.pizzaos.app",
};

// Only reviewed deployment bindings can supply the registration and CMS authority.
const approved: Partial<Record<"pilot" | "production", Binding>> = { pilot };

// Literal reads are replaced by Next at compile time for hosted releases.
export function deployedDestinations(host?: string | null) {
  return landingDestinations({
    NODE_ENV: process.env.NODE_ENV,
    VERCEL_ENV: process.env.VERCEL_ENV,
    PIZZAOS_RELEASE_TARGET: process.env.PIZZAOS_RELEASE_TARGET,
    PIZZAOS_ENVIRONMENT: process.env.PIZZAOS_ENVIRONMENT,
    PIZZAOS_SERVICE_URL: process.env.PIZZAOS_SERVICE_URL,
    LINK_ADMIN: process.env.LINK_ADMIN,
    LINK_CLIENT: process.env.LINK_CLIENT,
  }, host);
}

export function landingDestinations(env: Environment, host?: string | null) {
  const [client, admin] = createDemoSuccessLinks({
    clientHref: env.LINK_CLIENT,
    adminHref: env.LINK_ADMIN,
  });
  const demo = { client: new URL(client.href).origin, admin: new URL(admin.href).origin };
  if ((env.NODE_ENV === "development" || env.NODE_ENV === "test") && !env.VERCEL_ENV && env.PIZZAOS_RELEASE_TARGET === undefined && env.PIZZAOS_ENVIRONMENT === undefined) {
    return { ...demo, cms: demo.admin, registration: demo.admin, api: env.PIZZAOS_SERVICE_URL };
  }
  const target = classifyReleaseTarget(env);
  const binding = target === "pilot" || (target === "production" && commercialReleaseEnabled(target))
    ? approved[target] : undefined;
  const validLink = (raw: string | undefined, origin: string) =>
    raw === undefined || [origin, origin + "/", origin + "/poc"].includes(raw);
  if (!binding || !validLink(env.LINK_ADMIN, binding.demoAdmin) || !validLink(env.LINK_CLIENT, binding.demoClient) || (env.PIZZAOS_SERVICE_URL ?? binding.api) !== binding.api ||
    demo.admin !== binding.demoAdmin || demo.client !== binding.demoClient ||
    (target === "production" && [demo.admin, demo.client].includes(binding.admin))) {
    throw new Error("Destinazioni landing non verificate.");
  }
  if (target === "pilot" && host?.toLowerCase() === new URL(pilotOrigins.landing.pilot).host) {
    return { client: pilotOrigins.client.pilot, admin: pilotOrigins.admin.pilot, cms: pilotOrigins.admin.pilot,
      registration: pilotOrigins.admin.pilot, api: binding.api };
  }
  return { ...demo, cms: binding.admin, registration: binding.admin, api: binding.api };
}
