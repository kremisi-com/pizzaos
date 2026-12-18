import type { IndividualApi, MenuAdminApi, StoreAddressApi, StoreLogoApi, StoreHeaderApi, IngredientRemovalApi, InventoryApi, StoreProfileApi, OperationalBoardApi } from "@pizzaos/domain";
import { inventoryFormats, type QuantitySuggestion, type MenuWorkspace, STORE_HEADER_MAX_DIMENSION } from "@pizzaos/domain";
import type { OrderComposerApi } from "../../features/orders";
import { optimizeStoreLogo } from "./optimize-store-logo";

export class IndividualApiError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0, readonly uncertain = false) { super(message); this.name = "IndividualApiError"; }
}

export function createIndividualApi(): IndividualApi & StoreAddressApi & MenuAdminApi & StoreLogoApi & StoreHeaderApi & IngredientRemovalApi & InventoryApi & StoreProfileApi & OperationalBoardApi & OrderComposerApi {
  const base = "/api/pilot/v1/pilot";
  async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
    const upload = body instanceof File;
    try {
      const response = await fetch(`${base}${path}`, {
        method, cache: "no-store", credentials: "same-origin",
        headers: body === undefined ? undefined : { "Content-Type": upload ? body.type : "application/json" },
        body: upload ? body : body === undefined ? undefined : JSON.stringify(body)
      });
      if (!response.ok) {
        const error: unknown = await response.json().catch(() => null);
        const payload = error && typeof error === "object" ? error as Record<string, unknown> : {};
        throw new IndividualApiError(typeof payload.code === "string" ? payload.code : "service_unavailable",
          response.status < 500 && typeof payload.message === "string" ? payload.message : "Il servizio non è disponibile. Riprova tra poco.",
          response.status, method !== "GET" && response.status >= 500);
      }
      if (response.status === 204) return undefined as T;
      return await response.json() as T;
    } catch (failure) {
      if (failure instanceof IndividualApiError) throw failure;
      throw new IndividualApiError("service_unavailable", "Il servizio non è disponibile. Riprova tra poco.", 0, method !== "GET");
    }
  }
  const id = encodeURIComponent;
  const menu = (storeId: string) => `/stores/${id(storeId)}/menu-admin`;
  const removal = (storeId: string, ingredientId: string) => `/stores/${id(storeId)}/ingredients/${id(ingredientId)}/removal`;
  const board = (storeId: string) => `/stores/${id(storeId)}/operational-board`;
  return {
    operatorContact: (storeId, phone) => request("/operator/contact", "POST", { storeId, phone }),
    previewOperatorOrder: input => request("/operator/quote", "POST", input),
    createOperatorOrder: input => request("/operator/orders", "POST", input),
    readOperatorOrder: (storeId, key) => request(`/operator/orders/${id(key)}?storeId=${id(storeId)}`),
    searchDeliveryAddresses: (storeId, query) => request(`/stores/${id(storeId)}/delivery-address-search`, "POST", { query }),
    board: storeId => request(board(storeId)),
    setup: storeId => request(`${board(storeId)}/settings`),
    saveSettings: (storeId, patch) => request(`${board(storeId)}/settings`, "PATCH", patch),
    updateWork: (storeId, orderId, command) => request(`${board(storeId)}/orders/${id(orderId)}/work`, "POST", command),
    reschedule: (storeId, orderId, command) => request(`${board(storeId)}/orders/${id(orderId)}/reschedule`, "POST", command),
    previewIngredientRemoval: (storeId, ingredientId) => request(removal(storeId, ingredientId)),
    removeIngredient: (storeId, ingredientId, input) => request(removal(storeId, ingredientId), "POST", input),
    session: () => request("/session"),
    stores: () => request("/stores"),
    catalog: storeId => request(`/stores/${id(storeId)}`),
    workspace: storeId => request(menu(storeId)),
    saveDraft: (storeId, revision, draft) => request(`${menu(storeId)}/drafts`, "PUT", { revision, draft }),
    removeDraft: (storeId, revision, draftId) => request(`${menu(storeId)}/drafts/${id(draftId)}`, "DELETE", { revision }),
    previewPublication: (storeId, revision, draftId) => request(`${menu(storeId)}/publication-preview`, "POST", { revision, draftId }),
    publish: (storeId, revision, draftId, promotionRevision) => request(`${menu(storeId)}/publish`, "POST", { revision, draftId, ...(promotionRevision ? { promotionRevision } : {}) }),
    updatePublished: (storeId, mutation) => request(`${menu(storeId)}/published`, "PATCH", mutation),
    updatePublishedSuggestions: (storeId, mutation) => request(`${menu(storeId)}/published-suggestions`, "PATCH", mutation),
    uploadImage: (storeId, image) => request(`/stores/${id(storeId)}/menu-images`, "POST", image),
    imageGeneration: {
      start: (storeId, input) => request(`/stores/${id(storeId)}/menu-image-generations`, "POST", input),
      get: (storeId, requestId) => request(`/stores/${id(storeId)}/menu-image-generations/${id(requestId)}`),
      latest: (storeId, draftId, productId) => request(`/stores/${id(storeId)}/menu-image-generations?draftId=${id(draftId)}&productId=${id(productId)}`)
    },
    uploadHeader: async (storeId, image) => request(`/stores/${id(storeId)}/header-images`, "POST", await optimizeStoreLogo(image, STORE_HEADER_MAX_DIMENSION, "header")),
    uploadLogo: async (storeId, image) => request(`/stores/${id(storeId)}/logo-images`, "POST", await optimizeStoreLogo(image)),
    quote: cart => request("/quote", "POST", { cart }),
    checkout: input => request("/checkouts", "POST", input),
    orders: storeId => request(`/orders${storeId ? `?storeId=${id(storeId)}` : ""}`),
    reconcile: orderId => request(`/orders/${id(orderId)}/reconcile`, "POST", {}),
    action: (orderId, input) => request(`/orders/${id(orderId)}/actions`, "POST", input),
    notes: (orderId, notes) => request(`/orders/${id(orderId)}/notes`, "PATCH", { notes }),
    additionQuote: (orderId, lines) => request(`/orders/${id(orderId)}/additions/quote`, "POST", { lines }),
    additions: (orderId, input) => request(`/orders/${id(orderId)}/additions`, "POST", input),
    searchStoreAddresses: (storeId, query) => request(`/stores/${id(storeId)}/address-search`, "POST", { query }),
    suggestQuantities: async (storeId, ingredientIds) => {
      const workspace = await request<MenuWorkspace>(menu(storeId));
      const rows = await request<QuantitySuggestion[]>(`/stores/${id(storeId)}/inventory/quantity-suggestions`, "POST", { ingredientIds });
      return rows.map(row => ({ ...row, formats: inventoryFormats([workspace.published, ...workspace.drafts], row.ingredientId) }));
    },
    suggestAllergens: (storeId, ingredientIds) => request(`/stores/${id(storeId)}/inventory/allergen-suggestions`, "POST", { ingredientIds }),
    saveInventory: (storeId, mutation) => request(`/stores/${id(storeId)}/inventory`, "PUT", mutation),
    saveProfile: (store, addressConfirmation) => request(`/stores/${id(store.id)}/profile`, "PUT", {
      ...store, addressConfirmation, protectedOrderDates: undefined, slots: store.orderSchedule ? [] : store.slots
    }),
    saveStore: (store, addressConfirmation) => request(`/stores/${id(store.id)}`, "PUT", {
      ...store, addressConfirmation, menu: undefined, protectedOrderDates: undefined, slots: store.orderSchedule ? [] : store.slots
    }),
    invite: (storeId, email) => request(`/stores/${id(storeId)}/invitations`, "POST", { email })
  };
}
