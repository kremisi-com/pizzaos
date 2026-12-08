import type { StoreStripeAdminApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

export function createStoreStripeAdminApi(): StoreStripeAdminApi {
  async function request<T>(storeId: string, method = "GET", suffix = "", body?: unknown): Promise<T> {
    const response = await fetch(`/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/stripe${suffix}`, {
      method, cache: "no-store", credentials: "same-origin",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    });
    if (!response.ok) {
      const error: unknown = await response.json().catch(() => null);
      const payload = error && typeof error === "object" ? error as Record<string, unknown> : {};
      throw new IndividualApiError(typeof payload.code === "string" ? payload.code : "service_unavailable",
        typeof payload.message === "string" ? payload.message : "Impossibile aggiornare il collegamento Stripe.");
    }
    return response.json() as Promise<T>;
  }
  return {
    read: storeId => request(storeId),
    reconcile: storeId => request(storeId, "POST", "/reconcile", {}),
    setEnabled: (storeId, input) => request(storeId, "PATCH", "", input),
    startOnboarding: (storeId, input) => request(storeId, "POST", "/onboarding", input),
    adoptExisting: (storeId, input) => request(storeId, "POST", "/adopt", input)
  };
}
