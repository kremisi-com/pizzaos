import { proxyNetwork } from "@pizzaos/proxy-network";
import { sandboxDemoCookies, sandboxDemoOrigins } from "@pizzaos/domain";
import { resolveClientHost, productionRequested, sandboxMode } from "./ordering-host";
/** The service, never a browser flag, decides whether this request can use the POC. */
export async function getExperienceMode(source: Pick<Headers, "get">, cookieHeader: string): Promise<"live" | "demo"> {
  if (productionRequested()) return "live";
  if (!/(?:^|;\s*)(?:__Host-)?pizzaos\.demo-session=/.test(cookieHeader)) return "live";
  const sandbox = sandboxMode(source);
  if (sandbox === "blocked" || sandbox === "operational") return "live";
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  const origin = (await resolveClientHost(source))?.origin;
  if (!endpoint || !secret || !origin) return "live";
  try {
    const response = await fetch(new URL("/api/pilot/auth/mode", endpoint), {
      headers: { ...await proxyNetwork(secret, source), cookie: sandbox === "demo" ? sandboxDemoCookies(cookieHeader) : cookieHeader,
        "x-pizzaos-proxy-secret": secret, "x-pizzaos-origin": origin },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return "live";
    const result: unknown = await response.json();
    return result !== null && typeof result === "object" && "mode" in result && result.mode === "demo" ? "demo" : "live";
  } catch { return "live"; }
}

export async function readSandboxSession(source: Headers): Promise<{ actorId: string } | "anonymous" | "unavailable"> {
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  const cookie = source.get("cookie");
  if (!secret || sandboxMode(source) !== "operational") return "unavailable";
  if (!cookie) return "anonymous";
  try {
    const response = await fetch(new URL("/api/pilot/auth/session", sandboxDemoOrigins.api), {
      headers: { ...await proxyNetwork(secret, source), cookie, "x-pizzaos-proxy-secret": secret,
        "x-pizzaos-origin": sandboxDemoOrigins.client },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return "unavailable";
    const session = await response.json() as { user?: { id?: string } } | null;
    if (session === null) return "anonymous";
    return typeof session?.user?.id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(session.user.id) ? { actorId: session.user.id } : "unavailable";
  } catch { return "unavailable"; }
}
