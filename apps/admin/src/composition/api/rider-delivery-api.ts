import type { DeliveryAdminApi, DeliveryDispatchOptionsApi, RiderDeliveryApi, RiderTrackingApi, TipLedgerApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

const base = "/api/pilot/v1/pilot";
const id = encodeURIComponent;

async function request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${base}${path}`, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    signal,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => null);
    const payload = error && typeof error === "object" ? error as Record<string, unknown> : {};
    throw new IndividualApiError(typeof payload.code === "string" ? payload.code : "service_unavailable",
      typeof payload.message === "string" ? payload.message : "Il servizio non è disponibile. Riprova tra poco.");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function createDeliveryDispatchOptionsApi(): DeliveryDispatchOptionsApi {
  return {
    dispatchOptions: (orderId, signal) => request(`/orders/${id(orderId)}/dispatch-options`, "GET", undefined, signal),
  };
}

export function createRiderDeliveryApi(): RiderDeliveryApi {
  return {
    session: () => request("/rider/session"),
    deliveries: () => request("/rider/deliveries"),
    push: {
      configuration: (storeId, endpoint) => request("/rider/push?" + new URLSearchParams({ storeId, ...(endpoint ? { endpoint } : {}) })),
      subscribe: (storeId, subscription) => request("/rider/push/subscriptions", "POST", { storeId, subscription }),
      unsubscribe: (storeId, endpoint) => request("/rider/push/unsubscribe", "POST", { storeId, endpoint })
    },
    load: storeId => request(`/rider/stores/${id(storeId)}/load`),
    availability: (storeId, command) => request(`/rider/stores/${id(storeId)}/availability`, "POST", command),
    startLoad: (storeId, command) => request(`/rider/stores/${id(storeId)}/depart`, "POST", command),
    complete: (orderId, collection) => request(`/rider/deliveries/${id(orderId)}/complete`, "POST", collection ? { collection } : {}),
    reportFailure: (orderId, note) => request(`/rider/deliveries/${id(orderId)}/failure`, "POST", { note })
  };
}

export function createRiderTrackingApi(): RiderTrackingApi {
  return {
    current: () => request("/rider/tracking"),
    select: input => request("/rider/tracking", "PUT", input),
    publish: sample => request("/rider/tracking/position", "POST", sample),
  };
}

export function createTipLedgerApi(): TipLedgerApi {
  return {
    list: (storeId, filters) => {
      const query = new URLSearchParams();
      if (filters?.riderId) query.set("riderId", filters.riderId);
      if (filters?.status) query.set("status", filters.status);
      if (filters?.cursor) query.set("cursor", filters.cursor);
      const suffix = query.toString();
      return request(`/stores/${id(storeId)}/tips${suffix ? `?${suffix}` : ""}`);
    },
    read: (storeId, tipId) => request(`/stores/${id(storeId)}/tips/${id(tipId)}`),
    settle: (storeId, tipId, expectedRevision) => request(`/stores/${id(storeId)}/tips/${id(tipId)}/settle`, "POST", { expectedRevision })
  };
}

export function createDeliveryAdminApi(): DeliveryAdminApi {
  return {
    availability: (storeId, command) => request(`/rider/stores/${id(storeId)}/availability`, "POST", command),
    riders: storeId => request(`/stores/${id(storeId)}/riders`),
    inviteRider: (storeId, email, name) => request(`/stores/${id(storeId)}/riders`, "POST", { email, name }),
    setRiderActive: (storeId, riderId, active) => request(`/stores/${id(storeId)}/riders/${id(riderId)}`, "PATCH", { active }),
    assignments: storeId => request(`/stores/${id(storeId)}/deliveries`),
    assign: (orderId, riderId, expectedRevision) => request(`/orders/${id(orderId)}/assignment`, "PUT", { riderId, expectedRevision })
  };
}
