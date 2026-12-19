import type { CustomerReviewRequestConfiguration, CustomerReviewRequestMutation } from "./review-request";

/** Expected/value writes preserve omitted fields. Null explicitly clears optional data. */
export interface CustomerFieldChange<T> { expected: T; value: T; }
export interface CustomerBilling {
  kind: "private" | "company"; name: string; taxCode: string; vatNumber: string;
  address: string; postalCode: string; city: string; province: string; recipientCode: string; pec: string;
}
export function validBirthday(value: unknown): value is string {
  const match = typeof value === "string" && /^(\d{2})\/(\d{2})$/.exec(value);
  return !!match && new Date(Date.UTC(2000, Number(match[2]) - 1, Number(match[1])))
    .toISOString().slice(5, 10) === match[2] + "-" + match[1];
}
export interface CustomerAccountProfile {
  name: string; email: string; phone: string; birthDate: string | null; billing: CustomerBilling | null;
  /** DD/MM only. Grants are independent of promotional channels. */
  birthdayForPizzaOS?: boolean; birthdayStores?: string[];
  accessMethods?: ("google" | "email")[];
  phoneVerificationStatus?: "legacy" | "verified" | "missing";
  phoneVerificationChannels?: import("./phone-verification").PhoneVerificationChannel[];
}
export interface CustomerProfileMutation {
  name?: CustomerFieldChange<string>; phone?: CustomerFieldChange<string>;
  birthDate?: CustomerFieldChange<string | null>; birthdayForPizzaOS?: CustomerFieldChange<boolean>;
  birthdayStores?: CustomerFieldChange<string[]>;
  billing?: CustomerFieldChange<CustomerBilling | null>;
  phoneVerificationId?: string;
}
export interface CustomerProfileApi {
  get(): Promise<CustomerAccountProfile>;
  save(input: CustomerProfileMutation): Promise<CustomerAccountProfile>;
}
export interface CustomerCommunicationPreferences { email: boolean; push: boolean; }
export interface CustomerCommunicationMutation {
  email?: CustomerFieldChange<boolean>; push?: CustomerFieldChange<boolean>;
}
export interface CustomerCoupon {
  id: string; code: string; kind: "percent" | "fixed"; value: number; startsAt: string | null; endsAt: string | null;
  minimumCents: number; productIds: string[]; personal: boolean; available: boolean;
}
export interface CustomerDirectoryEntry {
  id: string; name: string; email: string; phone: string; birthDate: string | null;
  communications: CustomerCommunicationPreferences;
}
export type CustomerCampaignChannel = "email" | "push";
interface CampaignPromotionFields {
  promotionId?: string | null;
  channels?: CustomerCampaignChannel[];
}
export interface CustomerCampaign extends CampaignPromotionFields {
  id: string; revision: number; title: string; body: string; customerIds: string[] | null;
  couponId: string | null; scheduledAt: string | null; status: "draft" | "scheduled" | "sending" | "completed" | "cancelled";
}
export interface CustomerCampaignInput extends CampaignPromotionFields {
  id?: string; revision?: number; requestId?: string; title: string; body: string; customerIds: string[] | null; couponId: string | null; scheduledAt: string | null;
}
export interface CustomerCampaignDelivery { customerId: string; channel: CustomerCampaignChannel | null; reason?: "promotion_unavailable"; status: "eligible" | "skipped" | "pending" | "sent" | "failed" | "uncertain"; }
export interface CustomerBirthdayCampaign {
  revision: number; enabled: boolean; title: string; body: string; couponId: string | null; daysBefore: number; daysAfter: number;
}
export interface CustomerEngagementApi {
  preferences(storeId: string): Promise<CustomerCommunicationPreferences>;
  savePreferences(storeId: string, input: CustomerCommunicationMutation): Promise<CustomerCommunicationPreferences>;
  coupons(storeId: string): Promise<CustomerCoupon[]>;
}
export interface CustomerMarketingApi {
  customerOfMonth?(storeId: string): Promise<import("./marketing-automations").CustomerOfMonthConfiguration>;
  saveCustomerOfMonth?(storeId: string, input: import("./marketing-automations").CustomerOfMonthMutation): Promise<import("./marketing-automations").CustomerOfMonthConfiguration>;
  customerOfMonthResults?(storeId: string): Promise<import("./marketing-automations").CustomerOfMonthResult[]>;
  automation(storeId: string): Promise<import("./marketing-automations").CustomerMarketingAutomationConfiguration>;
  saveAutomation(storeId: string, input: import("./marketing-automations").CustomerMarketingAutomationMutation): Promise<import("./marketing-automations").CustomerMarketingAutomationConfiguration>;
  automationDeliveries(storeId: string): Promise<import("./marketing-automations").CustomerMarketingAutomationDelivery[]>;
  reviewRequest(storeId: string): Promise<CustomerReviewRequestConfiguration>;
  saveReviewRequest(storeId: string, input: CustomerReviewRequestMutation): Promise<CustomerReviewRequestConfiguration>;
  customers(storeId: string): Promise<CustomerDirectoryEntry[]>;
  correctBirthDate(storeId: string, customerId: string, input: CustomerFieldChange<string | null>): Promise<CustomerDirectoryEntry>;
  assignCoupon(storeId: string, couponId: string, customerId: string, requestId: string): Promise<void>;
  campaigns(storeId: string): Promise<CustomerCampaign[]>;
  saveCampaign(storeId: string, input: CustomerCampaignInput): Promise<CustomerCampaign>;
  preview(storeId: string, campaignId: string): Promise<CustomerCampaignDelivery[]>;
  send(storeId: string, campaignId: string, revision: number, requestId: string): Promise<CustomerCampaign>;
  reconcile(storeId: string, campaignId: string): Promise<void>;
  birthday(storeId: string): Promise<CustomerBirthdayCampaign>;
  saveBirthday(storeId: string, input: CustomerBirthdayCampaign): Promise<CustomerBirthdayCampaign>;
}
