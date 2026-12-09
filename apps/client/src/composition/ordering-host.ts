import { orderingSubdomainForHost } from "@pizzaos/domain";
import { cache } from "react";
import type { IndividualStore } from "@pizzaos/domain";

interface ResolvedOrderingSite extends Pick<IndividualStore, "headerImageId" | "logoImageId" | "logoBackgroundColor" | "logoCrop" | "clientPalette"> { storeId: string; name: string }

type OrderingSiteStatus = "ready" | "hidden" | "unassigned" | "unavailable";
interface ClientHost { origin: string; storefront: boolean; site?: OrderingSiteStatus }

export async function isStorefrontHost(authority: string | null): Promise<boolean> {
  return (await resolveClientHost(authority))?.storefront ?? false;
}

export async function resolveClientHost(authority: string | null, fallbackOrigin?: string): Promise<ClientHost | null> {
  const canonical = process.env.PIZZAOS_APP_ORIGIN ?? (process.env.NODE_ENV === "development" ? fallbackOrigin : undefined);
  const domain = process.env.PIZZAOS_ORDERING_DOMAIN?.trim().toLowerCase();
  if (!canonical) return null;
  if (!domain) return { origin: canonical, storefront: false };
  if (!authority || /[\s,/@?#\\%]/.test(authority)) return null;
  try {
    const url = new URL(`https://${authority}`);
    if (url.host === new URL(canonical).host) return { origin: canonical, storefront: false };
    if (url.port) return null;
    const legacy = process.env.PIZZAOS_CLIENT_LEGACY_HOSTS?.split(",").some(host => host.trim().toLowerCase() === url.hostname);
    if (!orderingSubdomainForHost(url.hostname, domain)) return legacy ? { origin: canonical, storefront: false } : null;
    if (legacy) {
      const site = await checkOrderingSite(url.origin);
      return site === "unassigned" ? { origin: canonical, storefront: false } : { origin: url.origin, storefront: true, site };
    }
    return { origin: url.origin, storefront: true };
  } catch {
    return null;
  }
}

export async function checkOrderingSite(origin: string): Promise<OrderingSiteStatus> {
  return (await readOrderingSite(origin)).status;
}

export async function getOrderingSiteIdentity(origin: string): Promise<Pick<IndividualStore, "id" | "name" | "headerImageId" | "logoImageId" | "logoBackgroundColor" | "logoCrop" | "clientPalette"> | undefined> {
  const { site } = await readOrderingSite(origin);
  return site ? { id: site.storeId, name: site.name, headerImageId: site.headerImageId, logoImageId: site.logoImageId, logoBackgroundColor: site.logoBackgroundColor, logoCrop: site.logoCrop, clientPalette: site.clientPalette } : undefined;
}

const readOrderingSite = cache(async (origin: string): Promise<{ status: OrderingSiteStatus; site?: ResolvedOrderingSite }> => {
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  if (!endpoint || !secret) return { status: "unavailable" };
  try {
    const response = await fetch(new URL("/v1/pilot/ordering-site", endpoint), {
      headers: { "x-pizzaos-proxy-secret": secret, "x-pizzaos-origin": origin },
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
