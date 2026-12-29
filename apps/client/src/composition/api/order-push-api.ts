import type { OrderPushApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

/** Same-origin transport; customer/session ownership is always resolved by the service. */
export function createOrderPushApi(marketingCustomerId?: string): OrderPushApi {
  const base = "/api/pilot/v1/pilot/push";
  async function request<T>(path: string, body?: unknown): Promise<T> {
    const suffix = marketingCustomerId ? (path.includes("?") ? "&" : "?") + "purpose=marketing" : "";
    const response = await fetch(`${base}${path}${suffix}`, { method: body === undefined ? "GET" : "POST", cache: "no-store", credentials: "same-origin",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
    if (!response.ok) {
      const value: unknown = await response.json().catch(() => null);
      const payload = value && typeof value === "object" ? value as Record<string, unknown> : {};
      throw new IndividualApiError(typeof payload.code === "string" ? payload.code : "service_unavailable",
        typeof payload.message === "string" ? payload.message : "Notifiche temporaneamente non disponibili.");
    }
    return response.status === 204 ? undefined as T : response.json() as Promise<T>;
  }
  return {
    configuration: (storeId, endpoint) => request(`?${new URLSearchParams({ storeId, ...(endpoint ? { endpoint } : {}) })}`),
    subscribe: async (storeId, subscription) => { await request("/subscriptions", { storeId, subscription, expectedCustomerId: marketingCustomerId }); },
    unsubscribe: async (storeId, endpoint) => { await request("/unsubscribe", { storeId, endpoint, expectedCustomerId: marketingCustomerId }); }
  };
}
