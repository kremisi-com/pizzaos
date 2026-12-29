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
  name: string; email: string; phone: string; billing: CustomerBilling | null;
  accessMethods?: ("google" | "email")[];
  phoneVerificationStatus?: "legacy" | "verified" | "missing";
  phoneVerificationChannels?: import("./phone-verification").PhoneVerificationChannel[];
}
export interface CustomerProfileMutation {
  name?: CustomerFieldChange<string>; phone?: CustomerFieldChange<string>;
  billing?: CustomerFieldChange<CustomerBilling | null>;
  phoneVerificationId?: string;
}
export interface CustomerProfileApi {
  get(): Promise<CustomerAccountProfile>;
  save(input: CustomerProfileMutation): Promise<CustomerAccountProfile>;
}
export interface CustomerCommunicationPreferences { email: boolean; push: boolean; }
export const marketingNoticeVersion = 1;
export interface StoreMarketingChoices extends CustomerCommunicationPreferences {
  profiling: boolean;
  birthday: { consent: true; dayMonth: string } | null;
  answered: boolean;
}
export interface StoreMarketingPreferences extends StoreMarketingChoices {
  customerId: string; storeId: string; revision: number; eligible: boolean;
  version: typeof marketingNoticeVersion; pizzaosMarketing: false;
}
/** Only intentional changes. Null revokes birthday consent and removes the date. */
export type CustomerCommunicationMutation = {
  [K in keyof StoreMarketingChoices]?: CustomerFieldChange<StoreMarketingChoices[K]>;
};
export interface StoreMarketingCommand extends CustomerCommunicationMutation {
  customerId: string; storeId: string; revision: number; version: typeof marketingNoticeVersion;
}
export interface CustomerCoupon {
  id: string; code: string; kind: "percent" | "fixed"; value: number; startsAt: string | null; endsAt: string | null;
  minimumCents: number; productIds: string[]; personal: boolean; available: boolean;
}
export interface CustomerDirectoryEntry {
  id: string; name: string; email: string; phone: string; birthDate: string | null;
  birthdayRevision: number; communications: CustomerCommunicationPreferences;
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
  preferences(storeId: string): Promise<StoreMarketingPreferences>;
  savePreferences(storeId: string, input: StoreMarketingCommand): Promise<StoreMarketingPreferences>;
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
  correctBirthDate(storeId: string, customerId: string, input: CustomerFieldChange<string | null> & { revision: number }): Promise<CustomerDirectoryEntry>;
  assignCoupon(storeId: string, couponId: string, customerId: string, requestId: string): Promise<void>;
  campaigns(storeId: string): Promise<CustomerCampaign[]>;
  saveCampaign(storeId: string, input: CustomerCampaignInput): Promise<CustomerCampaign>;
  preview(storeId: string, campaignId: string): Promise<CustomerCampaignDelivery[]>;
  send(storeId: string, campaignId: string, revision: number, requestId: string): Promise<CustomerCampaign>;
  reconcile(storeId: string, campaignId: string): Promise<void>;
  birthday(storeId: string): Promise<CustomerBirthdayCampaign>;
  saveBirthday(storeId: string, input: CustomerBirthdayCampaign): Promise<CustomerBirthdayCampaign>;
}
