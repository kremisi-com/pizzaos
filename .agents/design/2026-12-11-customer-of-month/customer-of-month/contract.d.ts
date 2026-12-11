export interface CustomerOfMonthConfiguration {
  enabled: boolean;
  reward: { kind: "coupon" | "offer"; templateId: string } | null;
  title: string;
  body: string;
  validityDays: number;
  sendTime: string;
}
export type CustomerOfMonthMutation = {
  [K in keyof CustomerOfMonthConfiguration]?: { expected: CustomerOfMonthConfiguration[K]; value: CustomerOfMonthConfiguration[K] };
};
export interface CustomerOfMonthResult {
  month: string;
  customerId: string | null;
  points: number | null;
  status: "awarded" | "no_eligible_customer" | "invalid_reward";
  notification: "pending" | "sent" | "skipped" | "failed" | "uncertain" | null;
}
export interface CustomerOfMonthOffer {
  id: string;
  title: string;
  endsAt: string;
  available: boolean;
  activationId: string | null;
}
export interface CustomerOfMonthAdmin {
  customerOfMonth(storeId: string): Promise<CustomerOfMonthConfiguration>;
  saveCustomerOfMonth(storeId: string, input: CustomerOfMonthMutation): Promise<CustomerOfMonthConfiguration>;
  customerOfMonthResults(storeId: string): Promise<CustomerOfMonthResult[]>;
}
export declare function runCustomerOfMonth(storeId: string): Promise<void>;
