export type StoreStripeReadiness = "unlinked" | "action_required" | "pending" | "ready" | "restricted";

export interface StoreStripeStatus {
  revision: number;
  enabled: boolean;
  readiness: StoreStripeReadiness;
  canAdoptExisting?: boolean;
}

export interface StoreStripeAdoption {
  status: StoreStripeStatus;
  accountId: string;
}

export interface StoreStripeAdminApi {
  read(storeId: string): Promise<StoreStripeStatus>;
  reconcile(storeId: string): Promise<StoreStripeStatus>;
  setEnabled(storeId: string, input: { enabled: boolean; expectedRevision: number }): Promise<StoreStripeStatus>;
  startOnboarding(storeId: string, input: { requestId: string }): Promise<{ redirectUrl: string }>;
  adoptExisting(storeId: string, input: { expectedRevision: number; confirm: boolean }): Promise<StoreStripeAdoption>;
}
