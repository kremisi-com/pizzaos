import type { RestaurantBillingDetails, RestaurantBillingProfile, RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview } from "@pizzaos/domain";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CopyReceipt } from "../features/restaurant-onboarding/duplicate-store";
import { RestaurantRegistrationScreen } from "../features/restaurant-onboarding/registration";
import { BillingVatEditor } from "../features/restaurant-onboarding/billing-vat-editor";
import type { RestaurantBillingApi } from "../features/restaurant-onboarding/billing-contract";
import { RestaurantPlatformProvider, RestaurantPlatformScreen } from "../features/restaurant-onboarding/platform";
import { StoreBillingNotice, StoreStripePanel, StoreSubscriptionPanel } from "../features/restaurant-onboarding/store-panels";

const stripe = vi.hoisted(() => ({
  confirmCardPayment: vi.fn(),
  card: { fixture: "card-element" }
}));
vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => stripe) }));
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: ReactNode }) => children,
  CardElement: () => null,
  useStripe: () => stripe,
  useElements: () => ({ getElement: () => stripe.card })
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  stripe.confirmCardPayment.mockReset();
});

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
    createdAt: "2026-12-08T10:00:00.000Z", issuedAt: "2026-12-08T10:00:00.000Z", paidAt: "2026-12-08T10:00:01.000Z",
    url: "https://invoice.stripe.com/test", hasPdf: true
  }]
};
const profile: RestaurantBillingProfile = {
  details: { name: "Ragione Alfa", email: "fatture@example.test", line1: "Via Roma 1", line2: null, city: "Milano", state: "MI", postalCode: "20121", country: "IT" },
  vatIds: [],
  card: { revision: "card-a", brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 }
};

function billingFixture() {
  return {
    store: vi.fn(async () => store),
    billingProfile: vi.fn<RestaurantBillingApi["billingProfile"]>(async () => profile),
    invoicePdf: vi.fn((storeId: string, invoiceId: string) => `/api/sedi/${storeId}/fatture/${invoiceId}/pdf`),
    renewal: vi.fn<RestaurantBillingApi["renewal"]>(),
    saveBillingDetails: vi.fn<RestaurantBillingApi["saveBillingDetails"]>(),
    saveBillingVat: vi.fn<RestaurantBillingApi["saveBillingVat"]>(),
    startCardSetup: vi.fn<RestaurantBillingApi["startCardSetup"]>(),
    confirmCardSetup: vi.fn<RestaurantBillingApi["confirmCardSetup"]>(),
    prepareInvoicePayment: vi.fn<RestaurantBillingApi["prepareInvoicePayment"]>(),
    reconcileInvoicePayment: vi.fn<RestaurantBillingApi["reconcileInvoicePayment"]>()
  } satisfies RestaurantBillingApi;
}

function subscriptionProps(overview = store, isSuperadmin = false) {
  if (!overview.storeId) throw new Error("Sede del test assente.");
  return { overview, storeId: overview.storeId, reading: false, error: "", isSuperadmin,
    onRefresh: vi.fn(), onOverview: vi.fn(), api: billingFixture() };
}

it("preserves an editable VAT draft when another session owns the pending update", async () => {
  const api = billingFixture();
  api.saveBillingVat.mockRejectedValue(Object.assign(new Error("Completa la modifica della partita IVA in corso."), { status: 409 }));
  api.billingProfile.mockResolvedValue({
    ...profile,
    pendingVat: { requestId: "another-session", expected: null, value: "IT11111111111" }
  });
  render(<BillingVatEditor storeId="sede-a" profile={profile} api={api} onConfirmed={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Aggiungi" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Partita IVA" }), { target: { value: "IT22222222222" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  const draft = screen.getByRole<HTMLInputElement>("textbox", { name: "Partita IVA" });
  expect(draft.value).toBe("IT22222222222");
  expect(draft.disabled).toBe(false);
  expect(screen.queryByRole("button", { name: "Verifica esito" })).toBeNull();
});

it("recupera la prova scelta dopo una risposta persa senza aprire Stripe", async () => {
  const offer = { revision: 1, months: 2, plans: [
    { id: "essential" as const, name: "Essential", cents: 4900 }, { id: "grow" as const, name: "Grow", cents: 9900 }
  ] };
  let saved: RestaurantRegistrationView = { plan, registration: null, offer };
  const checkout = vi.fn();
  const trial = vi.fn(async (input: { requestId: string }) => {
    saved = { plan, offer, registration: { ...registration, stage: "preparation", storeId: "a" },
      trialRequestId: input.requestId, trialEndsAt: "2027-01-10T00:00:00.000Z" };
    throw new Error("Risposta persa");
  });
  render(<RestaurantRegistrationScreen api={{ registration: async () => saved, register: vi.fn(), checkout, trial }} />);
  const labels = ["Nome", "Cognome", "Telefono", "Nome della pizzeria", "Indirizzo della sede"];
  for (const [index, value] of Object.values(details).entries()) {
    fireEvent.change(await screen.findByLabelText(labels[index]), { target: { value } });
  }
  fireEvent.click(screen.getByRole("radio", { name: /Grow/ }));
  fireEvent.click(screen.getByRole("button", { name: "Inizia la prova gratuita" }));
  expect(await screen.findByText(/Fine prova/)).toBeTruthy();
  expect(trial).toHaveBeenCalledWith(expect.objectContaining({ details, plan: "grow", revision: 1 }));
  expect(checkout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Registra un’altra sede"));
  expect(screen.getByLabelText<HTMLInputElement>("Indirizzo della sede").value).toBe("");
});

it("blocca il secondo invio della sede aggiuntiva finché la rilettura non riesce", async () => {
  const view: RestaurantRegistrationView = {
    registration: { ...registration, stage: "preparation", storeId: "sede-a" }, plan,
    offer: { revision: 1, months: 2, plans: [{ id: "essential", name: "Essential", cents: 4900 }] }
  };
  const read = vi.fn(async (): Promise<RestaurantRegistrationView> => view);
  const trial = vi.fn(async () => { throw new Error("Risposta persa"); });
  render(<RestaurantRegistrationScreen api={{ registration: read, register: vi.fn(), checkout: vi.fn(), trial }} />);
  fireEvent.click(await screen.findByText("Registra un’altra sede"));
  const address = screen.getByLabelText<HTMLInputElement>("Indirizzo della sede");
  fireEvent.change(address, { target: { value: "Via Roma 2" } });
  fireEvent.change(screen.getByLabelText("Nome della pizzeria"), { target: { value: "Pizzeria Beta" } });
  read.mockRejectedValueOnce(new Error("Connessione assente"));
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Inizia la prova gratuita" });
  fireEvent.click(button);
  const retry = await screen.findByText("Riprova");
  expect(button.disabled && address.disabled).toBe(true);
  fireEvent.click(button);
  expect(trial).toHaveBeenCalledTimes(1);
  read.mockResolvedValueOnce({ ...view, registration: null });
  fireEvent.click(retry);
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(address.value).toBe("Via Roma 2");
  fireEvent.click(button);
  await waitFor(() => expect(trial).toHaveBeenCalledTimes(2));
  expect(trial.mock.calls[0]).toEqual(trial.mock.calls[1]);
});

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

it("mostra le carte simulate e lascia Connect facoltativo al titolare", () => {
  render(<StoreStripePanel overview={{ ...store, simulatedCard: true, connectStatus: "not_connected" }} reading={false}
    error="" isSuperadmin={false} onRefresh={vi.fn()} onConnect={vi.fn()} />);
  expect(screen.getByText(/Carte simulate attive/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Collega un conto esistente" })).toBeTruthy();
});

it("keeps the restaurant Stripe connection separate from native subscription and invoice actions", async () => {
  const shared = { overview: { ...store, connectStatus: "not_connected" as const }, reading: false, error: "", isSuperadmin: false, onRefresh: vi.fn() };
  const stripe = render(<StoreStripePanel {...shared} onConnect={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Collega un conto esistente" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Apri un conto Stripe" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Fatture Stripe" })).toBeNull();
  stripe.unmount();
  const props = subscriptionProps({ ...shared.overview, canManageBilling: true });
  render(<StoreSubscriptionPanel {...props} />);
  expect(await screen.findByRole("heading", { name: "Carta di rinnovo" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Dati di fatturazione" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /Scarica PDF/ }).getAttribute("href")).toBe("/api/sedi/sede-a/fatture/in_test/pdf");
  expect(screen.queryByRole("button", { name: "Collega un conto esistente" })).toBeNull();
});

it("offers a subscription reload only after a read failure", () => {
  const props = subscriptionProps(store, true);
  const view = render(<StoreSubscriptionPanel {...props} />);
  expect(screen.queryByRole("button")).toBeNull();

  const error = "Impossibile leggere lo stato della sede.";
  view.rerender(<StoreSubscriptionPanel {...props} error={error} />);
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(props.onRefresh).toHaveBeenCalledOnce();

  view.rerender(<StoreSubscriptionPanel {...props} error={error} reading />);
  expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
});

it("shows invoices to a superadmin visiting the store and keeps owner actions private", () => {
  const props = subscriptionProps({ ...store, canManageBilling: false }, true);
  const view = render(<StoreSubscriptionPanel {...props} />);
  expect(screen.getByRole("link", { name: /Scarica PDF/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cambia carta" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Programma disdetta" })).toBeNull();
  expect(props.api.billingProfile).not.toHaveBeenCalled();

  view.rerender(<StoreSubscriptionPanel {...props} overview={{ ...props.overview, canManage: false, invoices: [] }} isSuperadmin={false} />);
  expect(screen.queryByRole("link", { name: /Scarica PDF/ })).toBeNull();
  expect(props.api.billingProfile).not.toHaveBeenCalled();
});

it("requires the holder's confirmation before scheduling renewal cancellation", async () => {
  const props = subscriptionProps({ ...store, canManageBilling: true, periodEndsAt: "2099-01-08T00:00:00.000Z" });
  const confirmed: RestaurantStoreOverview = { ...props.overview, renews: false, billingStatus: "ending" };
  props.api.renewal.mockResolvedValue(confirmed);
  render(<StoreSubscriptionPanel {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: "Programma disdetta" }));
  expect(props.api.renewal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
  expect(props.api.renewal).toHaveBeenCalledWith("sede-a", true, false, props.overview.periodEndsAt);
  await waitFor(() => expect(props.onOverview).toHaveBeenCalledWith(confirmed));
});

it("sends changed billing fields with their expected values and ignores a late save after changing stores", async () => {
  const props = subscriptionProps({ ...store, canManageBilling: true });
  const otherStore = { ...props.overview, storeId: "sede-b" };
  let resolveSave: ((updated: RestaurantBillingDetails) => void) | undefined;
  props.api.billingProfile.mockImplementation(async (storeId?: string) =>
    storeId === "sede-b" ? { ...profile, details: { ...profile.details, name: "Ragione Beta" } } : profile);
  props.api.saveBillingDetails.mockImplementation(async () => new Promise(resolve => { resolveSave = resolve; }));
  const view = render(<StoreSubscriptionPanel {...props} />);
  const field = await screen.findByDisplayValue("Ragione Alfa");
  fireEvent.change(field, { target: { value: "Ragione Alfa aggiornata" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(props.api.saveBillingDetails).toHaveBeenCalledWith("sede-a", { name: { expected: "Ragione Alfa", value: "Ragione Alfa aggiornata" } });
  view.rerender(<StoreSubscriptionPanel {...props} storeId="sede-b" overview={otherStore} />);
  expect(await screen.findByDisplayValue("Ragione Beta")).toBeTruthy();
  await act(async () => resolveSave?.({ ...profile.details, name: "Ragione Alfa aggiornata" }));
  expect(screen.getByDisplayValue("Ragione Beta")).toBeTruthy();
  expect(screen.queryByDisplayValue("Ragione Alfa aggiornata")).toBeNull();
});

it("reconciles a lost billing response with a fresh read and keeps independent changes", async () => {
  const props = subscriptionProps({ ...store, canManageBilling: true });
  let authoritative = profile;
  props.api.billingProfile.mockImplementation(async () => authoritative);
  props.api.saveBillingDetails.mockImplementation(async () => {
    authoritative = { ...profile, details: { ...profile.details, name: "Ragione Alfa aggiornata", email: "contabilita@example.test" } };
    throw new Error("Connessione persa dopo il salvataggio.");
  });
  render(<StoreSubscriptionPanel {...props} />);
  fireEvent.change(await screen.findByDisplayValue("Ragione Alfa"), { target: { value: "Ragione Alfa aggiornata" } });
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(await screen.findByText("Esito del salvataggio da verificare. Le modifiche inserite sono conservate.")).toBeTruthy();
  expect(screen.getByDisplayValue("Ragione Alfa aggiornata")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Salva" }));
  expect(await screen.findByDisplayValue("contabilita@example.test")).toBeTruthy();
  expect(screen.getByDisplayValue("Ragione Alfa aggiornata")).toBeTruthy();
  expect(props.api.saveBillingDetails).toHaveBeenCalledOnce();
});

function openInvoiceFixture() {
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_fixture");
  const [invoice] = store.invoices;
  const openInvoice: RestaurantStoreOverview["invoices"][number] = { ...invoice, status: "open", paidAt: null, paidCents: 0, dueCents: 9900 };
  return subscriptionProps({ ...store, canManageBilling: true, invoices: [openInvoice] });
}

it.each(["saved", "new"] as const)("confirms an invoice with the %s card and reconciles the result", async method => {
  const props = openInvoiceFixture();
  const paymentMethodId = method === "saved" ? "pm_saved" : null;
  props.api.prepareInvoicePayment.mockResolvedValue({
    status: "ready", clientSecret: "pi_secret", paymentMethodId, actionRequired: false
  });
  props.api.reconcileInvoicePayment.mockResolvedValue({ status: "paid" });
  props.api.store.mockResolvedValue(store);
  stripe.confirmCardPayment.mockResolvedValue({ paymentIntent: { status: "succeeded" } });
  render(<StoreSubscriptionPanel {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: /Paga fattura/ }));
  const radio = await screen.findByRole("radio", { name: method === "saved" ? /Usa la carta di rinnovo/ : /Usa un’altra carta/ });
  fireEvent.click(radio);
  fireEvent.click(await screen.findByRole("button", { name: "Conferma" }));
  expect(await screen.findByText("Pagamento della fattura confermato.")).toBeTruthy();
  expect(props.api.prepareInvoicePayment).toHaveBeenCalledWith("sede-a", "in_test", {
    method, expectedDueCents: 9900, ...(method === "saved" ? { expectedCardRevision: "card-a" } : {})
  });
  expect(stripe.confirmCardPayment).toHaveBeenCalledWith("pi_secret", { payment_method: paymentMethodId ?? { card: stripe.card } });
  expect(props.api.reconcileInvoicePayment).toHaveBeenCalledWith("sede-a", "in_test");
});

it("asks again before continuing an existing card challenge and treats processing as unpaid", async () => {
  const props = openInvoiceFixture();
  props.api.prepareInvoicePayment.mockResolvedValue({
    status: "ready", clientSecret: "pi_existing", paymentMethodId: null, actionRequired: true, actionCard: { brand: "visa", last4: "3456" }
  });
  props.api.reconcileInvoicePayment.mockResolvedValueOnce({ status: "processing" }).mockResolvedValueOnce({ status: "paid" });
  stripe.confirmCardPayment.mockResolvedValue({ paymentIntent: { status: "processing" } });
  render(<StoreSubscriptionPanel {...props} />);
  fireEvent.click(await screen.findByRole("button", { name: /Paga fattura/ }));
  fireEvent.click(await screen.findByRole("radio", { name: /Usa un’altra carta/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Conferma" }));
  expect(await screen.findByText(/già in attesa di autenticazione/)).toBeTruthy();
  expect(stripe.confirmCardPayment).not.toHaveBeenCalled();
  expect(props.api.reconcileInvoicePayment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
  expect(await screen.findByText("Pagamento in verifica. Controlla l’esito prima di riprovare.")).toBeTruthy();
  expect(stripe.confirmCardPayment).toHaveBeenCalledWith("pi_existing");
  expect(stripe.confirmCardPayment).toHaveBeenCalledOnce();
  expect(screen.queryByText("Pagamento della fattura confermato.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Verifica esito" }));
  expect(await screen.findByText("Pagamento della fattura confermato.")).toBeTruthy();
  expect(stripe.confirmCardPayment).toHaveBeenCalledOnce();
});

it("nasconde link e rapporti se il grant manca o cambia identità durante la lettura", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  let complete: (() => void) | undefined;
  const agentReports = vi.fn(() => new Promise<import("@pizzaos/domain").AgentReport[]>(resolve => {
    complete = () => resolve([]);
  }));
  function page(actorId: string, canReadAgents: boolean) {
    const platform = vi.fn(async () => ({ canReadAgents, restaurants: [], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
    return <RestaurantPlatformProvider key={actorId} actorId={actorId} api={{
      ...platformMonitoringFixture(), platform, agentReports, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn()
    }}><RestaurantPlatformScreen section="agents" /></RestaurantPlatformProvider>;
  }
  const { rerender } = render(page("first", true));
  expect(await screen.findByRole("link", { name: "Agenti AI" })).toBeTruthy();
  await waitFor(() => expect(agentReports).toHaveBeenCalledOnce());
  rerender(page("second", false));
  expect(await screen.findByText("Accesso riservato.")).toBeTruthy();
  await act(async () => { complete?.(); });
  expect(screen.queryByRole("link", { name: "Agenti AI" })).toBeNull();
  expect(screen.queryByText("Nessun rapporto disponibile.")).toBeNull();
  expect(agentReports).toHaveBeenCalledOnce();
});

it.each([401, 403])("revoca la voce quando il ritorno alla scheda riceve %i", async status => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  const agentReports = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce({ status });
  const platform = vi.fn(async () => ({ canReadAgents: true, restaurants: [], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  render(<RestaurantPlatformProvider actorId="root" api={{
    ...platformMonitoringFixture(), platform, agentReports, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn()
  }}><RestaurantPlatformScreen section="agents" /></RestaurantPlatformProvider>);
  expect(await screen.findByText("Nessun rapporto disponibile.")).toBeTruthy();
  fireEvent(document, new Event("visibilitychange"));
  expect(await screen.findByText("Accesso riservato.")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Agenti AI" })).toBeNull();
  expect(screen.queryByText("Riprova")).toBeNull();
});

it("keeps a sandbox copy separate from the production registration with the same id", async () => {
  const transferDemo = vi.fn();
  const platform = vi.fn(async () => ({
    environment: "production" as const, restaurants: [store], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0,
    commercialStores: [
      { environment: "sandbox" as const, id: "registra-a", name: "Alfa", linked: false },
      { environment: "sandbox" as const, id: "second", name: "Beta", linked: true }
    ]
  }));
  const panel = (demo?: string) => <RestaurantPlatformProvider actorId="root" api={{
    ...platformMonitoringFixture(), platform, transferDemo, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn()
  }}><RestaurantPlatformScreen section="restaurants" demo={demo} selected={demo ? undefined : "registra-a"} /></RestaurantPlatformProvider>;
  const view = render(panel("registra-a"));
  expect((await screen.findByRole("link", { name: "Alfa" })).getAttribute("href")).toContain("?demo=registra-a");
  expect(screen.getByRole("link", { name: store.name }).getAttribute("href")).toContain("?pizzeria=registra-a");
  expect(screen.getByText("Trasferisci in produzione")).toBeTruthy();
  fireEvent.click(screen.getByText("Trasferisci in produzione"));
  fireEvent.click(screen.getByLabelText("Foto"));
  expect(screen.queryByText("Entra nella pizzeria")).toBeNull();
  const filter = screen.getByRole("combobox", { name: "Ambiente" });
  fireEvent.change(filter, { target: { value: "sandbox" } });
  expect(screen.queryByRole("link", { name: store.name })).toBeNull();
  expect(screen.getByRole("link", { name: "Beta" })).toBeTruthy();
  fireEvent.change(filter, { target: { value: "production" } });
  expect(screen.queryByRole("link", { name: "Alfa" })).toBeNull();
  expect(screen.getByRole("link", { name: store.name })).toBeTruthy();
  view.rerender(panel("second"));
  await screen.findByRole("heading", { name: "Beta" });
  expect(screen.queryByText("Trasferisci in produzione")).toBeNull();
  view.rerender(panel());
  await screen.findByRole("heading", { name: store.name });
  expect(screen.queryByText("Trasferisci in produzione")).toBeNull();
  view.rerender(panel("registra-a"));
  expect((await screen.findByLabelText<HTMLInputElement>("Foto")).checked).toBe(false);
  platform.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna dati" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Foto")).checked).toBe(false);
  expect(screen.queryByText("Conferma trasferimento")).toBeNull();
  expect(transferDemo).not.toHaveBeenCalled();
});

it("mantiene la revisione dei contanti in conferma e rilegge senza ripetere una modifica rifiutata", async () => {
  let revision = "r1";
  const platform = vi.fn(async () => ({ releaseTarget: "production" as const, restaurants: [
    { ...store, subdomain: "alfa", cashOrders: { enabled: false, revision } }
  ], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const cashOrders = vi.fn().mockRejectedValue(Object.assign(new Error("Revisione in conflitto"), { status: 409 }));
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(),
    ...platformMonitoringFixture(), cashOrders }}>
    <RestaurantPlatformScreen section="restaurants" selected="registra-a" />
  </RestaurantPlatformProvider>);
  const enable = () => screen.findByRole("button", { name: "Abilita ordini in contanti" });
  fireEvent.click(await enable());
  revision = "r2";
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna dati" }));
  await screen.findByText("La configurazione è cambiata. Ricarica la sede e ripeti la modifica.");
  expect(screen.getByRole("button", { name: "Conferma" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  fireEvent.click(await enable());
  fireEvent.click(screen.getByRole("button", { name: "Conferma" }));
  await screen.findByText("Revisione in conflitto");
  expect(cashOrders).toHaveBeenCalledOnce();
  expect(cashOrders).toHaveBeenCalledWith("sede-a", { enabled: true, expectedRevision: "r2" });
  expect((await enable()).hasAttribute("disabled")).toBe(false);
});

function platformMonitoringFixture() {
  return {
    agentReports: vi.fn(async () => []),
    aiUsage: vi.fn(async () => ({
      month: "2026-12", trackingSince: "2026-12-01T10:00:00Z", inputTokens: 0, outputTokens: 0, totalTokens: 0, unmeasuredRequests: 0
    })),
    inviteStripe: vi.fn(), duplicateStore: vi.fn(), cashOrders: vi.fn(), siteVisibility: vi.fn()
  };
}

it("riconcilia l'invito Stripe dopo una risposta persa senza ripetere l'invio", async () => {
  let detail: RestaurantStoreOverview = { ...store, connectStatus: "not_connected", connectInvitation: { status: null, attemptId: null, revision: "r1" } };
  const platform = vi.fn(async () => ({ restaurants: [detail], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const inviteStripe = vi.fn(async () => {
    detail = detail.connectInvitation?.attemptId
      ? { ...detail, connectStatus: "action_required", connectInvitation: { ...detail.connectInvitation, revision: "r3" } }
      : { ...detail, connectInvitation: { status: "sent", attemptId: "attempt", revision: "r2" } };
    throw new Error("Risposta persa");
  });
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(),
    ...platformMonitoringFixture(), inviteStripe }}>
    <RestaurantPlatformScreen section="restaurants" selected="registra-a" />
  </RestaurantPlatformProvider>);
  const invite = await screen.findByRole("button", { name: "Invita a configurare Stripe" });
  fireEvent.click(invite);
  fireEvent.click(invite);
  await screen.findByText("Invito inviato");
  expect(inviteStripe).toHaveBeenCalledOnce();
  expect(inviteStripe).toHaveBeenCalledWith(store.storeId, "r1");
  fireEvent.click(invite);
  await screen.findByText("Invio da verificare");
  expect(screen.queryByText("Invito inviato")).toBeNull();
});

it("riconcilia una copia senza ripetere la scrittura dopo la perdita della risposta", async () => {
  const platform = vi.fn(async () => ({ restaurants: [store], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const duplicateStore = vi.fn().mockResolvedValueOnce({ status: "preview", revision: "r", products: 4, promotions: 1 })
    .mockRejectedValueOnce(new Error("Connessione interrotta"))
    .mockResolvedValueOnce({ status: "created", name: "Nuova", storeId: "nuova" });
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(),
    ...platformMonitoringFixture(), duplicateStore }}>
    <RestaurantPlatformScreen section="restaurants" selected="registra-a" />
  </RestaurantPlatformProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Duplica sede" }));
  fireEvent.change(await screen.findByLabelText("Nome della nuova sede"), { target: { value: "Nuova" } });
  fireEvent.click(screen.getByLabelText("Menu e prezzi"));
  expect(screen.getByLabelText("Foto").hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Crea copia" }));
  await screen.findByText("Connessione interrotta");
  const apply = duplicateStore.mock.calls[1][1];
  expect(apply).toMatchObject({ name: "Nuova", options: { photos: false, promotions: false, branding: false } });
  fireEvent.click(screen.getByText("Verifica esito"));
  expect((await screen.findByText("Apri Nuova")).getAttribute("href")).toBe("/operazioni?sede=nuova");
  expect(duplicateStore.mock.calls[2]).toEqual(["sede-a", { mode: "status", requestId: apply.requestId }]);
});

it.each(["pilot", "sandbox"] as const)("verifica il target %s prima di richiedere i consumi AI", async releaseTarget => {
  const platform = vi.fn(async () => ({ releaseTarget, restaurants: [store], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const monitoring = platformMonitoringFixture();
  monitoring.aiUsage.mockRejectedValue(new Error("Errore di lettura AI"));
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(),
    ...monitoring }}>
    <RestaurantPlatformScreen section="dashboard" />
  </RestaurantPlatformProvider>);
  await screen.findByText(store.name);
  if (releaseTarget === "sandbox") {
    expect(monitoring.aiUsage).not.toHaveBeenCalled();
    expect(screen.queryByText("Consumo AI")).toBeNull();
  } else {
    expect(await screen.findByText("Errore di lettura AI")).toBeTruthy();
    expect(monitoring.aiUsage).toHaveBeenCalledOnce();
  }
});

it("shows a separate platform dashboard and waits for confirmed renewal changes", async () => {
  let latest = store;
  const platform = vi.fn(async () => ({ restaurants: [latest], collectedCents: 9900, outstandingCents: 0, upcomingRenewals: 1 }));
  const renewal = vi.fn(async () => (latest = { ...latest, renews: false, billingStatus: "ending" }));
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal, publish: vi.fn(), existingGrowCheckout: vi.fn(), ...platformMonitoringFixture() }}>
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
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(), ...platformMonitoringFixture() }}>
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
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(), ...platformMonitoringFixture() }}>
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
  const receipt = { id: "proof", restaurant: store.name, email: "owner@example.test", fullName: "Titolare",
    capacity: "owner" as const, acceptedAt: "2026-12-08T09:00:00Z", checkedAt: null };
  const agreements = { receipt, canSign: false, version: "version", effectiveAt: null, announcedAt: null, reviewRequired: false };
  let saved: RestaurantStoreOverview = { ...store, agreements };
  let finish: (() => void) | undefined;
  const publish = vi.fn(() => new Promise<RestaurantStoreOverview>((_resolve, reject) => {
    finish = () => {
      saved = { ...store, agreements: { ...agreements, receipt: { ...receipt, checkedAt: "2026-12-08T10:00:00Z" } }, canPublish: false, subdomain: "alfa", publishedAt: "2026-12-08T10:00:00Z" };
      reject(new Error("Connessione persa."));
    };
  }));
  const platform = vi.fn(async () => ({ restaurants: [saved, second], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const api = { platform, renewal: vi.fn(), publish, existingGrowCheckout: vi.fn(), ...platformMonitoringFixture() };
  const view = (selected: string) => <RestaurantPlatformProvider actorId="root" api={api}>
    <RestaurantPlatformScreen section="restaurants" selected={selected} />
  </RestaurantPlatformProvider>;
  const rendered = render(view("registra-a"));
  const field = await screen.findByLabelText("Sottodominio ordini");
  fireEvent.change(field, { target: { value: "alfa" } });
  fireEvent.click(screen.getByRole("button", { name: "Pubblica pizzeria" }));
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: /Ho verificato sulla visura/ }));
  fireEvent.click(screen.getByRole("button", { name: "Pubblica pizzeria" }));
  expect(publish).toHaveBeenCalledWith("sede-a", "alfa", { receiptId: "proof", checkedRegister: true });
  rendered.rerender(view("registra-b"));
  await act(async () => finish?.());
  expect(screen.queryByText("Pizzeria pubblicata.")).toBeNull();
  expect(screen.getByRole("heading", { name: "Pizzeria Beta" })).toBeTruthy();
  rendered.rerender(view("registra-a"));
  expect(await screen.findByText("Pizzeria pubblicata.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Pubblica pizzeria" })).toBeNull();
});

it.each(["pilot", "sandbox", "production"] as const)("limita le copie da %s e riconcilia la destinazione", async releaseTarget => {
  const platform = vi.fn(async () => ({ releaseTarget, copyDestinations: ["sandbox", "production"] as ("sandbox" | "production")[], restaurants: [store], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }));
  const duplicateStore = vi.fn().mockResolvedValueOnce({ status: "preview", revision: "a", products: 4, promotions: 1 })
    .mockResolvedValueOnce({ status: "preview", revision: "b", products: 4, promotions: 0 })
    .mockRejectedValueOnce(new Error("Connessione interrotta"))
    .mockResolvedValueOnce({ status: "created", name: "Nuova", storeId: "nuova" });
  render(<RestaurantPlatformProvider actorId="root" api={{ platform, renewal: vi.fn(), publish: vi.fn(), existingGrowCheckout: vi.fn(),
    ...platformMonitoringFixture(), duplicateStore }}>
    <RestaurantPlatformScreen section="restaurants" selected="registra-a" />
  </RestaurantPlatformProvider>);
  await screen.findByRole("button", { name: "Duplica sede" });
  expect(!!screen.queryByRole("button", { name: "Copia in Sandbox" })).toBe(releaseTarget === "pilot");
  expect(!!screen.queryByRole("button", { name: "Copia in Produzione" })).toBe(releaseTarget !== "production");
  if (releaseTarget === "production") return;
  fireEvent.click(screen.getByRole("button", { name: "Copia in Produzione" }));
  fireEvent.change(screen.getByLabelText("Nome della nuova sede"), { target: { value: "Nuova" } });
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna anteprima" }));
  await screen.findByRole("button", { name: "Crea copia" });
  fireEvent.click(screen.getByLabelText("Promozioni"));
  expect(screen.queryByRole("button", { name: "Crea copia" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna anteprima" }));
  fireEvent.click(await screen.findByRole("button", { name: "Crea copia" }));
  await screen.findByText("Connessione interrotta");
  const apply = duplicateStore.mock.calls[2][1];
  expect(apply).toMatchObject({ destination: "production", revision: "b", options: { promotions: false } });
  fireEvent.click(screen.getByText("Verifica esito"));
  await screen.findByText(/Copia in Produzione completata/);
  expect(duplicateStore.mock.calls[3][1]).toEqual({ mode: "status", destination: "production", requestId: apply.requestId });
  expect(screen.queryByText("Apri Nuova")).toBeNull();
});

it("rilegge la ricevuta dalla destinazione per una sede con punto", async () => {
  const requestId = crypto.randomUUID();
  const duplicateStore = vi.fn().mockResolvedValue({ status: "created", name: "Nuova", storeId: "nuova" });
  const url = window.location.href;
  try {
    history.replaceState(null, "", "#origine=pilot&sede=alfa.test&copia=" + requestId);
    render(<CopyReceipt api={{ duplicateStore }} target="sandbox" />);
    await screen.findByText("Sede creata con ordini sospesi. Nuova");
    expect(duplicateStore).toHaveBeenCalledWith("alfa.test", { mode: "status", destination: "sandbox", origin: "pilot", requestId });
  } finally { history.replaceState(null, "", url); }
});
