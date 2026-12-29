import type { CustomerPrivacyApi, CustomerEngagementApi, CustomerMembershipApi, CustomerProfileApi } from "@pizzaos/domain";

export class CustomerProfileError extends Error {
  constructor(readonly code: string, message: string, readonly uncertain = false) { super(message); }
}
async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/pilot/v1/pilot/${path}`, { method, cache: "no-store", credentials: "same-origin",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  } catch { throw new CustomerProfileError("network_error", "Connessione interrotta. Verifica il salvataggio prima di riprovare.", method !== "GET"); }
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const value = data && typeof data === "object" ? data as Record<string, unknown> : {};
    throw new CustomerProfileError(typeof value.code === "string" ? value.code : "service_unavailable",
      typeof value.message === "string" ? value.message : "Dati temporaneamente non disponibili. Riprova.", method !== "GET" && response.status >= 500);
  }
  if (response.status === 204) return undefined as T;
  try { return await response.json() as T; }
  catch { throw new CustomerProfileError("invalid_response", "Risposta non disponibile. Verifica lo stato e riprova.", method !== "GET"); }
}
export function createCustomerPrivacyApi(): CustomerPrivacyApi {
  return {
    read: id => request("customer-privacy?expectedCustomerId=" + encodeURIComponent(id)),
    submit: input => request("customer-privacy", "POST", input)
  };
}
export function createCustomerProfileApi(): CustomerProfileApi {
  return { get: () => request("customer-profile"), save: input => request("customer-profile", "PATCH", input) };
}
export function createCustomerEngagementApi(): CustomerEngagementApi {
  const path = (id: string, resource: string) => `stores/${encodeURIComponent(id)}/${resource}`;
  return {
    preferences: id => request(path(id, "customer-communications")),
    savePreferences: (id, input) => request(path(id, "customer-communications"), "PATCH", input),
    coupons: id => request(path(id, "customer-coupons"))
  };
}
export function createCustomerMembershipApi(): CustomerMembershipApi {
  const path = (id: string, resource: string) => `stores/${encodeURIComponent(id)}/${resource}`;
  return {
    withdrawalStores: () => request("customer-withdrawal-stores"),
    withdrawals: id => request(path(id, "customer-withdrawals")),
    withdraw: (id, membershipId, input) => request(path(id, `customer-membership/${encodeURIComponent(membershipId)}/withdraw`), "POST", input),
    plans: id => request(path(id, "customer-plans")), current: (id, expectedActorId) => request(path(id, "customer-membership") + "?expectedActorId=" + encodeURIComponent(expectedActorId)),
    purchase: (id, planId, requestId, expectedActorId) => request(path(id, "customer-membership/purchase"), "POST", { planId, requestId, expectedActorId }),
    reconcile: (id, membershipId, expectedActorId) => request(path(id, `customer-membership/${encodeURIComponent(membershipId)}/reconcile`), "POST", { expectedActorId }),
    cancelRenewal: (id, membershipId, requestId, expectedActorId) => request(path(id, `customer-membership/${encodeURIComponent(membershipId)}/cancel`), "POST", { requestId, expectedActorId })
  };
}
