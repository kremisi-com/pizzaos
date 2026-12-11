/** Store-owned automation settings. Times are HH:mm in the store's IANA timezone. */
export interface CustomerMarketingAutomationConfiguration {
  inactivityEnabled: boolean;
  inactivityDays: 30 | 60 | 90;
  inactivityCouponId: string | null;
  inactivityTitle: string;
  inactivityBody: string;
  inactivityValidityDays: number;
  inactivitySendTime: string;
  reviewCouponEnabled: boolean;
  reviewCouponId: string | null;
  reviewValidityDays: number;
  reviewSendTime: string;
  birthdaySendTime: string;
}

/** Omission preserves fields. Expected values are never silently replaced after conflict. */
export type CustomerMarketingAutomationMutation = {
  [K in keyof CustomerMarketingAutomationConfiguration]?: {
    expected: CustomerMarketingAutomationConfiguration[K];
    value: CustomerMarketingAutomationConfiguration[K];
  };
};

export interface CustomerMarketingAutomationDelivery {
  id: string;
  customerId: string;
  type: "inactivity" | "review" | "birthday";
  scheduledAt: string;
  status: "pending" | "sent" | "skipped" | "failed" | "uncertain";
  reason: string | null;
}

export interface CustomerOfMonthConfiguration {
  enabled: boolean;
  reward: { kind: "coupon" | "offer"; templateId: string } | null;
  title: string;
  body: string;
  validityDays: number;
  sendTime: string;
}

export type CustomerOfMonthMutation = {
  [K in keyof CustomerOfMonthConfiguration]?: {
    expected: CustomerOfMonthConfiguration[K];
    value: CustomerOfMonthConfiguration[K];
  };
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
