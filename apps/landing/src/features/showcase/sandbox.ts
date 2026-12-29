// The isolated demo has no CMS, registration, manual access or delivery providers.
// Only public routing values are compiled into the deployment.
export const sandbox = {
  origin: "https://sandbox.pizzaos.app",
  api: "https://api.sandbox.pizzaos.app",
  admin: "https://admin.sandbox.pizzaos.app",
  client: "https://client.sandbox.pizzaos.app",
};

export function isSandbox() {
  return process.env.PIZZAOS_RELEASE_TARGET === "sandbox" || Boolean(process.env.PIZZAOS_SANDBOX_MODE);
}

export function sandboxAuthority(host: string | null) {
  return /(?:^|\.)sandbox\.pizzaos\.app\.?(?::\d+)?$/i.test(host ?? "");
}

export function operationalSandbox() {
  return process.env.PIZZAOS_RELEASE_TARGET === "sandbox" &&
    process.env.PIZZAOS_ENVIRONMENT === "test" && process.env.PIZZAOS_SANDBOX_MODE === "operational" &&
    process.env.PIZZAOS_SERVICE_URL === sandbox.api;
}

export function sandboxRoutingValid() {
  if (operationalSandbox()) return true;
  return process.env.PIZZAOS_RELEASE_TARGET === "sandbox" &&
    process.env.PIZZAOS_ENVIRONMENT === "test" && process.env.PIZZAOS_SANDBOX_MODE === "demo" &&
    process.env.PIZZAOS_SERVICE_URL === sandbox.api &&
    process.env.LINK_ADMIN === sandbox.admin + "/poc" && process.env.LINK_CLIENT === sandbox.client + "/poc";
}

/** Runtime only. Never return credentials as page props. */
export function sandboxCredentials(host: string | null) {
  if (operationalSandbox() || !sandboxRoutingValid() || host?.toLowerCase() !== new URL(sandbox.origin).host) return null;
  const proxy = process.env.PIZZAOS_SITE_PROXY_SECRET?.trim();
  const handoff = process.env.PIZZAOS_DEMO_HANDOFF_SECRET?.trim();
  if (!proxy || proxy.length < 32 || !handoff || handoff.length < 32 || proxy === handoff) return null;
  return { proxy, handoff };
}
