import type {
  RestaurantPlatformOverview, RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview
} from "@pizzaos/domain";

export class RestaurantOnboardingApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "RestaurantOnboardingApiError";
  }
}

async function request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  try {
    const response = await fetch(`/api/pilot/v1/pilot/restaurant-onboarding${path}`, {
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

export const restaurantOnboardingApi = {
  registration: (signal?: AbortSignal) => request<RestaurantRegistrationView>("/registration", "GET", undefined, signal),
  register: (input: RestaurantRegistrationInput) => request<RestaurantRegistrationView>("/registration", "PUT", input),
  checkout: () => request<{ url: string }>("/registration/checkout", "POST", {}),
  existingGrowCheckout: (storeId: string) => request<{ url: string }>(`${storePath(storeId)}/grow/checkout`, "POST", {}),
  platform: (from: string, to: string, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    return request<RestaurantPlatformOverview>(`/platform${query.size ? `?${query}` : ""}`, "GET", undefined, signal);
  },
  store: (storeId: string, signal?: AbortSignal) => request<RestaurantStoreOverview>(storePath(storeId), "GET", undefined, signal),
  connect: (storeId: string, mode: "new" | "existing") => request<{ url: string }>(`${storePath(storeId)}/connect`, "POST", { mode }),
  portal: (storeId: string) => request<{ url: string }>(`${storePath(storeId)}/portal`, "POST", {}),
  renewal: (storeId: string, expected: boolean, enabled: boolean) =>
    request<RestaurantStoreOverview>(`${storePath(storeId)}/renewal`, "POST", { expected, enabled }),
  publish: (storeId: string, subdomain: string) =>
    request<RestaurantStoreOverview>(`${storePath(storeId)}/publish`, "POST", { subdomain })
};

export type RestaurantOnboardingApi = typeof restaurantOnboardingApi;
