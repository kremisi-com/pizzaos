import type { RestaurantBillingStatus } from "@pizzaos/domain";

export interface BillingState {
  paidInitial: boolean;
  subscriptionStatus: string | null;
  renews: boolean | null;
  periodEndsAt: Date | null;
  firstFailureAt: Date | null;
}

export function billingAllowedUntil(state: BillingState): Date | null {
  if (!state.paidInitial) return null;
  if (state.firstFailureAt) return new Date(state.firstFailureAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  return state.subscriptionStatus === "active" ? state.periodEndsAt : null;
}

export function billingStatus(state: BillingState, now: Date): RestaurantBillingStatus {
  if (!state.paidInitial) return "pending";
  const until = billingAllowedUntil(state);
  if (state.firstFailureAt) return until && until > now ? "grace" : "suspended";
  if (state.subscriptionStatus === "canceled" || (state.renews === false && (!until || until <= now))) return "ended";
  if (!until || until <= now) return "suspended";
  return state.renews === false ? "ending" : "active";
}
