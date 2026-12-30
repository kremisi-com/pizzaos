import { savedCustomerContact } from "./fixtures/saved-customer-contact";
import type { ReactNode } from "react";
import type { CardElementProps } from "@stripe/react-stripe-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type {
  IndividualApi, IndividualCart, IndividualCheckout, IndividualOrder, IndividualQuote, IndividualStore
} from "@pizzaos/domain";
import { IndividualStripeFields } from "../features/individual-ordering/components/individual-stripe-fields";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";

const provider = vi.hoisted(() =>
{
  const confirmCardPayment = vi.fn(async () => ({ paymentIntent: { id: "pi_checkout", status: "succeeded" } }));
  const card = { id: "card_checkout" };
  return { confirmCardPayment, card, stripe: { confirmCardPayment, confirmPayment: vi.fn(async () => ({})) }, elements: { getElement: () => card } };
});

vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => ({})) }));
vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }: { children: ReactNode }) => children,
  CardElement: ({ onChange }: CardElementProps) => <button type="button" onClick={() => onChange?.({
    elementType: "card", brand: "visa", empty: false, complete: true, error: undefined, value: { postalCode: "00100" }
  })}>Inserisci carta di prova</button>,
  useStripe: () => provider.stripe,
  useElements: () => provider.elements
}));

const CLIENT_SECRET = "pi_checkout_secret_test";
const PHONE = "3331234567";
const actor = { id: "cliente-carta", name: "Andrea", email: "andrea@example.test" };
const store: IndividualStore = {
  id: "sede-carta", name: "Sede Centro", latitude: 45, longitude: 9,
  acceptingOrders: true, timeZone: "Europe/Rome", ingredients: [], deliveryBands: [],
  products: [{ id: "margherita", name: "Margherita", description: "Pomodoro e mozzarella",
    priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [{ id: "sera", startsAt: "2030-11-27T18:00:00.000Z",
    endsAt: "2030-11-27T18:30:00.000Z", timeZone: "Europe/Rome", capacity: 20 }]
};
const cart: IndividualCart = {
  storeId: store.id, mode: "pickup", slotId: null, notes: "",
  lines: [{ productId: "margherita", quantity: 2, optionIds: [], notes: "" }]
};
const quote: IndividualQuote = {
  fingerprint: "preventivo-carta", subtotalCents: 1600, deliveryCents: 0, totalCents: 1600,
  slotId: "sera", slotStartsAt: "2030-11-27T18:00:00.000Z", slotTimeZone: "Europe/Rome",
  lines: [{ productId: "margherita", name: "Margherita", quantity: 2,
    unitCents: 800, optionIds: [], notes: "" }]
};

function copy<Value>(value: Value): Value
{
  return JSON.parse(JSON.stringify(value)) as Value;
}

function paymentFixture(recoverExisting: boolean, satispay = false)
{
  const order: IndividualOrder = {
    ...(satispay ? { wallet: "satispay", stripeAccount: "acct_pizza" } : {}),
    id: "ordine-carta", storeId: store.id, customerId: actor.id,
    cart: copy(cart), quote: copy(quote), method: "card",
    contact: { name: actor.name, email: actor.email, phone: PHONE },
    status: "pending_payment", payment: "requires_action", notes: "",
    createdAt: new Date().toISOString(), submittedAt: null, acceptanceDeadline: null,
    reservationExpiresAt: "2030-11-27T18:30:00.000Z", reservationReleased: false,
    unavailableProductIds: [], providerIntentId: "pi_checkout", refundId: null,
    refundAttempt: 0, revision: 1
  };
  const state = { confirmed: false };
  function currentOrder(): IndividualOrder
  {
    return state.confirmed ? { ...copy(order), payment: "paid", status: "awaiting_acceptance",
      submittedAt: new Date().toISOString(), revision: 2 } : copy(order);
  }
  provider.confirmCardPayment.mockImplementation(async () =>
  {
    state.confirmed = true;
    return { paymentIntent: { id: "pi_checkout", status: "succeeded" } };
  });
  const checkout = vi.fn<IndividualApi["checkout"]>(async () => ({ order: copy(order), clientSecret: CLIENT_SECRET, stripeAccount: order.stripeAccount }));
  const reconcile = vi.fn<IndividualApi["reconcile"]>(async () => ({
    order: currentOrder(),
    ...(state.confirmed ? {} : { clientSecret: CLIENT_SECRET })
  }));
  const orders = vi.fn<IndividualApi["orders"]>(async () => recoverExisting ? [currentOrder()] : []);
  const api: IndividualApi = {
    session: async () => ({ actor, superadmin: false, storeIds: [] }),
    stores: async () => [copy(store)], catalog: async () => satispay ? { ...copy(store), checkoutCard: "acct_pizza", acceptsSatispay: true } : copy(store),
    quote: vi.fn(async () => copy(quote)), checkout, reconcile, orders,
    action: async () => { throw new Error("Azione non prevista"); },
    notes: async () => { throw new Error("Modifica non prevista"); },
    saveStore: async () => { throw new Error("Modifica non prevista"); },
    invite: async () => undefined
  };
  return { api, checkout, reconcile, orders };
}

function seedDraft(empty: boolean)
{
  window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({
    version: 1, updatedAt: new Date().toISOString(), cart: { ...cart, lines: empty ? [] : cart.lines }
  }));
}

async function confirmProviderPayment()
{
  const card = await domScreen.findByRole("button", { name: "Inserisci carta di prova" });
  domFireEvent.click(card);
  const paymentAction = /Conferma pagamento|Completa pagamento|Conferma e paga|Riprendi pagamento|^Paga(?:\s|$)/i;
  await domWaitFor(() =>
  {
    const confirm = domScreen.queryByRole("button", { name: paymentAction });
    expect(provider.confirmCardPayment.mock.calls.length === 1 ||
      (confirm instanceof HTMLButtonElement && !confirm.disabled)).toBe(true);
  });
  if (provider.confirmCardPayment.mock.calls.length === 0)
    domFireEvent.click(domScreen.getByRole("button", { name: paymentAction }));
  await domWaitFor(() => expect(provider.confirmCardPayment).toHaveBeenCalledTimes(1));
}

describe("checkout operativo: pagamento carta e recupero", () =>
{
  beforeEach(() =>
  {
    cleanupDom();
    window.localStorage.clear();
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_checkout");
  });
  afterEach(() => { cleanupDom(); vi.unstubAllEnvs(); delete document.body.dataset.sandboxOperational; });

  it("espone solo in Sandbox i numeri ufficiali e conferma tramite Stripe Elements sul conto di prova", async () => {
    document.body.dataset.sandboxOperational = "1";
    const ready = vi.fn();
    renderDom(<IndividualStripeFields onReady={ready} stripeAccount="acct_test" />);
    expect(domScreen.getByText("4242 4242 4242 4242")).toBeTruthy();
    expect(domScreen.getByText("4000 0000 0000 0002")).toBeTruthy();
    expect(domScreen.getByText("4000 0000 0000 3220")).toBeTruthy();
    expect(domScreen.getByText(/Non inserire dati reali/)).toBeTruthy();
    expect(domScreen.getByRole("button", { name: "Inserisci carta di prova" })).toBeTruthy();
    const confirm = ready.mock.calls.at(-1)?.[0];
    await confirm(CLIENT_SECRET, { stripeAccount: "acct_test" });
    expect(provider.confirmCardPayment).toHaveBeenCalledWith(CLIENT_SECRET, { payment_method: { card: provider.card } });
    await expect(confirm(CLIENT_SECRET, { stripeAccount: "acct_other" })).rejects.toThrow();
    expect(provider.confirmCardPayment).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(window.localStorage)).not.toContain(CLIENT_SECRET);
  });

  it("in Sandbox rifiuta carta senza conto e chiave non di prova", () => {
    document.body.dataset.sandboxOperational = "1";
    renderDom(<IndividualStripeFields onReady={vi.fn()} />);
    expect(domScreen.queryByRole("button", { name: "Inserisci carta di prova" })).toBeNull();
    cleanupDom();
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_live_invalid");
    renderDom(<IndividualStripeFields onReady={vi.fn()} stripeAccount="acct_test" />);
    expect(domScreen.queryByRole("button", { name: "Inserisci carta di prova" })).toBeNull();
  });

  it.each(["paid", "declined"] as const)("simula %s senza campi carta o chiavi Stripe", async simulation => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "");
    const fake = paymentFixture(false);
    fake.api.stores = async () => [{ ...store, acceptingCards: false, simulatedCard: true }];
    fake.api.catalog = async () => ({ ...store, acceptingCards: false, simulatedCard: true });
    fake.checkout.mockRejectedValueOnce(new Error("Risposta persa"));
    seedDraft(false);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    domFireEvent.click(await domScreen.findByRole("radio", { name: "Carta" }));
    expect(await domScreen.findByText(/Pagamento carta simulato/)).toBeTruthy();
    expect(domScreen.queryByRole("button", { name: "Inserisci carta di prova" })).toBeNull();
    expect(domScreen.getByRole("link", { name: "Annulla" }).getAttribute("href")).toBe("/ordina/carrello");
    const button = domScreen.getByRole("button", { name: simulation === "paid" ? "Simula pagamento" : "Simula rifiuto" });
    await domWaitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    domFireEvent.click(button);
    await domWaitFor(() => expect(fake.checkout).toHaveBeenCalledWith(expect.objectContaining({ simulation, method: "card" })));
    expect(provider.confirmCardPayment).not.toHaveBeenCalled();
  });

  it("conferma Satispay senza carta e non tratta il ritorno come prova di incasso", async () => {
    const fake = paymentFixture(false, true);
    seedDraft(false);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    domFireEvent.click(await domScreen.findByRole("radio", { name: "Satispay" }, { timeout: 4000 }));
    const button = await domScreen.findByRole("button", { name: /Conferma e paga.*16,00/ });
    await domWaitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    domFireEvent.click(button);
    await domWaitFor(() => expect(provider.stripe.confirmPayment).toHaveBeenCalledWith({
      clientSecret: CLIENT_SECRET, confirmParams: {
        payment_method_data: expect.objectContaining({ type: "satispay" }),
        return_url: window.location.origin + window.location.pathname + "?tentativo=ordine-carta"
      }
    }));
    expect(provider.confirmCardPayment).not.toHaveBeenCalled();
    expect(fake.checkout).toHaveBeenCalledWith(expect.objectContaining({ wallet: "satispay" }));
    expect(JSON.stringify(window.localStorage)).not.toContain(CLIENT_SECRET);
    cleanupDom();
    const returned = paymentFixture(true, true);
    window.history.replaceState(null, "", "/ordina/checkout#ritorno-satispay=ordine-carta");
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={returned.api} view="checkout" />);
    await domWaitFor(() => expect(returned.reconcile).toHaveBeenCalledWith("ordine-carta"));
    expect(returned.checkout).not.toHaveBeenCalled();
    expect(domScreen.queryByText("Pagato con Satispay")).toBeNull();
    expect(provider.stripe.confirmPayment).toHaveBeenCalledTimes(1);
  });

  it("non usa il segreto di una nuova aggiunta per pagare un acquisto già saldato altrove", async () => {
    const fake = paymentFixture(true);
    const [order] = await fake.orders();
    const paid = { ...order, status: "accepted", payment: "paid", submittedAt: new Date().toISOString() } as const;
    fake.reconcile.mockResolvedValueOnce({ order: paid, clientSecret: "pi_addition_secret_test" });
    fake.orders.mockResolvedValueOnce([order]).mockResolvedValue([paid]);
    window.history.replaceState(null, "", "/ordina/checkout#ordine-ordine-carta");
    try {
      renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
      const button = await domScreen.findByRole("button", { name: /Riprendi pagamento/ });
      await domWaitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
      domFireEvent.click(button);
      await domWaitFor(() => expect(fake.reconcile).toHaveBeenCalledWith(order.id));
      await domWaitFor(() => expect(domScreen.queryByRole("button", { name: /Riprendi pagamento/ })).toBeNull());
      expect(provider.confirmCardPayment).not.toHaveBeenCalled();
      expect(provider.stripe.confirmPayment).not.toHaveBeenCalled();
    } finally { window.history.replaceState(null, "", "/"); }
  });

  it("riprende 3DS senza indicare un nuovo metodo di pagamento", async () => {
    const fake = paymentFixture(true);
    const [order] = await fake.orders();
    fake.reconcile.mockResolvedValueOnce({ order, clientSecret: CLIENT_SECRET, authenticationRequired: true });
    window.history.replaceState(null, "", "/ordina/checkout#ordine-ordine-carta");
    try {
      renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
      const button = await domScreen.findByRole("button", { name: /Riprendi pagamento/ });
      await domWaitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
      domFireEvent.click(button);
      await domWaitFor(() => expect(provider.confirmCardPayment).toHaveBeenCalledWith(CLIENT_SECRET));
    } finally { window.history.replaceState(null, "", "/"); }
  });

  it("vincola il ritorno Satispay all'ordine recuperato anche con un altro pendente", async () => {
    const fake = paymentFixture(true, true);
    const [order] = await fake.orders();
    fake.orders.mockResolvedValue([{ ...order, id: "altro" }, order]);
    fake.reconcile.mockResolvedValue({ order, clientSecret: CLIENT_SECRET, stripeAccount: order.stripeAccount });
    window.history.replaceState(null, "", "/ordina/checkout#ordine-ordine-carta");
    try {
      renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
      const button = await domScreen.findByRole("button", { name: /Riprendi pagamento/ });
      await domWaitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
      domFireEvent.click(button);
      await domWaitFor(() => expect(provider.stripe.confirmPayment).toHaveBeenCalledWith(expect.objectContaining({
        confirmParams: expect.objectContaining({ return_url: window.location.origin + "/ordina/checkout?tentativo=ordine-carta&ordine=1" }),
      })));
      cleanupDom();
      fake.reconcile.mockClear();
      window.history.replaceState(null, "", "/ordina/checkout#ritorno-ordine=ordine-carta");
      renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
      await domWaitFor(() => expect(fake.reconcile).toHaveBeenCalledWith("ordine-carta"));
      expect(fake.reconcile).not.toHaveBeenCalledWith("altro");
      expect(provider.stripe.confirmPayment).toHaveBeenCalledTimes(1);
    } finally { window.history.replaceState(null, "", "/"); }
  });

  it("una revoca del wallet conserva il carrello e non annuncia un ordine inviato", async () => {
    const fake = paymentFixture(false, true);
    const original = fake.checkout.getMockImplementation()!;
    fake.checkout.mockImplementation(async input => {
      const { order } = await original(input);
      return { order: { ...order, status: "cancelled", payment: "failed" } };
    });
    seedDraft(false);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    domFireEvent.click(await domScreen.findByRole("radio", { name: "Satispay" }, { timeout: 4000 }));
    const button = await domScreen.findByRole("button", { name: /Conferma e paga.*16,00/ });
    await domWaitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    domFireEvent.click(button);
    await domScreen.findByText(/Il pagamento non è riuscito/);
    expect(domScreen.queryByText(/Ordine inviato/)).toBeNull();
    expect(provider.stripe.confirmPayment).not.toHaveBeenCalled();
    expect(window.localStorage.getItem("pizzaos.individual-cart.v1")).toContain(cart.lines[0].productId);
  });

  it("conferma la carta con il clientSecret dell'unico ordine creato e riconcilia il pagamento", async () =>
  {
    const fake = paymentFixture(false);
    seedDraft(false);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    await domScreen.findByText(/3331234567/);
    domFireEvent.click(domScreen.getByRole("radio", { name: "Carta" }));
    await domScreen.findByRole("button", { name: /Conferma e paga.*16,00/ });
    await confirmProviderPayment();
    expect(provider.confirmCardPayment).toHaveBeenCalledWith(CLIENT_SECRET, expect.objectContaining({
      payment_method: expect.objectContaining({ card: provider.card })
    }));
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(fake.api.quote).toHaveBeenCalledTimes(2);
    expect(fake.checkout.mock.calls[0]?.[0]).toEqual(expect.objectContaining<Partial<IndividualCheckout>>({
      cart, method: "card", phone: PHONE, fingerprint: quote.fingerprint
    }));
    expect(fake.reconcile).toHaveBeenCalledWith("ordine-carta");
  });

  it.each(["ordine-carta", "assente"])("il link di pagamento vincola il tentativo a %s anche con un altro pendente", async id => {
    const fake = paymentFixture(true);
    const [order] = await fake.orders();
    const other = { ...store, id: "altra-sede", name: "Altra sede", checkoutCard: "acct_other" };
    fake.api.stores = async () => [other, store];
    fake.api.catalog = async () => other;
    fake.orders.mockResolvedValue([{ ...order, id: "altro", storeId: other.id }, order]);
    window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({
      version: 1, updatedAt: new Date().toISOString(), cart: { ...cart, storeId: other.id }
    }));
    window.history.replaceState(null, "", "/ordina/checkout#ordine-" + id);
    try {
      renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
      if (id === "assente") {
        await domScreen.findByRole("link", { name: "Segui l'ordine" });
        expect(domScreen.queryByRole("button", { name: /Riprendi pagamento|Completa pagamento/ })).toBeNull();
        expect(fake.reconcile).not.toHaveBeenCalled();
      } else {
        await domScreen.findByText(store.name);
        expect(domScreen.queryByText(other.name)).toBeNull();
        domFireEvent.click(await domScreen.findByRole("button", { name: /Completa pagamento esistente|Riprendi pagamento|Recupera pagamento/i }));
        await confirmProviderPayment();
        expect(fake.reconcile).toHaveBeenCalledWith("ordine-carta");
        expect(fake.reconcile).not.toHaveBeenCalledWith("altro");
        expect(window.localStorage.getItem("pizzaos.individual-cart.v1")).toContain(other.id);
      }
      expect(fake.checkout).not.toHaveBeenCalled();
    } finally { window.history.replaceState(null, "", "/"); }
  });

  it("non permette altri invii se la lettura del pagamento collegato fallisce", async () => {
    const fake = paymentFixture(true);
    fake.orders.mockRejectedValue(new Error("Lettura fallita"));
    seedDraft(false);
    window.history.replaceState(null, "", "/ordina/checkout#ordine-assente");
    try {
      renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
      await domScreen.findByRole("button", { name: "Riprova caricamento" });
      expect(domScreen.queryByRole("button", { name: /Riprendi|Conferma|Invia|Recupera/ })).toBeNull();
      expect(fake.checkout).not.toHaveBeenCalled();
    } finally { window.history.replaceState(null, "", "/"); }
  });

  it("recupera e paga l'ordine pendente anche a carrello vuoto senza creare un altro ordine", async () =>
  {
    const fake = paymentFixture(true);
    seedDraft(true);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    await domWaitFor(() => expect(fake.orders).toHaveBeenCalled());
    const recover = await domScreen.findByRole("button", { name: /Completa pagamento esistente|Riprendi pagamento|Recupera pagamento/i });
    domFireEvent.click(recover);
    await confirmProviderPayment();
    expect(provider.confirmCardPayment).toHaveBeenCalledWith(CLIENT_SECRET, expect.objectContaining({
      payment_method: expect.objectContaining({ card: provider.card })
    }));
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.reconcile).toHaveBeenCalledWith("ordine-carta");
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("mostra il successo al primo clic se la riconciliazione perde la risposta ma lo storico conferma il pagamento", async () => {
    const fake = paymentFixture(true);
    fake.orders.mockResolvedValueOnce([]);
    fake.reconcile.mockRejectedValueOnce(new TypeError("Connessione interrotta"));
    seedDraft(false);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    await domScreen.findByText(/3331234567/);
    domFireEvent.click(domScreen.getByRole("radio", { name: "Carta" }));
    await confirmProviderPayment();
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(provider.confirmCardPayment).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("pizzaos.individual-checkout.v1")).toBeNull();
    expect(domScreen.queryByRole("button", { name: /Recupera tentativo|Riprendi pagamento/ })).toBeNull();
  });

  it("conserva il tentativo se lo storico conferma soltanto un altro ordine", async () => {
    const fake = paymentFixture(true);
    const readOrders = fake.api.orders;
    fake.api.orders = vi.fn(async () => (await readOrders()).map(order => ({ ...order, id: "altro-ordine" })));
    vi.mocked(fake.api.orders).mockResolvedValueOnce([]);
    fake.reconcile.mockRejectedValueOnce(new TypeError("Connessione interrotta"));
    seedDraft(false);
    renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
    await domScreen.findByText(/3331234567/);
    domFireEvent.click(domScreen.getByRole("radio", { name: "Carta" }));
    await confirmProviderPayment();
    await domScreen.findByRole("button", { name: "Recupera tentativo ordine" });
    expect(domScreen.queryByRole("heading", { name: "Ordine inviato" })).toBeNull();
    expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(provider.confirmCardPayment).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("pizzaos.individual-checkout.v1")).toContain("ordine-carta");
  });
});
