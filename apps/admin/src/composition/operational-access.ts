import { proxyNetwork } from "@pizzaos/proxy-network";
import { headers } from "next/headers";
import type { OperationalSurface } from "./operational-host";
import { resolveOperationalHost, sandboxMode } from "./operational-host";

export type OperationalAccess = "allowed" | "anonymous" | "denied" | "unavailable";
export type OperationalIdentity =
  | { access: "anonymous" | "unavailable" }
  | { access: "allowed" | "denied"; actorId: string; superadmin: boolean; storeIds: string[] };

/** Ask the authoritative service for access to this area, without caching identity. */
export async function getOperationalAccess(surface: OperationalSurface, cookieHeader: string, origin: string): Promise<OperationalAccess> {
  return (await getOperationalIdentity(surface, cookieHeader, origin)).access;
}

export async function getOperationalIdentity(surface: OperationalSurface, cookieHeader: string, origin: string): Promise<OperationalIdentity> {
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  if (!endpoint || !secret) return { access: "unavailable" };
  try {
    const source = new Headers({ host: new URL(origin).host });
    const host = resolveOperationalHost({ url: origin, headers: source });
    if (!host || host.origin !== origin || (host.separateHosts && host.surface !== surface)) return { access: "unavailable" };
    const response = await fetch(new URL(surface === "rider" ? "/v1/pilot/rider/session" : "/v1/pilot/session", endpoint), {
      headers: { ...(process.env.VERCEL === "1" ? await proxyNetwork(secret, await headers()) : {}), cookie: cookieHeader, "x-pizzaos-proxy-secret": secret, "x-pizzaos-origin": origin },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000)
    });
    if (response.status === 401 && sandboxMode(source) === "operational") return { access: "anonymous" };
    if (!response.ok) return { access: "unavailable" };
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("actor" in data) || !("storeIds" in data)
      || !Array.isArray(data.storeIds) || !data.storeIds.every(id => typeof id === "string" && id.length > 0)) return { access: "unavailable" };
    if (data.actor === null) return { access: "anonymous" };
    if (!data.actor || typeof data.actor !== "object" || !("id" in data.actor) || typeof data.actor.id !== "string"
      || !("email" in data.actor) || typeof data.actor.email !== "string") return { access: "unavailable" };
    if (surface === "admin" && (!("superadmin" in data) || typeof data.superadmin !== "boolean")) return { access: "unavailable" };
    const superadmin = surface === "admin" && "superadmin" in data && data.superadmin === true;
    return { access: data.storeIds.length > 0 || superadmin ? "allowed" : "denied", actorId: data.actor.id, superadmin, storeIds: data.storeIds };
  } catch { return { access: "unavailable" }; }
}
