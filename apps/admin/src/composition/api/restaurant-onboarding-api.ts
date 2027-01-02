import type {
  AgreementAcceptance, AgreementApproval, AgreementPage, AgreementNotice,
  DemoTransferRequest, DemoTransferResult, StoreCopyRequest, StoreCopyResult, RestaurantTrial, RestaurantCommercialChange, RestaurantBillingCard, RestaurantBillingDetails, RestaurantBillingDetailsPatch, RestaurantBillingProfile,
  RestaurantBillingVat, RestaurantBillingVatChange, RestaurantCardSetup, RestaurantCardSetupConfirmation,
  PlatformAiUsage, RestaurantInvoicePayment, RestaurantInvoicePaymentChoice, RestaurantPlatformOverview, RestaurantRegistrationInput,
  RestaurantRegistrationView, RestaurantSiteVisibility, RestaurantSiteVisibilityChange, RestaurantStoreOverview
} from "@pizzaos/domain";

const basePath = "/api/pilot/v1/pilot/restaurant-onboarding";

export class RestaurantOnboardingApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "RestaurantOnboardingApiError";
  }
}

async function request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal, base = basePath): Promise<T> {
  try {
    const response = await fetch(`${base}${path}`, {
      method, signal, cache: "no-store", credentials: "same-origin",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) {
      const payload: { message?: unknown } | null = await response.json().catch(() => null);
      throw new RestaurantOnboardingApiError(
        response.status < 500 && typeof payload?.message === "string" ? payload.message : "Servizio temporaneamente non disponibile. Riprova.",
        response.status
      );
    }
    return await response.json() as T;
  } catch (failure) {
    if (failure instanceof RestaurantOnboardingApiError || signal?.aborted) throw failure;
    throw new RestaurantOnboardingApiError("Connessione non disponibile. Riprova.", 0);
  }
}

function storePath(storeId: string) { return `/stores/${encodeURIComponent(storeId)}`; }
function invoicePath(storeId: string, invoiceId: string) {
  return `${storePath(storeId)}/billing/invoices/${encodeURIComponent(invoiceId)}`;
}

export const recipientProposal: import("@pizzaos/domain").RecipientApi = (command,signal)=>
  request("/proposal","POST",command,signal);

export const restaurantOnboardingApi = {
  proposals: (command: import("@pizzaos/domain").ProposalCommand,signal?:AbortSignal) =>
    request<import("@pizzaos/domain").ProposalDesk>("/platform/proposals","POST",command,signal),
  transferDemo: (id: string, input: DemoTransferRequest) =>
    request<DemoTransferResult>(`/platform/demos/${encodeURIComponent(id)}/transfer`, "POST", input),
  duplicateStore: (storeId: string, input: StoreCopyRequest) =>
    request<StoreCopyResult>(`${storePath(storeId)}/duplicate`, "POST", input, undefined, "/api/pilot/v1/pilot"),
  privacy: (signal: AbortSignal, close?: { id: string; expected: "review" }) =>
    request<import("@pizzaos/domain").PrivacyCase[]>("/platform/privacy", close ? "POST" : "GET", close, signal),
  execution: (signal: AbortSignal, change?: import("@pizzaos/domain").ExecutionChange) =>
    request<import("@pizzaos/domain").ExecutionState>("/platform/agents/execution", change ? "POST" : "GET", change, signal),
  power: (signal: AbortSignal, change?: import("@pizzaos/domain").PowerChange) =>
    request<import("@pizzaos/domain").PowerState>("/platform/agents/power", change ? "POST" : "GET", change, signal),
  sentry: (signal: AbortSignal, change?: import("@pizzaos/domain").SentryChange) =>
    request<import("@pizzaos/domain").SentryState>("/platform/agents/sentry", change ? "POST" : "GET", change, signal),
  agentRun: (signal: AbortSignal, expectedId?: string | null) =>
    request<{ run: import("@pizzaos/domain").AgentRun | null }>("/platform/agents/run",
      expectedId === undefined ? "GET" : "POST", expectedId === undefined ? undefined : { expectedId }, signal),
  agentReports: (signal?: AbortSignal) => request<import("@pizzaos/domain").AgentReport[]>("/platform/agents", "GET", undefined, signal),
  aiUsage: (signal?: AbortSignal) => request<PlatformAiUsage>("/platform/ai-usage", "GET", undefined, signal),
  cashOrders: (storeId: string, input: { enabled: boolean; expectedRevision: string }) =>
    request<NonNullable<RestaurantStoreOverview["cashOrders"]>>(`${storePath(storeId)}/cash-orders`, "PATCH", input),
  siteVisibility: (storeId: string, input: RestaurantSiteVisibilityChange) =>
    request<RestaurantSiteVisibility>(`${storePath(storeId)}/site-visibility`, "PATCH", input),
  registration: (signal?: AbortSignal, trialId?: string) => request<RestaurantRegistrationView>(
    trialId ? "/registration?trialId=" + encodeURIComponent(trialId) : "/registration", "GET", undefined, signal),
  claimProposal: (id:string)=>request<RestaurantRegistrationView>("/registration/proposal","POST",{id}),
  register: (input: RestaurantRegistrationInput) => request<RestaurantRegistrationView>("/registration", "PUT", input),
  trial: (input: RestaurantTrial) => request<RestaurantRegistrationView>("/registration/trial", "POST", input),
  commercial: (storeId: string, input: RestaurantCommercialChange) =>
    request<{ revision: string }>(`${storePath(storeId)}/commercial`, "POST", input),
  trialCheckout: (storeId: string, revision: string) =>
    request<{ url: string }>(`${storePath(storeId)}/commercial/checkout`, "POST", { revision }),
  checkout: () => request<{ url: string }>("/registration/checkout", "POST", {}),
  inviteStripe: (storeId: string, expectedRevision: string) =>
    request<{ status: "sent" | "uncertain" | "failed" }>(`${storePath(storeId)}/connect/invite`, "POST", { expectedRevision }),
  existingGrowCheckout: (storeId: string) => request<{ url: string }>(`${storePath(storeId)}/grow/checkout`, "POST", {}),
  platform: (from: string, to: string, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    return request<RestaurantPlatformOverview>(`/platform${query.size ? `?${query}` : ""}`, "GET", undefined, signal);
  },
  store: (storeId: string, signal?: AbortSignal) => request<RestaurantStoreOverview>(storePath(storeId), "GET", undefined, signal),
  connect: (storeId: string, mode: "new" | "existing") => request<{ url: string }>(`${storePath(storeId)}/connect`, "POST", { mode }),
  billingProfile: (storeId: string, signal?: AbortSignal) =>
    request<RestaurantBillingProfile>(`${storePath(storeId)}/billing`, "GET", undefined, signal),
  saveBillingDetails: (storeId: string, patch: RestaurantBillingDetailsPatch) =>
    request<RestaurantBillingDetails>(`${storePath(storeId)}/billing/details`, "PATCH", patch),
  saveBillingVat: (storeId: string, change: RestaurantBillingVatChange) =>
    request<RestaurantBillingVat[]>(`${storePath(storeId)}/billing/vat`, "PATCH", change),
  startCardSetup: (storeId: string, requestId: string) =>
    request<RestaurantCardSetup>(`${storePath(storeId)}/billing/card/setup`, "POST", { requestId }),
  confirmCardSetup: (storeId: string, confirmation: RestaurantCardSetupConfirmation) =>
    request<RestaurantBillingCard>(`${storePath(storeId)}/billing/card/confirm`, "POST", confirmation),
  invoicePdf: (storeId: string, invoiceId: string) => `${basePath}${invoicePath(storeId, invoiceId)}/pdf`,
  prepareInvoicePayment: (storeId: string, invoiceId: string, choice: RestaurantInvoicePaymentChoice) =>
    request<RestaurantInvoicePayment>(`${invoicePath(storeId, invoiceId)}/payment`, "POST", choice),
  reconcileInvoicePayment: (storeId: string, invoiceId: string) =>
    request<RestaurantInvoicePayment>(`${invoicePath(storeId, invoiceId)}/reconcile`, "POST", {}),
  renewal: (storeId: string, expected: boolean, enabled: boolean, expectedPeriodEndsAt?: string) =>
    request<RestaurantStoreOverview>(`${storePath(storeId)}/renewal`, "POST", { expected, enabled, expectedPeriodEndsAt }),
  agreements: (storeId: string, signal: AbortSignal, input?: AgreementAcceptance) =>
    request<AgreementPage>(`${storePath(storeId)}/agreements`, input ? "POST" : "GET", input, signal),
  agreementNotice: (signal: AbortSignal, input?: AgreementNotice) =>
    request<AgreementNotice>("/platform/agreements", input ? "POST" : "GET", input, signal),
  publish: (storeId: string, subdomain: string, approval: AgreementApproval) =>
    request<RestaurantStoreOverview>(`${storePath(storeId)}/publish`, "POST", { subdomain, ...approval })
};

export type RestaurantOnboardingApi = typeof restaurantOnboardingApi;
