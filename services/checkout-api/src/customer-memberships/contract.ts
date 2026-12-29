import type { CustomerWithdrawals, WithdrawalConfirmation, WithdrawalContract, WithdrawalReceipt } from "@pizzaos/domain";
import type { CustomerMembership, CustomerMembershipPurchase, CustomerPlan, CustomerPlanInput, IndividualActor } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "../ordering-contract";
import type { JobOutcome } from "../jobs/contract";

export interface MembershipProviderState {
  initialPaymentAbandoned?: boolean;
  reference: string; status: CustomerMembership["status"]; startsAt: string | null; endsAt: string | null;
  cancelAtPeriodEnd: boolean; clientSecret?: string; stripeAccount?: string;
  refundFailed?: boolean;
}
export interface MembershipProvider {
  create(input: { membershipId: string; customerId: string; email: string; storeId: string; plan: CustomerPlan; requestId: string; stripeAccount?: string }): Promise<MembershipProviderState>;
  read(reference: string): Promise<MembershipProviderState>;
  cancel(reference: string, requestId: string): Promise<MembershipProviderState>;
  refund(reference: string, requestId: string): Promise<MembershipProviderState>;
}
export interface MembershipServiceOptions {
  /** Runtime with persistent accounts. The purchase writer checks the session identity and initial registration atomically. */
  requireRegisteredCustomer?: boolean;
  repository: OrderingRepository; provider: MembershipProvider; superadminEmails: string[]; now?: () => Date; id?: () => string;
}
export interface CustomerMembershipService {
  withdrawalStores(actor: IndividualActor | null, assignedStore?: string): Promise<string[]>;
  withdrawals(actor: IndividualActor | null, storeId: string): Promise<CustomerWithdrawals>;
  withdraw(actor: IndividualActor | null, storeId: string, membershipId: string, input: WithdrawalConfirmation): Promise<WithdrawalReceipt>;
  withdrawalNotices(actor: IndividualActor | null, storeId: string): Promise<(WithdrawalReceipt & { customerId: string })[]>;
  plans(actor: IndividualActor | null, storeId: string, admin?: boolean): Promise<CustomerPlan[]>;
  savePlan(actor: IndividualActor | null, storeId: string, input: CustomerPlanInput): Promise<CustomerPlan>;
  publish(actor: IndividualActor | null, storeId: string, planId: string, revision: number): Promise<CustomerPlan>;
  current(actor: IndividualActor | null, storeId: string): Promise<CustomerMembership | null>;
  purchase(actor: IndividualActor | null, storeId: string, planId: string, requestId: string): Promise<CustomerMembershipPurchase>;
  reconcile(actor: IndividualActor | null, storeId: string, membershipId: string): Promise<CustomerMembershipPurchase>;
  cancelRenewal(actor: IndividualActor | null, storeId: string, membershipId: string, requestId: string): Promise<CustomerMembership>;
  memberships(actor: IndividualActor | null, storeId: string): Promise<(CustomerMembership & { customerId: string })[]>;
  refund(actor: IndividualActor | null, storeId: string, membershipId: string, requestId: string): Promise<CustomerMembership>;
  reconcileJob(customerId: string, storeId: string, provider?: { account?: string; membershipId?: string }): Promise<JobOutcome>;
}
export interface StoredCustomerPlan extends CustomerPlan { storeId: string; creationRequestId?: string; creationInputHash?: string; createdBy?: string; publishedPlan?: CustomerPlan; }
export interface StoredCustomerMembership {
  /** A later payment reconciliation may be pending even for a purchased subscription. */
  contractEstablished?: boolean;
  previousContracts?: WithdrawalContract[];
  withdrawal?: WithdrawalReceipt;
  id: string; storeId: string; customerId: string; email: string; plan: CustomerPlan; status: CustomerMembership["status"];
  startsAt: string | null; endsAt: string | null; cancelAtPeriodEnd: boolean; reference: string | null;
  purchaseRequestId: string; cancelRequestId?: string; refundRequestId?: string;
  refundReference?: string;
  refundFailed?: boolean;
  stripeAccount?: string;
  uses: Record<string, { period: string; status: "reserved" | "spent" | "released" }>;
}
export interface MembershipOrderingState extends OrderingState {
  customerPlans?: Record<string, StoredCustomerPlan>;
  customerMemberships?: Record<string, StoredCustomerMembership>;
}
