import type { CustomerClassificationApi, CustomerMarketingApi, CustomerPlansAdminApi } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

/** Same-origin transport. The service resolves the operator and store permissions. */
async function request<T>(storeId: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/${path}`, {
    method, cache: "no-store", credentials: "same-origin",
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const error = data && typeof data === "object" ? data as Record<string, unknown> : {};
    throw new IndividualApiError(typeof error.code === "string" ? error.code : "service_unavailable",
      typeof error.message === "string" ? error.message : "Operazione non riuscita. Riprova.");
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export function createCustomerMarketingApi(): CustomerMarketingApi {
  const id = encodeURIComponent;
  return {
    automation: store => request(store, "marketing-automations"),
    saveAutomation: (store, input) => request(store, "marketing-automations", "PATCH", input),
    automationDeliveries: store => request(store, "marketing-automations/deliveries"),
    customerOfMonth: store => request(store, "marketing-automations/customer-of-month"),
    saveCustomerOfMonth: (store, input) => request(store, "marketing-automations/customer-of-month", "PATCH", input),
    customerOfMonthResults: store => request(store, "marketing-automations/customer-of-month/results"),
    reviewRequest: store => request(store, "review-request"),
    saveReviewRequest: (store, input) => request(store, "review-request", "PATCH", input),
    customers: store => request(store, "customers"),
    correctBirthDate: (store, customer, change) => request(store, `customers/${id(customer)}/birth-date`, "PATCH", change),
    assignCoupon: (store, couponId, customerId, requestId) => request(store, "customer-coupons/assign", "POST", { couponId, customerId, requestId }),
    campaigns: store => request(store, "campaigns"),
    saveCampaign: (store, input) => request(store, "campaigns", "PUT", input),
    preview: (store, campaign) => request(store, `campaigns/${id(campaign)}/preview`, "POST"),
    reconcile: (store, campaign) => request(store, `campaigns/${id(campaign)}/reconcile`, "POST"),
    send: (store, campaign, revision, requestId) => request(store, `campaigns/${id(campaign)}/send`, "POST", { revision, requestId }),
    birthday: store => request(store, "birthday-campaign"),
    saveBirthday: (store, input) => request(store, "birthday-campaign", "PUT", input)
  };
}

export function createCustomerClassificationApi(): CustomerClassificationApi {
  const path = "customer-classification";
  return {
    classification: store => request(store, path),
    saveClassification: (store, customer, input) => request(store, `${path}/customers/${encodeURIComponent(customer)}`, "PATCH", input),
    saveTag: (store, tag, input) => request(store, `${path}/tags/${encodeURIComponent(tag)}`, "PUT", input)
  };
}

export function createCustomerPlansAdminApi(): CustomerPlansAdminApi {
  const id = encodeURIComponent;
  return {
    plans: store => request(store, "customer-plans/admin"),
    savePlan: (store, input) => request(store, "customer-plans/admin", "PUT", input),
    publish: (store, plan, revision) => request(store, `customer-plans/${id(plan)}/publish`, "POST", { revision }),
    withdrawalNotices: store => request(store, "customer-withdrawals/admin"),
    memberships: store => request(store, "customer-memberships/admin"),
    refund: (store, membership, requestId) => request(store, `customer-memberships/${id(membership)}/refund`, "POST", { requestId })
  };
}
