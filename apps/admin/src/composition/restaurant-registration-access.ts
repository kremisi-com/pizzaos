import { proxyNetwork } from "@pizzaos/proxy-network";
import { headers } from "next/headers";
import type { RestaurantRegistrationView } from "@pizzaos/domain";

export async function hasRestaurantRegistration(cookie: string, origin: string): Promise<boolean> {
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  if (!endpoint || !secret) return false;
  try {
    const response = await fetch(new URL("/v1/pilot/restaurant-onboarding/registration", endpoint), {
      headers: { ...(process.env.VERCEL === "1" ? await proxyNetwork(secret, await headers()) : {}), cookie, "x-pizzaos-proxy-secret": secret, "x-pizzaos-origin": origin },
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return false;
    const data = await response.json() as Partial<RestaurantRegistrationView>;
    return Boolean(data.registration);
  } catch {
    return false;
  }
}
