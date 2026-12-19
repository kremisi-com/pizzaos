// @vitest-environment node
import { expect, it } from "vitest";
import { addMonths, commercialStatus, commercialUpdate, newTerms } from "./restaurant-onboarding/commercial";
import type { RegistrationRow } from "./restaurant-onboarding/repository";

const now = new Date("2026-12-31T12:00:00Z");
const offer = { revision: 1, months: 2, plans: [
  { id: "essential" as const, name: "Essential dal CMS", cents: 4900 },
  { id: "grow" as const, name: "Grow", cents: 9900 }
] };
const details = { firstName: "Ada", lastName: "Rossi", address: "Via Piave", restaurantName: "Pizzeria", phone: "02555333" };
const input = { revision: 1, plan: "essential" as const, details, requestId: "test" };

it("non estende il mese per il giorno eccedente e blocca un'offerta non più attuale", () => {
  expect(newTerms(offer, input, now).names.essential).toBe("Essential dal CMS");
  expect(newTerms(offer, input, now).trialEndsAt).toBe("2027-02-28T12:00:00.000Z");
  expect(addMonths(new Date("2023-12-31"), 2).toISOString()).toBe("2024-02-29T00:00:00.000Z");
  expect(() => newTerms(offer, { ...input, revision: 0 }, now)).toThrow();
});

it("sospende al termine esatto della tolleranza e richiede il conguaglio prima dell'upgrade", () => {
  const end = addMonths(now, 1);
  const until = new Date(+end + 7 * 86400000);
  const terms = newTerms(offer, input, now);
  const row: RegistrationRow = {
    id: "r", owner_id: "o", store_id: "s", owner_email: "a@example.test", details, provisioned: true,
    adopting_existing_store: false, customer_id: null, checkout_id: null, subscription_id: null,
    subscription_status: "active", renews: true, period_ends_at: end, first_failure_at: null,
    billing_allowed_until: until, delinquent_invoice_id: null, paid_initial: true, connect_account_id: null,
    connect_ready: false, connect_status: "not_connected", oauth_state: null, oauth_expires_at: null, published_at: null,
    commercial: { ...terms, method: "wire" }
  };
  const latePayment = addMonths(end, 2);
  const extended = { ...row, billing_allowed_until: new Date(+latePayment + 86400000) };
  const renewal = commercialUpdate(extended, { action: "wire", revision: terms.revision, cents: 4900 }, latePayment);
  expect(renewal.end).toEqual(addMonths(latePayment, 1));
  expect(renewal.terms.startedAt).toBe(latePayment.toISOString());
  expect(commercialStatus(row, end)).toBe("grace");
  expect(commercialStatus(row, until)).toBe("suspended");
  const half = new Date((+now + +end) / 2);
  const upgrade = commercialUpdate(row, { action: "plan", plan: "grow", revision: terms.revision }, half);
  expect(upgrade.terms).toMatchObject({ plan: "essential", nextPlan: "grow", adjustmentCents: 2500 });
  const next = { ...row, commercial: upgrade.terms };
  const change = { action: "wire" as const, revision: upgrade.terms.revision, cents: 2500 };
  expect(() => commercialUpdate(next, { ...change, cents: 2499 }, half)).toThrow();
  expect(commercialUpdate(next, change, half)).toMatchObject({ terms: { plan: "grow" }, end });
});
