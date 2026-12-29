import { checkoutSession } from "./checkout-session";
import type { AssistedCartPreview, CustomerDeliveryTrackingApi, CustomerTipApi, IndividualApi, IndividualAvailability } from "@pizzaos/domain";

function availabilityPayload(value: unknown): IndividualAvailability | undefined {
  if (!value || typeof value !== "object" || !("storeId" in value) || typeof value.storeId !== "string"
    || !("lines" in value) || !Array.isArray(value.lines) || !value.lines.length || value.lines.length > 100
    || !("issues" in value) || !Array.isArray(value.issues) || !value.issues.length || value.issues.length > value.lines.length) return;
  const lines: unknown[] = value.lines;
  if (!lines.every(line => Boolean(line && typeof line === "object" && "productId" in line && typeof line.productId === "string"
    && "quantity" in line && typeof line.quantity === "number" && Number.isSafeInteger(line.quantity) && line.quantity > 0
    && "notes" in line && typeof line.notes === "string" && "optionIds" in line && Array.isArray(line.optionIds)
    && line.optionIds.every((id: unknown) => typeof id === "string")))) return;
  const indices = new Set<number>();
  for (const issue of value.issues as unknown[]) {
    if (!issue || typeof issue !== "object" || !("lineIndex" in issue) || typeof issue.lineIndex !== "number"
      || !Number.isSafeInteger(issue.lineIndex) || issue.lineIndex < 0 || issue.lineIndex >= lines.length || indices.has(issue.lineIndex)
      || !("productId" in issue) || !("name" in issue) || typeof issue.name !== "string" || !issue.name.trim()
      || !("requestedQuantity" in issue) || !("availableQuantity" in issue) || typeof issue.availableQuantity !== "number"
      || !Number.isSafeInteger(issue.availableQuantity) || issue.availableQuantity < 0
      || !("reason" in issue) || !["unavailable", "quantity", "shared_stock"].includes(String(issue.reason))) return;
    const line = lines[issue.lineIndex] as { productId: string; quantity: number };
    if (issue.productId !== line.productId || issue.requestedQuantity !== line.quantity || issue.availableQuantity >= line.quantity) return;
    indices.add(issue.lineIndex);
  }
  // Optional line fields are echoed, never executed; the controller also requires an exact current draft match.
  return value as IndividualAvailability;
}

export class IndividualApiError extends Error {
  constructor(readonly code: string, message: string, readonly availability?: IndividualAvailability, readonly planningAdvice?:unknown) { super(message); this.name = "IndividualApiError"; }
}

const base = "/api/pilot/v1/pilot";
async function request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal, headers?:Record<string,string>): Promise<T> {
    const response = await fetch(`${base}${path}`, {
      method, cache: "no-store", credentials: "same-origin", signal,
      headers: body === undefined ? undefined : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      const error: unknown = await response.json().catch(() => null);
      const payload = error && typeof error === "object" ? error as Record<string, unknown> : {};
      throw new IndividualApiError(typeof payload.code === "string" ? payload.code : "service_unavailable",
        typeof payload.message === "string" ? payload.message : "Il servizio non è disponibile. Riprova tra poco.",
        ["inventory_changed", "product_unavailable"].includes(String(payload.code)) ? availabilityPayload(payload.availability) : undefined,payload.planningAdvice);
    }
    if (response.status === 204) return undefined as T;
    return response.json() as Promise<T>;
}

export function createCustomerDeliveryTrackingApi(): CustomerDeliveryTrackingApi {
  return { read: (orderId, signal) => request(`/orders/${encodeURIComponent(orderId)}/tracking`, "GET", undefined, signal) };
}

export function readAssistedCart(id: string, signal?: AbortSignal): Promise<AssistedCartPreview> {
  return request(`/assisted-carts/${encodeURIComponent(id)}`, "GET", undefined, signal);
}

export function createCustomerTipApi(): CustomerTipApi {
  const path = (orderId: string) => `/orders/${encodeURIComponent(orderId)}/tip`;
  return {
    read: orderId => request(path(orderId)),
    start: (orderId, input) => request(path(orderId), "POST", input),
    reconcile: orderId => request(`${path(orderId)}/reconcile`, "POST", {}),
    cancel: (orderId, tipId) => request(`${path(orderId)}/cancel`, "POST", { tipId })
  };
}

export function createIndividualApi(): IndividualApi {
  const measure=checkoutSession();
  const id = encodeURIComponent;
  return {
    session: () => request("/session"),
    confirmDocuments: input => request("/customer-documents", "PUT", input),
    stores: () => request("/stores"),
    catalog: storeId => request(`/stores/${id(storeId)}`),
    publicCatalog: storeId => request(`/stores/${id(storeId)}?audience=public`),
    cartPrices: (storeId, input) => request(`/stores/${id(storeId)}/cart-prices`, "POST", input),
    searchDeliveryAddresses: (storeId, query, signal) => request(`/stores/${id(storeId)}/delivery-address-search`, "POST", { query }, signal),
    locateDeliveryAddress: (storeId, coordinates, signal) => request(`/stores/${id(storeId)}/delivery-address-location`, "POST", coordinates, signal),
    quote: cart => measure(cart.storeId,false,h=>request("/quote", "POST", { cart },undefined,h)),
    checkout: input => measure(input.cart.storeId,true,h=>request("/checkouts", "POST", input,undefined,h)),
    orders: storeId => request(`/orders${storeId ? `?storeId=${id(storeId)}` : ""}`),
    reconcile: orderId => request(`/orders/${id(orderId)}/reconcile`, "POST", {}),
    action: (orderId, input) => request(`/orders/${id(orderId)}/actions`, "POST", input),
    notes: (orderId, notes) => request(`/orders/${id(orderId)}/notes`, "PATCH", { notes }),
    additionQuote: (orderId, lines) => request(`/orders/${id(orderId)}/additions/quote`, "POST", { lines }),
    additions: (orderId, input) => request(`/orders/${id(orderId)}/additions`, "POST", input),
    saveStore: store => request(`/stores/${id(store.id)}`, "PUT", store),
    invite: (storeId, email) => request(`/stores/${id(storeId)}/invitations`, "POST", { email })
  };
}
