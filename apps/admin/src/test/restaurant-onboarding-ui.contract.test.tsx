import type { RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview } from "@pizzaos/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RestaurantRegistrationScreen } from "../features/restaurant-onboarding/registration";
import { RestaurantPlatformProvider, RestaurantPlatformScreen } from "../features/restaurant-onboarding/platform";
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
    createdAt: "2026-12-08T10:00:00.000Z", issuedAt: "2026-12-08T10:00:00.000Z", paidAt: "2026-12-08T10:00:01.000Z", url: "https://invoice.stripe.com/test"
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

it("offers a subscription reload only after a read failure", () => {
  const props = { overview: store, reading: false, error: "", isSuperadmin: true, onRefresh: vi.fn(), onPortal: vi.fn() };
  const view = render(<StoreSubscriptionPanel {...props} />);
  expect(screen.queryByRole("button")).toBeNull();

  const error = "Impossibile leggere lo stato della sede.";
  view.rerender(<StoreSubscriptionPanel {...props} error={error} />);
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(props.onRefresh).toHaveBeenCalledOnce();

  view.rerender(<StoreSubscriptionPanel {...props} error={error} reading />);
  expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
});

it("shows a separate platform dashboard and waits for confirmed renewal changes", async () => {
  let latest = store;
  const platform = vi.fn(async () => ({ restaurants: [latest], collectedCents: 9900, outstandingCents: 0, upcomingRenewals: 1 }));
  const renewal = vi.fn(async () => (latest = { ...latest, renews: false, billingStatus: "ending" }));
  render(<RestaurantPlatformProvider api={{ platform, renewal, publish: vi.fn(), existingGrowCheckout: vi.fn() }}>
    <RestaurantPlatformScreen section="restaurants" selected="registra-a" />
  </RestaurantPlatformProvider>);
  expect((await screen.findByRole("link", { name: "Entra nella pizzeria" })).getAttribute("href")).toBe("/operazioni?sede=sede-a");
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

it("preserves the mounted detail when filters hide the selected row and lists publication blockers", async () => {
  const blocked: RestaurantStoreOverview = { ...store, canPublish: false, publication: {
    status: "blocked", blockers: ["stripe", "address", "menu"]
  } };
  const platform = vi.fn(async () => ({ restaurants: [blocked], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  render(<RestaurantPlatformProvider api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn() }}>
    <RestaurantPlatformScreen section="restaurants" selected="registra-a" />
  </RestaurantPlatformProvider>);
  await screen.findByRole("heading", { name: "Pizzeria Alfa" });
  fireEvent.change(screen.getByRole("searchbox", { name: "Cerca" }), { target: { value: "non presente" } });
  expect(screen.getByText("Nessuna pizzeria trovata.")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Requisiti di pubblicazione" }).children).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Pubblica pizzeria" })).toBeNull();
});

it("filters invoices by issue day in Rome and keeps the existing confirmed payment total", async () => {
  const [invoice] = store.invoices;
  const platform = vi.fn(async () => ({
    restaurants: [{ ...store, invoices: [
      { ...invoice, issuedAt: "2026-12-01T22:59:59Z", paidAt: "2027-01-03T10:00:00Z" },
      { ...invoice, id: "in_midnight", number: "02", issuedAt: "2026-12-01T23:00:00Z" },
      { ...invoice, id: "in_draft", number: "03", issuedAt: null, status: "draft" },
      { ...invoice, id: "in_pending", number: "04", issuedAt: "2026-12-01T10:00:00Z", url: null, status: "open" }
    ] }], collectedCents: 0, outstandingCents: 9900, upcomingRenewals: 1
  }));
  render(<RestaurantPlatformProvider api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn() }}>
    <RestaurantPlatformScreen section="billing" />
  </RestaurantPlatformProvider>);
  await screen.findByRole("heading", { name: "Fatture" });
  fireEvent.change(screen.getByLabelText("Al"), { target: { value: "2026-12-01" } });
  fireEvent.change(screen.getByLabelText("Dal"), { target: { value: "2026-12-01" } });
  fireEvent.click(screen.getByRole("button", { name: "Applica periodo" }));
  expect((await screen.findByRole("link", { name: "Apri fattura 01" })).getAttribute("href")).toBe(invoice.url);
  expect(screen.queryByRole("link", { name: "Apri fattura 02" })).toBeNull();
  expect(screen.queryByText("03")).toBeNull();
  expect(screen.getByText("04")).toBeTruthy();
  expect(screen.getByText("0,00 €")).toBeTruthy();
  expect(platform).toHaveBeenLastCalledWith("2026-12-01", "2026-12-01", expect.any(AbortSignal));
});

it("reconciles an uncertain publication against the same restaurant after selection changes", async () => {
  const second = { ...store, name: "Pizzeria Beta", storeId: "sede-b", registrationId: "registra-b", invoices: [] };
  let saved = store;
  let finish: (() => void) | undefined;
  const publish = vi.fn(() => new Promise<RestaurantStoreOverview>((_resolve, reject) => {
    finish = () => {
      saved = { ...store, canPublish: false, subdomain: "alfa", publishedAt: "2026-12-08T10:00:00Z" };
      reject(new Error("Connessione persa."));
    };
  }));
  const platform = vi.fn(async () => ({ restaurants: [saved, second], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const api = { platform, renewal: vi.fn(), publish, existingGrowCheckout: vi.fn() };
  const view = (selected: string) => <RestaurantPlatformProvider api={api}>
    <RestaurantPlatformScreen section="restaurants" selected={selected} />
  </RestaurantPlatformProvider>;
  const rendered = render(view("registra-a"));
  const field = await screen.findByLabelText("Sottodominio ordini");
  fireEvent.change(field, { target: { value: "alfa" } });
  fireEvent.click(screen.getByRole("button", { name: "Pubblica pizzeria" }));
  expect(publish).toHaveBeenCalledWith("sede-a", "alfa");
  rendered.rerender(view("registra-b"));
  await act(async () => finish?.());
  expect(screen.queryByText("Pizzeria pubblicata.")).toBeNull();
  expect(screen.getByRole("heading", { name: "Pizzeria Beta" })).toBeTruthy();
  rendered.rerender(view("registra-a"));
  expect(await screen.findByText("Pizzeria pubblicata.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Pubblica pizzeria" })).toBeNull();
});
