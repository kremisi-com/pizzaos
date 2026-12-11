import type { StorePromotionsClientApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

/** Same-origin cookies identify the customer/guest. A request never supplies an owner or a price. */
export function createStorePromotionsApi(): StorePromotionsClientApi {
  async function request<T>(storeId: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}${path}`, {
      method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => null);
      const value = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
      throw new IndividualApiError(typeof value.code === "string" ? value.code : "service_unavailable",
        typeof value.message === "string" ? value.message : "Non è stato possibile recuperare la promozione.");
    }
    return response.json() as Promise<T>;
  }
  const id = encodeURIComponent;
  return {
    list: storeId => request(storeId, "/offers"),
    schedule: storeId => request(storeId, "/offers/schedule"),
    awards: storeId => request(storeId, "/offers/awards"),
    destination: (storeId, promotionId) => request(storeId, `/offers/${id(promotionId)}/destination`),
    context: (storeId, promotionId) => request(storeId, `/offers/${id(promotionId)}/context`),
    activationContext: (storeId, activationId) => request(storeId, `/offer-activations/${id(activationId)}/context`),
    activate: (storeId, promotionId, input) => request(storeId, `/offers/${id(promotionId)}/activate`, input)
  };
}
