import { classifyReleaseTarget } from "./release-target";

export const sandboxRiderOrigin = "https://rider.sandbox.pizzaos.app";

export const sandboxDemoOrigins = {
  landing: "https://sandbox.pizzaos.app",
  api: "https://api.sandbox.pizzaos.app",
  admin: "https://admin.sandbox.pizzaos.app",
  client: "https://client.sandbox.pizzaos.app",
} as const;

/** Strip unrelated parent-domain cookies before forwarding demo traffic. */
export function sandboxDemoCookies(header: string): string {
  return header.split(";").map(value => value.trim())
    .filter(value => /^__Host-pizzaos\.demo-(?:session|csrf)=/.test(value)).join("; ");
}

/** The demo has no operational users, registration, OAuth or payment surface. */
export function sandboxDemoAuthAllowed(method: string, pathname: string, origin: string | null, appOrigin: string): boolean {
  if (appOrigin !== sandboxDemoOrigins.admin && appOrigin !== sandboxDemoOrigins.client) return false;
  if (method === "GET") return pathname === "/api/pilot/auth/mode" || pathname === "/api/pilot/auth/demo";
  if (method !== "POST") return false;
  return (pathname === "/api/pilot/auth/demo/handoff" && origin === sandboxDemoOrigins.landing) ||
    (pathname === "/api/pilot/auth/demo/signout" && origin === appOrigin);
}

/** Never fall through to a live route when any sandbox binding is incomplete. */
export function sandboxDemoWebMode(
  surface: "admin" | "client",
  host: string | null,
  env: Readonly<Record<string, string | undefined>>,
): "off" | "blocked" | "demo" | "operational" {
  const authority = host?.toLowerCase();
  if (env.PIZZAOS_RELEASE_TARGET !== "sandbox" && env.PIZZAOS_SANDBOX_MODE === undefined &&
    !authority?.endsWith(".sandbox.pizzaos.app") && !env.PIZZAOS_APP_ORIGIN?.includes(".sandbox.pizzaos.app") &&
    env.PIZZAOS_SERVICE_URL !== sandboxDemoOrigins.api) return "off";
  if (env.PIZZAOS_SANDBOX_MODE === "operational") {
    const rider = surface === "admin" && env.PIZZAOS_RIDER_ORIGIN === sandboxRiderOrigin;
    return classifyReleaseTarget(env) === "sandbox" && env.PIZZAOS_APP_ORIGIN === sandboxDemoOrigins[surface] &&
      env.PIZZAOS_SERVICE_URL === sandboxDemoOrigins.api && (env.PIZZAOS_PROXY_SECRET?.trim().length ?? 0) >= 32 &&
      !env.PIZZAOS_ORDERING_DOMAIN && (surface === "admin" ? rider : !env.PIZZAOS_RIDER_ORIGIN) &&
      (authority === new URL(sandboxDemoOrigins[surface]).host || (rider && authority === new URL(sandboxRiderOrigin).host))
      ? "operational" : "blocked";
  }
  return classifyReleaseTarget(env) === "sandbox" && env.PIZZAOS_SANDBOX_MODE === "demo" &&
    env.PIZZAOS_APP_ORIGIN === sandboxDemoOrigins[surface] && authority === new URL(sandboxDemoOrigins[surface]).host &&
    env.PIZZAOS_SERVICE_URL === sandboxDemoOrigins.api && (env.PIZZAOS_PROXY_SECRET?.trim().length ?? 0) >= 32 &&
    !env.PIZZAOS_RIDER_ORIGIN && !env.PIZZAOS_ORDERING_DOMAIN ? "demo" : "blocked";
}
