import type { CustomerWithdrawalApi, StoreWithdrawalApi } from "./customer-withdrawals";

export interface CustomerPlan {
  id: string; revision: number; name: string; priceCents: number; months: number; recurring: boolean;
  kind: "percent" | "fixed"; value: number; productIds: string[]; orderLimit: number | null; published: boolean;
}
export type CustomerPlanInput = Omit<CustomerPlan, "id" | "revision" | "published"> & { id?: string; revision?: number; requestId?: string };
export interface CustomerMembership {
  id: string; plan: CustomerPlan; status: "pending" | "active" | "past_due" | "expired" | "refunded";
  startsAt: string | null; endsAt: string | null; cancelAtPeriodEnd: boolean; usedOrders: number; heldOrders: number;
  refundPending?: boolean;
  refundFailed?: boolean;
}
export interface CustomerMembershipPurchase { membership: CustomerMembership; clientSecret?: string; stripeAccount?: string; }
export interface CustomerMembershipApi extends CustomerWithdrawalApi {
  withdrawalStores(): Promise<string[]>;
  plans(storeId: string): Promise<CustomerPlan[]>;
  current(storeId: string, expectedActorId: string): Promise<CustomerMembership | null>;
  purchase(storeId: string, planId: string, requestId: string, expectedActorId: string): Promise<CustomerMembershipPurchase>;
  reconcile(storeId: string, membershipId: string, expectedActorId: string): Promise<CustomerMembershipPurchase>;
  cancelRenewal(storeId: string, membershipId: string, requestId: string, expectedActorId: string): Promise<CustomerMembership>;
}
export interface CustomerPlansAdminApi extends StoreWithdrawalApi {
  plans(storeId: string): Promise<CustomerPlan[]>;
  savePlan(storeId: string, input: CustomerPlanInput): Promise<CustomerPlan>;
  publish(storeId: string, planId: string, revision: number): Promise<CustomerPlan>;
  memberships(storeId: string): Promise<(CustomerMembership & { customerId: string })[]>;
  refund(storeId: string, membershipId: string, requestId: string): Promise<CustomerMembership>;
}
