import { checkoutSession } from "./checkout-session";
import type { GroupOrderingApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

/** Same-origin transport; personal capabilities remain exclusively in HttpOnly cookies. */
export function createGroupOrderingApi(): GroupOrderingApi {
  const measure=checkoutSession();
  const base = "/api/pilot/v1/pilot/groups";
  async function request<T>(path: string, method = "GET", body?: unknown, headers?:Record<string,string>): Promise<T> {
    const response = await fetch(`${base}${path}`, {
      method, credentials: "same-origin", cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      const value: unknown = await response.json().catch(() => null);
      const error = value && typeof value === "object" ? value as Record<string, unknown> : {};
      throw new IndividualApiError(typeof error.code === "string" ? error.code : "service_unavailable",
        typeof error.message === "string" ? error.message : "Il servizio non è disponibile. Riprova tra poco.",undefined,error.planningAdvice);
    }
    return response.json() as Promise<T>;
  }
  const id = encodeURIComponent;
  return {
    context: storeId => request(`/context?storeId=${id(storeId)}`),
    transfer: (groupId, input) => request(`/${id(groupId)}/transfer`, "POST", input),
    leave: (groupId, input) => request(`/${id(groupId)}/leave`, "POST", input),
    cancel: (groupId, input) => request(`/${id(groupId)}/cancel`, "POST", input),
    create: input => request("", "POST", input),
    read: (groupId, inviteToken) => request(`/${id(groupId)}${inviteToken ? `?inviteToken=${id(inviteToken)}` : ""}`),
    join: (groupId, input) => request(`/${id(groupId)}/join`, "POST", input),
    rename: (groupId, input) => request(`/${id(groupId)}/name`, "POST", input),
    replaceLines: (groupId, input) => request(`/${id(groupId)}/lines`, "PUT", input),
    prices: (groupId, input) => request(`/${id(groupId)}/prices`, "POST", input),
    removeParticipant: (groupId, input) => request(`/${id(groupId)}/remove-participant`, "POST", input),
    close: (groupId, input) => request(`/${id(groupId)}/close`, "POST", input),
    quote: (groupId, input) => measure(groupId,false,h=>request(`/${id(groupId)}/quote`, "POST", input,h)),
    checkout: (groupId, input) => measure(groupId,true,h=>request(`/${id(groupId)}/checkout`, "POST", input,h)),
    recover: groupId => request(`/${id(groupId)}/recover`, "POST", {}),
    payShare: (groupId, input) => request(`/${id(groupId)}/pay-share`, "POST", input),
    reconcileShare: (groupId, paymentId) => request(`/${id(groupId)}/payments/${id(paymentId)}/reconcile`, "POST", {}),
    refundShare: (groupId, input) => request(`/${id(groupId)}/refund-share`, "POST", input)
  };
}
