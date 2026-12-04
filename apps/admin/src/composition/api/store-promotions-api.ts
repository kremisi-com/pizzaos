import type { StorePromotionsAdminApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

/** Administrative transport only; state and generation belong to the owning service. */
export function createStorePromotionsAdminApi(): StorePromotionsAdminApi {
  const id = encodeURIComponent;
  const root = (storeId: string) => `/api/pilot/v1/pilot/stores/${id(storeId)}`;
  const offers = (storeId: string) => `${root(storeId)}/offers`;
  async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const file = body instanceof File;
    try {
      const response = await fetch(path, { method, cache: "no-store", credentials: "same-origin",
        headers: body === undefined ? undefined : { "Content-Type": file ? body.type : "application/json" },
        body: file ? body : body === undefined ? undefined : JSON.stringify(body) });
      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        const error = data && typeof data === "object" ? data as Record<string, unknown> : {};
        throw new IndividualApiError(typeof error.code === "string" ? error.code : "service_unavailable",
          typeof error.message === "string" && response.status < 500 ? error.message : "Promozioni non disponibili. Riprova.", response.status, method !== "GET" && response.status >= 500);
      }
      return await response.json() as T;
    } catch (error) {
      if (error instanceof IndividualApiError) throw error;
      throw new IndividualApiError("service_unavailable", "Esito non verificato. Rileggi prima di riprovare.", 0, method !== "GET");
    }
  }
  return {
    list: storeId => request(`${offers(storeId)}/admin`),
    create: (storeId, input) => request(`${offers(storeId)}/admin`, "POST", input),
    save: (storeId, promotionId, input) => request(`${offers(storeId)}/${id(promotionId)}/admin`, "PATCH", input),
    publish: (storeId, promotionId, input) => request(`${offers(storeId)}/${id(promotionId)}/publish`, "POST", input),
    suspend: (storeId, promotionId, input) => request(`${offers(storeId)}/${id(promotionId)}/suspend`, "POST", input),
    reorder: (storeId, input) => request(`${offers(storeId)}/order`, "PUT", input),
    uploadImage: storeIdFileUpload,
    imageGeneration: {
      start: (storeId, input) => request(`${root(storeId)}/offer-image-generation`, "POST", input),
      get: (storeId, requestId) => request(`${root(storeId)}/offer-image-generation/${id(requestId)}`),
      latest: (storeId, draftId, productId) => request(`${root(storeId)}/offer-image-generation/latest?draftId=${id(draftId)}&productId=${id(productId)}`)
    }
  };
  async function storeIdFileUpload(storeId: string, file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) throw new IndividualApiError("invalid_input", "Scegli JPEG, PNG o WebP da 2 MB o meno.");
    return request<{ imageId: string }>(`${root(storeId)}/offer-images`, "POST", file);
  }
}
