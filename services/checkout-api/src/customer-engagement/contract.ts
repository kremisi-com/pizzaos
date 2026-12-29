import type { CustomerBirthdayCampaign, CustomerCampaign, CustomerCampaignDelivery, CustomerCampaignInput, StoreMarketingPreferences, StoreMarketingCommand, CustomerCoupon, CustomerDirectoryEntry, CustomerFieldChange, CustomerOfMonthConfiguration, CustomerOfMonthMutation, CustomerOfMonthResult, IndividualActor } from "@pizzaos/domain";
import type { CustomerProfileService } from "../customer-profile";
import type { CustomerOfMonthGateway } from "./customer-of-month-model";
import type { CampaignPromotionTarget, EngagementRepository } from "./repository";
export type { CampaignPromotionTarget } from "./repository";

export interface CustomerDirectory {
  authorize(actor: IndividualActor, storeId: string): Promise<void>;
  customers(storeId: string): Promise<IndividualActor[]>;
  customer(customerId: string): Promise<IndividualActor | null>;
  store(storeId: string): Promise<{ timeZone: string }>;
}
export interface CustomerCouponGateway {
  /** Only orders still usable for profiling. Recheck before issuing an inactivity coupon or sending a pending offer. */
  lastCompleted?(storeId: string): Promise<{ customerId: string; orderId: string; completedAt: string }[]>;
  assignAutomatic?(input: { storeId: string; couponId: string; customerId: string; requestId: string; validityDays: number; expectedLastCompletedOrderId?: string; channel?: "email" | "push" }): Promise<CustomerCoupon | null>;
  list(actor: IndividualActor, storeId: string): Promise<CustomerCoupon[]>;
  assign(actor: IndividualActor, storeId: string, couponId: string, customerId: string, requestId: string, window?: { startsAt: string; endsAt: string }, birthday?: string): Promise<void>;
}
export interface CustomerCampaignSender {
  send(input: { storeId: string; customer: IndividualActor; channel: "email" | "push"; title: string; body: string; key: string; promotion?: { id: string; url: string } }): Promise<"sent" | "rejected" | "uncertain">;
  available(storeId: string, customerId: string, channel: "email" | "push"): Promise<boolean>;
  reconcile(key: string): Promise<"sent" | "rejected" | "uncertain">;
  attemptStatus?(key: string): Promise<"sent" | "rejected" | "uncertain" | "unattempted">;
}
export interface CustomerEngagementOptions {
  repository: EngagementRepository; profiles: CustomerProfileService; directory: CustomerDirectory;
  coupons: CustomerCouponGateway; sender: CustomerCampaignSender;
  monthlyAwards?: CustomerOfMonthGateway;
  admit(storeId: string, campaignId: string, at: string): Promise<void>;
  campaignPromotion?(storeId: string, promotionId: string, at: Date): Promise<CampaignPromotionTarget | null>;
  now?: () => Date;
}
export interface CustomerEngagementService {
  customerOfMonth(actor: IndividualActor | null, storeId: string): Promise<CustomerOfMonthConfiguration>;
  saveCustomerOfMonth(actor: IndividualActor | null, storeId: string, input: CustomerOfMonthMutation): Promise<CustomerOfMonthConfiguration>;
  customerOfMonthResults(actor: IndividualActor | null, storeId: string): Promise<CustomerOfMonthResult[]>;
  runCustomerOfMonth(storeId: string): Promise<void>;
  nextCustomerOfMonthRun(storeId: string, generation: number): Promise<string | null>;
  automation(actor: IndividualActor | null, storeId: string): Promise<import("@pizzaos/domain").CustomerMarketingAutomationConfiguration>;
  saveAutomation(actor: IndividualActor | null, storeId: string, input: import("@pizzaos/domain").CustomerMarketingAutomationMutation): Promise<import("@pizzaos/domain").CustomerMarketingAutomationConfiguration>;
  automationDeliveries(actor: IndividualActor | null, storeId: string): Promise<import("@pizzaos/domain").CustomerMarketingAutomationDelivery[]>;
  runInactivity(storeId: string): Promise<void>;
  nextInactivityRun(storeId: string): Promise<string>;
  wakeInactivity(storeId: string, wakeId: string): Promise<boolean>;
  reviewRequest(actor: IndividualActor | null, storeId: string): Promise<import("@pizzaos/domain").CustomerReviewRequestConfiguration>;
  saveReviewRequest(actor: IndividualActor | null, storeId: string, input: import("@pizzaos/domain").CustomerReviewRequestMutation): Promise<import("@pizzaos/domain").CustomerReviewRequestConfiguration>;
  runReviewRequest(storeId: string, requestId: string): Promise<string | null>;
  preferences(actor: IndividualActor | null, storeId: string): Promise<StoreMarketingPreferences>;
  savePreferences(actor: IndividualActor | null, storeId: string, input: StoreMarketingCommand): Promise<StoreMarketingPreferences>;
  coupons(actor: IndividualActor | null, storeId: string): Promise<CustomerCoupon[]>;
  customers(actor: IndividualActor | null, storeId: string): Promise<CustomerDirectoryEntry[]>;
  correctBirthDate(actor: IndividualActor | null, storeId: string, customerId: string, input: CustomerFieldChange<string | null> & { revision: number }): Promise<CustomerDirectoryEntry>;
  assignCoupon(actor: IndividualActor | null, storeId: string, couponId: string, customerId: string, requestId: string): Promise<void>;
  campaigns(actor: IndividualActor | null, storeId: string): Promise<CustomerCampaign[]>;
  saveCampaign(actor: IndividualActor | null, storeId: string, input: CustomerCampaignInput): Promise<CustomerCampaign>;
  preview(actor: IndividualActor | null, storeId: string, campaignId: string): Promise<CustomerCampaignDelivery[]>;
  send(actor: IndividualActor | null, storeId: string, campaignId: string, revision: number, requestId: string): Promise<CustomerCampaign>;
  reconcile(actor: IndividualActor | null, storeId: string, campaignId: string): Promise<void>;
  birthday(actor: IndividualActor | null, storeId: string): Promise<CustomerBirthdayCampaign>;
  saveBirthday(actor: IndividualActor | null, storeId: string, input: CustomerBirthdayCampaign): Promise<CustomerBirthdayCampaign>;
  dispatch(storeId: string, campaignId: string): Promise<void>;
  runBirthdays(storeId: string): Promise<void>;
  nextBirthdayRun(storeId: string): Promise<string>;
}
