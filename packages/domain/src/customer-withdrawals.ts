/** One immutable declaration per authenticated customer, store and purchased membership.
 * Only explicit confirmation writes. Equal replays return the original receipt.
 * On uncertain response read withdrawals before retrying. No change to plan or payments.
 */
export interface WithdrawalConfirmation {
  expectedActorId: string;
  name: string;
  channel: "profile";
  confirm: true;
}

export interface WithdrawalReceipt {
  membershipId: string;
  storeId: string;
  name: string;
  transmittedAt: string;
  /** Exact personal acknowledgement, including declaration and transmission time. */
  text: string;
}

export interface WithdrawalContract {
  previous: boolean;
  periodStart: string | null;
  membershipId: string;
  planName: string;
  recurring: boolean;
  receipt: WithdrawalReceipt | null;
}

export interface CustomerWithdrawals {
  actorId: string;
  name: string;
  storeId: string;
  storeName: string;
  contracts: WithdrawalContract[];
}

export interface CustomerWithdrawalApi {
  withdrawals(storeId: string): Promise<CustomerWithdrawals>;
  withdraw(storeId: string, membershipId: string, input: WithdrawalConfirmation): Promise<WithdrawalReceipt>;
}

export interface StoreWithdrawalApi {
  withdrawalNotices(storeId: string): Promise<(WithdrawalReceipt & { customerId: string })[]>;
}
