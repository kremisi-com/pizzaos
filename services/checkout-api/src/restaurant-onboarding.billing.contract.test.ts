// @vitest-environment node
import { describe, expect, it } from "vitest";
import { billingAllowedUntil, billingStatus } from "./restaurant-onboarding/billing-state";

const firstFailure = new Date("2026-12-10T09:00:00.000Z");
const graceDeadline = new Date("2026-12-17T09:00:00.000Z");
const paidPeriodEnd = new Date("2027-01-10T09:00:00.000Z");
const retrying = {
  paidInitial: true, subscriptionStatus: "past_due", renews: true, periodEndsAt: paidPeriodEnd, firstFailureAt: firstFailure
};

describe("contratto accesso operativo durante il ciclo del canone", () => {
  it("mantiene la sede in attesa finché il primo pagamento non è confermato", () => {
    const pending = { ...retrying, paidInitial: false, subscriptionStatus: "incomplete" };
    expect(billingStatus(pending, firstFailure)).toBe("pending");
    expect(billingAllowedUntil(pending)).toBeNull();
  });

  it("limita la tolleranza a sette giorni dal primo fallimento", () => {
    expect(billingAllowedUntil(retrying)).toEqual(graceDeadline);
    expect(billingStatus(retrying, new Date("2026-12-17T08:59:59.999Z"))).toBe("grace");
    expect(billingStatus(retrying, new Date("2026-12-17T09:00:00.001Z"))).toBe("suspended");
  });

  it("riconosce il pagamento recuperato e usa la fine del periodo pagato", () => {
    const recovered = { ...retrying, subscriptionStatus: "active", firstFailureAt: null };
    expect(billingStatus(recovered, new Date("2026-12-18T09:00:00.000Z"))).toBe("active");
    expect(billingAllowedUntil(recovered)).toEqual(paidPeriodEnd);
  });

  it("conserva il periodo pagato quando il titolare o il super admin disattiva il rinnovo", () => {
    const ending = { ...retrying, subscriptionStatus: "active", renews: false, firstFailureAt: null };
    expect(billingStatus(ending, new Date("2027-01-10T08:59:59.999Z"))).toBe("ending");
    expect(billingAllowedUntil(ending)).toEqual(paidPeriodEnd);
    expect(billingStatus(ending, new Date("2027-01-10T09:00:00.001Z"))).toBe("ended");
  });
});
