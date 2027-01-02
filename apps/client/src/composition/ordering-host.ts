import { proxyNetwork } from "@pizzaos/proxy-network";
import { classifyReleaseTarget, orderingSubdomainForHost, pilotOrigin, sandboxDemoWebMode } from "@pizzaos/domain";
import { cache } from "react";
import type { IndividualStore } from "@pizzaos/domain";

interface ResolvedOrderingSite extends Pick<IndividualStore, "headerImageId" | "logoImageId" | "logoBackgroundColor" | "logoCrop" | "clientPalette"> { storeId: string; name: string }

type OrderingSiteStatus = "ready" | "hidden" | "unassigned" | "unavailable";
interface ClientHost { origin: string; storefront: boolean; site?: OrderingSiteStatus }

type RequestHeaders = Pick<Headers, "get">;

/** Validate server-owned bindings before forwarding credentials or choosing a session. */
export function productionRequested() {
  return process.env.PIZZAOS_RELEASE_TARGET === "production" || process.env.PIZZAOS_ENVIRONMENT === "production"
    || process.env.PIZZAOS_PRODUCTION_MODE !== undefined || process.env.PIZZAOS_COPY_RECEIVER !== undefined;
}

function isolatedHostAllowed(host: string | null) {
  const dedicated = process.env.PIZZAOS_PILOT_ALIASES === "dedicated";
  const browser = process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION;
  if (browser !== undefined && (browser === "1") !== productionRequested()) return false;
  if (!productionRequested() && !dedicated) return true;
  const target = classifyReleaseTarget({
    PIZZAOS_RELEASE_TARGET: process.env.PIZZAOS_RELEASE_TARGET,
    PIZZAOS_ENVIRONMENT: process.env.PIZZAOS_ENVIRONMENT,
  });
  if (dedicated ? productionRequested() || target !== "pilot"
    : target !== "production" || process.env.PIZZAOS_PRODUCTION_MODE !== "public") return false;
  const domain = dedicated ? "pilot.pizzaos.app" : "pizzaos.app";
  const authority = host?.toLowerCase();
  return process.env.PIZZAOS_COPY_RECEIVER === undefined && process.env.PIZZAOS_SANDBOX_MODE === undefined
    && (dedicated || (process.env.PIZZAOS_PAYMENTS_DISABLED === "true"
      ? !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
      : process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith("pk_live_") === true))
    && process.env.PIZZAOS_SERVICE_URL === "https://api." + domain
    && process.env.PIZZAOS_ORDERING_DOMAIN === domain
    && (process.env.PIZZAOS_PROXY_SECRET?.trim().length ?? 0) >= 32
    && process.env.PIZZAOS_APP_ORIGIN === "https://client." + domain
    && !process.env.PIZZAOS_CLIENT_LEGACY_HOSTS && !process.env.PIZZAOS_RIDER_ORIGIN
    && (!dedicated || !process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY.startsWith("pk_test_"))
    && Boolean(authority && (authority === "client." + domain || orderingSubdomainForHost(authority, domain)));
}

export function sandboxMode(headers: Pick<Headers, "get">) {
  if (!isolatedHostAllowed(headers.get("host"))) return "blocked";
  return sandboxDemoWebMode("client", headers.get("host"), {
    PIZZAOS_RELEASE_TARGET: process.env.PIZZAOS_RELEASE_TARGET,
    PIZZAOS_ENVIRONMENT: process.env.PIZZAOS_ENVIRONMENT,
    PIZZAOS_SANDBOX_MODE: process.env.PIZZAOS_SANDBOX_MODE,
    PIZZAOS_APP_ORIGIN: process.env.PIZZAOS_APP_ORIGIN,
    PIZZAOS_SERVICE_URL: process.env.PIZZAOS_SERVICE_URL,
    PIZZAOS_PROXY_SECRET: process.env.PIZZAOS_PROXY_SECRET,
    PIZZAOS_RIDER_ORIGIN: process.env.PIZZAOS_RIDER_ORIGIN,
    PIZZAOS_ORDERING_DOMAIN: process.env.PIZZAOS_ORDERING_DOMAIN,
  });
}

export async function isStorefrontHost(source: RequestHeaders): Promise<boolean> {
  return (await resolveClientHost(source))?.storefront ?? false;
}

export async function resolveClientHost(source: RequestHeaders, fallbackOrigin?: string): Promise<ClientHost | null> {
  if (sandboxMode(source) === "blocked") return null;
  const authority = source.get("host");
  const canonical = process.env.PIZZAOS_APP_ORIGIN ?? (process.env.NODE_ENV === "development" ? fallbackOrigin : undefined);
  const domain = process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase();
  if (!canonical) return null;
  if (!domain && process.env.PIZZAOS_RELEASE_TARGET !== "pilot") return { origin: canonical, storefront: false };
  if (!authority || /[\s,/@?#\\%]/.test(authority)) return null;
  try {
    const url = new URL(`https://${authority}`);
    if (url.host === new URL(canonical).host) return { origin: canonical, storefront: false };
    if (!domain) return null;
    const target = classifyReleaseTarget({ PIZZAOS_RELEASE_TARGET: process.env.PIZZAOS_RELEASE_TARGET, PIZZAOS_ENVIRONMENT: process.env.PIZZAOS_ENVIRONMENT });
    const pilot = pilotOrigin("client", canonical, target ?? undefined);
    if (pilot && authority.toLowerCase() === new URL(pilot).host) return { origin: pilot, storefront: false };
    if (url.port) return null;
    const legacy = process.env.PIZZAOS_CLIENT_LEGACY_HOSTS?.split(",").some(host => host.trim().toLowerCase() === url.hostname);
    if (!orderingSubdomainForHost(url.hostname, domain)) return legacy ? { origin: canonical, storefront: false } : null;
    if (legacy) {
      const site = await checkOrderingSite(url.origin, source);
      return site === "unassigned" ? { origin: canonical, storefront: false } : { origin: url.origin, storefront: true, site };
    }
    return { origin: url.origin, storefront: true };
  } catch {
    return null;
  }
}

export async function checkOrderingSite(origin: string, source: RequestHeaders): Promise<OrderingSiteStatus> {
  return (await readOrderingSite(origin, source)).status;
}

export async function getOrderingSiteIdentity(origin: string, source: RequestHeaders): Promise<Pick<IndividualStore, "id" | "name" | "headerImageId" | "logoImageId" | "logoBackgroundColor" | "logoCrop" | "clientPalette"> | undefined> {
  const { site } = await readOrderingSite(origin, source);
  return site ? { id: site.storeId, name: site.name, headerImageId: site.headerImageId, logoImageId: site.logoImageId, logoBackgroundColor: site.logoBackgroundColor, logoCrop: site.logoCrop, clientPalette: site.clientPalette } : undefined;
}

const readOrderingSite = cache(async (origin: string, source: RequestHeaders): Promise<{ status: OrderingSiteStatus; site?: ResolvedOrderingSite }> => {
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  if (!endpoint || !secret) return { status: "unavailable" };
  try {
    const response = await fetch(new URL("/v1/pilot/ordering-site", endpoint), {
      headers: { ...await proxyNetwork(secret, source), "x-pizzaos-proxy-secret": secret, "x-pizzaos-origin": origin },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return { status: response.status === 404 ? "unassigned" : "unavailable" };
    const site = await response.json() as ResolvedOrderingSite & { hidden?: boolean };
    if (site.hidden === true) return { status: "hidden" };
    if (typeof site.storeId !== "string" || typeof site.name !== "string") return { status: "unavailable" };
    return { status: "ready", site };
  } catch {
    return { status: "unavailable" };
  }
});
