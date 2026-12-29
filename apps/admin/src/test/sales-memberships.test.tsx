import type { CustomerMembership, CustomerPlansAdminApi } from "@pizzaos/domain";
import { cleanupDom, domScreen, renderDom } from "@pizzaos/testing";
import { afterEach, expect, it, vi } from "vitest";
import { CustomerMembershipsPanel } from "../features/customer-marketing/memberships-panel";

afterEach(cleanupDom);

it("distingue card e abbonamenti con le condizioni acquistate e gli esiti del periodo", () => {
  const api: CustomerPlansAdminApi = { withdrawalNotices: vi.fn().mockResolvedValue([]), plans: vi.fn(), memberships: vi.fn(), refund: vi.fn(), publish: vi.fn(), savePlan: vi.fn() };
  const membership: CustomerMembership & { customerId: string } = {
    id: "card-1", customerId: "a", status: "active", startsAt: "2026-10-01T10:00:00Z", endsAt: "2026-11-01T10:00:00Z",
    cancelAtPeriodEnd: true, usedOrders: 2, heldOrders: 1,
    plan: { id: "p", revision: 1, name: "Card", priceCents: 1590, months: 1, recurring: false, kind: "fixed", value: 100,
      productIds: [], orderLimit: 5, published: true }
  };
  const view = (value: typeof membership) => <CustomerMembershipsPanel api={api} refreshVersion={0} customers={[]} storeId="roma"
    onUpdated={vi.fn()} memberships={[value]} />;
  const { rerender } = renderDom(view(membership));
  expect(domScreen.getByText(/Card prepagata.*15,90.*1 mese/)).toBeTruthy();
  expect(domScreen.getByText(/Riferimento card-1/)).toBeTruthy();
  expect(domScreen.queryByText("Rinnovo disdetto")).toBeNull();
  rerender(view({ ...membership, id: "subscription-1", plan: { ...membership.plan, recurring: true, months: 2, priceCents: 3000 }, refundPending: true }));
  expect(domScreen.queryByText(/card-1/)).toBeNull();
  expect(domScreen.getByText(/Abbonamento.*30,00.*2 mesi/)).toBeTruthy();
  expect(domScreen.getByText("Rinnovo disdetto")).toBeTruthy();
  expect(domScreen.getByText("Rimborso da verificare")).toBeTruthy();
  expect(domScreen.queryByText("Rimborsato")).toBeNull();
  expect(api.plans).not.toHaveBeenCalled();
  expect(api.refund).not.toHaveBeenCalled();
});
