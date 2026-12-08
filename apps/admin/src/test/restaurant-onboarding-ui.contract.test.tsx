import type { RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview } from "@pizzaos/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RestaurantRegistrationScreen } from "../features/restaurant-onboarding/registration";
import { RestaurantPlatformScreen } from "../features/restaurant-onboarding/platform";
import { StoreBillingNotice, StoreStripePanel, StoreSubscriptionPanel } from "../features/restaurant-onboarding/store-panels";

afterEach(() => cleanup());

const details: RestaurantRegistrationInput = {
  firstName: "Giulia", lastName: "Rossi", phone: "+39 02123456", restaurantName: "Pizzeria Alfa", address: "Via Roma 1, Milano"
};
const plan: RestaurantRegistrationView["plan"] = { name: "Grow", amountCents: 9900, currency: "eur", interval: "month" };
const registration = { details, email: "giulia@example.test", stage: "plan", storeId: null } as const;
const store: RestaurantStoreOverview = {
  storeId: "sede-a", registrationId: "registra-a", name: "Pizzeria Alfa", email: "giulia@example.test",
  billingStatus: "active", connectStatus: "ready", renews: true, periodEndsAt: "2027-01-08T00:00:00.000Z",
  graceEndsAt: null, publishedAt: null, subdomain: null, canPublish: true, canManage: true, invoices: [{
    id: "in_test", number: "01", status: "paid", totalCents: 9900, paidCents: 9900, dueCents: 0,
    createdAt: "2026-12-08T10:00:00.000Z", paidAt: "2026-12-08T10:00:01.000Z", url: "https://invoice.stripe.com/test"
  }]
};

it("requests account details before showing the complete recurring plan", async () => {
  const read = vi.fn(async (): Promise<RestaurantRegistrationView> => ({ plan, registration: null }));
  const register = vi.fn(async () => ({ plan, registration }));
  render(<RestaurantRegistrationScreen api={{ registration: read, register, checkout: vi.fn() }} />);
  const labels = ["Nome", "Cognome", "Telefono", "Nome della pizzeria", "Indirizzo della sede"];
  for (const [index, value] of Object.values(details).entries()) {
    fireEvent.change(await screen.findByLabelText(labels[index]), { target: { value } });
  }
  expect(screen.queryByRole("button", { name: "Vai al pagamento" })).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Continua al piano" }));
    read.mockResolvedValue({ plan, registration });
  });
  expect(register).toHaveBeenCalledWith(details);
  expect(await screen.findByRole("heading", { name: "Grow" })).toBeTruthy();
  expect(screen.getByText("99,00 €")).toBeTruthy();
  expect(screen.getByText(/si rinnova automaticamente ogni mese/)).toBeTruthy();
});

it("continues from confirmed payment to the same restaurant's Stripe setup", async () => {
  render(<RestaurantRegistrationScreen api={{ registration: async () => ({ plan, registration: {
    ...registration, stage: "preparation", storeId: "sede-a"
  } }), register: vi.fn(), checkout: vi.fn() }} />);
  expect((await screen.findByRole("link", { name: "Continua con Stripe" })).getAttribute("href"))
    .toBe("/operazioni/integrazioni?sede=sede-a");
});

it("keeps the restaurant Stripe connection separate from invoices and the SaaS billing portal", () => {
  const shared = { overview: { ...store, connectStatus: "not_connected" as const }, reading: false, error: "", isSuperadmin: false, onRefresh: vi.fn() };
  const stripe = render(<StoreStripePanel {...shared} onConnect={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Collega un conto esistente" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Apri un conto Stripe" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Fatture Stripe" })).toBeNull();
  stripe.unmount();
  render(<StoreSubscriptionPanel {...shared} onPortal={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Gestisci abbonamento su Stripe" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Apri fattura 01" }).getAttribute("href")).toBe("https://invoice.stripe.com/test");
  expect(screen.queryByRole("button", { name: "Collega un conto esistente" })).toBeNull();
});

it("shows a separate platform dashboard and waits for confirmed renewal changes", async () => {
  let latest = store;
  const platform = vi.fn(async () => ({ restaurants: [latest], collectedCents: 9900, outstandingCents: 0, upcomingRenewals: 1 }));
  const renewal = vi.fn(async () => (latest = { ...latest, renews: false, billingStatus: "ending" }));
  render(<RestaurantPlatformScreen api={{ platform, renewal, publish: vi.fn() }} />);
  fireEvent.click(await screen.findByRole("button", { name: "Pizzeria Alfa" }));
  expect(screen.getByRole("link", { name: "Entra nella pizzeria" }).getAttribute("href")).toBe("/operazioni?sede=sede-a");
  fireEvent.click(screen.getByRole("button", { name: "Programma disdetta" }));
  expect(renewal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
  expect(await screen.findByText("Disdetta programmata a fine periodo.")).toBeTruthy();
  expect(renewal).toHaveBeenCalledWith("sede-a", true, false);
  expect(screen.getByRole("button", { name: "Riattiva rinnovo" })).toBeTruthy();
});

it("shows the holder's renewal deadline and a direct billing action during grace", () => {
  const props = { overview: { ...store, billingStatus: "grace" as const, graceEndsAt: "2026-12-15T12:00:00Z" },
    subscriptionHref: "/operazioni/abbonamento?sede=sede-a" };
  const view = render(<StoreBillingNotice {...props} />);
  expect(screen.getByRole("status").textContent).toContain("Tolleranza fino al 15 dic 2026");
  expect(screen.getByRole("link", { name: "Gestisci pagamento in Abbonamento" }).getAttribute("href")).toBe(props.subscriptionHref);
  view.rerender(<StoreBillingNotice {...props} overview={{ ...props.overview, billingStatus: "suspended" }} />);
  expect(screen.getByRole("status").textContent).toContain("Nuovi ordini sospesi.");
  view.rerender(<StoreBillingNotice {...props} overview={{ ...props.overview, canManage: false }} />);
  expect(screen.queryByRole("status")).toBeNull();
});
