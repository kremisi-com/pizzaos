import { savedCustomerContact } from "./fixtures/saved-customer-contact";
import { act, type ReactNode } from "react";
import type { CardElementProps } from "@stripe/react-stripe-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndividualApi, IndividualCart, IndividualCheckoutResult, IndividualOrder, IndividualQuote, IndividualStore } from "@pizzaos/domain";
import { cleanupDom as cleanup, renderDom as render, domScreen as screen, domFireEvent as fireEvent, domWaitFor as waitFor } from "@pizzaos/testing";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { writeIndividualDraft } from "../features/individual-ordering";

type CardProbe = { id: number; value: string; active: boolean; unmount: () => void };
const stripe = vi.hoisted(() => ({
  nextId: 0,
  instances: [] as CardProbe[],
  confirm: vi.fn<(id: number, secret: string, value: string) => Promise<void>>(async () => {})
}));

vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => ({})) }));
vi.mock("@stripe/react-stripe-js", async () => {
  const React = await import("react");
  type Environment = {
    card: CardProbe | null;
    stripe: { confirmCardPayment: (secret: string, input: { payment_method: { card: CardProbe } }) => Promise<{ paymentIntent: { id: string; status: string } }> };
    elements: { getElement: () => CardProbe | null };
  };
  const Context = React.createContext<Environment | null>(null);
  function Elements({ children }: { children: ReactNode }) {
    const [environment] = React.useState(() => {
      const current: Environment = {
        card: null,
        elements: { getElement: () => current.card },
        stripe: { confirmCardPayment: async (secret, input) => {
          const card = input.payment_method.card;
          if (!card.active || card !== current.card) throw new Error("Original secure card fields are unavailable");
          await stripe.confirm(card.id, secret, card.value);
          if (!card.active || card !== current.card) throw new Error("Original secure card fields were unmounted during 3DS");
          return { paymentIntent: { id: "pi_individual", status: "succeeded" } };
        } }
      };
      return current;
    });
    return <Context.Provider value={environment}>{children}</Context.Provider>;
  }
  function CardElement({ onChange }: CardElementProps) {
    const environment = React.useContext(Context);
    if (!environment) throw new Error("Card fields require their own Elements environment");
    const [card] = React.useState(() => {
      const current: CardProbe = { id: ++stripe.nextId, value: "", active: false, unmount: vi.fn() };
      stripe.instances.push(current);
      return current;
    });
    const [value, setValue] = React.useState("");
    React.useEffect(() => {
      card.active = true;
      environment.card = card;
      return () => { card.active = false; card.unmount(); if (environment.card === card) environment.card = null; };
    }, [card, environment]);
    return <input aria-label="Carta compilata di prova" data-instance={card.id} value={value} onChange={event => {
      card.value = event.target.value;
      setValue(event.target.value);
      onChange?.({ elementType: "card", brand: "visa", empty: !event.target.value, complete: Boolean(event.target.value), error: undefined, value: { postalCode: "00100" } });
    }} />;
  }
  return { Elements, CardElement, useStripe: () => React.useContext(Context)?.stripe ?? null, useElements: () => React.useContext(Context)?.elements ?? null };
});

const cardValue = "carta compilata soltanto nell'istanza originale";
const secret = "pi_individual_secret_transient";
const store: IndividualStore = {
  id: "individual-card-store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true,
  ingredients: [], deliveryBands: [],
  products: [{ id: "pizza", name: "Pizza", description: "Pomodoro", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [{ id: "slot", startsAt: "2030-12-01T19:00:00.000Z", capacity: 20 }]
};
const cart: IndividualCart = { storeId: store.id, mode: "pickup", slotId: null, notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] };
const quote: IndividualQuote = {
  fingerprint: "individual-card-quote", subtotalCents: 800, deliveryCents: 0, totalCents: 800,
  slotId: "slot", slotStartsAt: "2030-12-01T19:00:00.000Z",
  lines: [{ productId: "pizza", name: "Pizza", quantity: 1, unitCents: 800, optionIds: [], notes: "" }]
};

function order(payment: IndividualOrder["payment"] = "requires_action", revision = 2): IndividualOrder {
  return {
    id: "same-individual-order", storeId: store.id, customerId: "customer", cart, quote,
    contact: { name: "Cliente", email: "customer@example.test", phone: "3331234567" },
    status: payment === "paid" ? "awaiting_acceptance" : "pending_payment", payment, method: "card", notes: "",
    createdAt: "2026-12-01T12:00:00.000Z", submittedAt: payment === "paid" ? "2026-12-01T12:00:01.000Z" : null,
    acceptanceDeadline: null, reservationExpiresAt: "2030-12-01T19:00:00.000Z", reservationReleased: false,
    unavailableProductIds: [], providerIntentId: "pi_individual", refundId: null, refundAttempt: 0, revision
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function fixture(existing = false) {
  const state = { orders: existing ? [order()] : [] };
  const unexpected = async (): Promise<never> => { throw new Error("Unexpected public individual port call"); };
  const api: IndividualApi = {
    session: vi.fn(async () => ({ actor: { id: "customer", name: "Cliente", email: "customer@example.test" }, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => [structuredClone(store)]), catalog: vi.fn(async () => structuredClone(store)),
    quote: vi.fn(async () => structuredClone(quote)),
    checkout: vi.fn(async () => ({ order: order(), clientSecret: secret })),
    orders: vi.fn(async () => structuredClone(state.orders)),
    reconcile: vi.fn(async () => ({ order: order("paid", 5) })),
    action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected,
  };
  return { api, state };
}

async function fillCard() {
  const fields = await screen.findByLabelText("Carta compilata di prova");
  fireEvent.change(fields, { target: { value: cardValue } });
  return fields;
}

function instance(fields: HTMLElement) {
  const current = stripe.instances.find(candidate => String(candidate.id) === fields.getAttribute("data-instance"));
  if (!current) throw new Error("Secure card instance was not mounted");
  return current;
}

function expectOriginalFields(fields: HTMLElement) {
  expect(screen.getByLabelText("Carta compilata di prova")).toBe(fields);
  expect(fields).toHaveProperty("value", cardValue);
  expect(instance(fields).active).toBe(true);
  expect(instance(fields).unmount).not.toHaveBeenCalled();
}

function expectNoCardStorage() {
  const values = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.getItem(window.localStorage.key(index) ?? ""));
  expect(JSON.stringify(values)).not.toContain(cardValue);
  expect(JSON.stringify(values)).not.toContain(secret);
}

async function prepareFirstCheckout(api: IndividualApi) {
  writeIndividualDraft(window.localStorage, cart, new Date());
  const view = render(<IndividualOrderingScreen contactApi={savedCustomerContact} api={api} view="checkout" />);
  await screen.findByText(/3331234567/);
  fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
  await screen.findByRole("region", { name: "Riepilogo da confermare" });
  const fields = await fillCard();
  await waitFor(() => expect(api.orders).toHaveBeenCalled());
  return { view, fields };
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_independent_live_update");
});
afterEach(() => {
  cleanup();
  stripe.instances.length = 0;
  stripe.nextId = 0;
  stripe.confirm.mockReset().mockImplementation(async () => {});
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("conferma carta individuale con rilettura concorrente", () => {
  it.each(["processing", "requires_action"] as const)("conferma una sola volta i campi compilati se orders espone %s prima della risposta checkout", async payment => {
    const { api } = fixture();
    const creating = deferred<IndividualCheckoutResult>();
    const reading = deferred<IndividualOrder[]>();
    const confirming = deferred<void>();
    vi.mocked(api.checkout).mockReturnValue(creating.promise);
    stripe.confirm.mockReturnValue(confirming.promise);
    const { view, fields } = await prepareFirstCheckout(api);
    const readsBefore = vi.mocked(api.orders).mock.calls.length;
    vi.mocked(api.orders).mockReturnValueOnce(reading.promise);
    view.rerender(<IndividualOrderingScreen contactApi={savedCustomerContact} api={api} view="checkout" refreshVersion={1} />);
    await waitFor(() => expect(api.orders).toHaveBeenCalledTimes(readsBefore + 1));
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga/ })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: /Conferma e paga/ }));
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    await act(async () => { reading.resolve([order(payment)]); await reading.promise; });
    expect(stripe.confirm).not.toHaveBeenCalled();
    expectNoCardStorage();
    await act(async () => { creating.resolve({ order: order("requires_action", 3), clientSecret: secret }); await creating.promise; });
    expectOriginalFields(fields);
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith(instance(fields).id, secret, cardValue));
    expectOriginalFields(fields);
    expect(api.reconcile).not.toHaveBeenCalled();
    await act(async () => { confirming.resolve(); await confirming.promise; });
    await screen.findByRole("link", { name: "Segui l'ordine" });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(api.reconcile).toHaveBeenCalledWith("same-individual-order");
    expect(stripe.confirm).toHaveBeenCalledTimes(1);
    expectNoCardStorage();
  });

  it("conserva i dati carta se il controllo finale cambia il totale e richiede una nuova conferma", async () => {
    const { api } = fixture();
    const { fields } = await prepareFirstCheckout(api);
    const changed = { ...quote, fingerprint: "changed-total", totalCents: 900, subtotalCents: 900 };
    vi.mocked(api.quote).mockResolvedValue(changed);
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga/ })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: /Conferma e paga/ }));
    await screen.findAllByText("Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.");
    expect(api.checkout).not.toHaveBeenCalled(); expect(stripe.confirm).not.toHaveBeenCalled();
    expectOriginalFields(fields); expectNoCardStorage();
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga.*9,00/ })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: /Conferma e paga.*9,00/ }));
    await screen.findByRole("link", { name: "Segui l'ordine" });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(stripe.confirm).toHaveBeenCalledWith(instance(fields).id, secret, cardValue);
    expectNoCardStorage();
  });

  it("recupera lo stesso pagamento senza nuovo checkout e conserva i campi durante processing concorrente e 3DS", async () => {
    const { api } = fixture(true);
    const recovering = deferred<IndividualCheckoutResult>();
    const reading = deferred<IndividualOrder[]>();
    const confirming = deferred<void>();
    vi.mocked(api.reconcile).mockReturnValueOnce(recovering.promise);
    stripe.confirm.mockReturnValue(confirming.promise);
    writeIndividualDraft(window.localStorage, { ...cart, lines: [] }, new Date());
    const view = render(<IndividualOrderingScreen contactApi={savedCustomerContact} api={api} view="checkout" />);
    const fields = await fillCard();
    await waitFor(() => expect(api.orders).toHaveBeenCalled());
    const readsBefore = vi.mocked(api.orders).mock.calls.length;
    vi.mocked(api.orders).mockReturnValueOnce(reading.promise);
    view.rerender(<IndividualOrderingScreen contactApi={savedCustomerContact} api={api} view="checkout" refreshVersion={1} />);
    await waitFor(() => expect(api.orders).toHaveBeenCalledTimes(readsBefore + 1));
    fireEvent.click(await screen.findByRole("button", { name: /Riprendi pagamento esistente|Completa pagamento esistente|Recupera pagamento/i }));
    await waitFor(() => expect(api.reconcile).toHaveBeenCalledWith("same-individual-order"));
    await act(async () => { recovering.resolve({ order: order("requires_action", 3), clientSecret: secret }); await recovering.promise; });
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith(instance(fields).id, secret, cardValue));
    expectOriginalFields(fields);
    await act(async () => { reading.resolve([order("processing", 4)]); await reading.promise; });
    expectOriginalFields(fields);
    expect(api.checkout).not.toHaveBeenCalled();
    await act(async () => { confirming.resolve(); await confirming.promise; });
    await screen.findByRole("link", { name: "Segui l'ordine" });
    expect(api.checkout).not.toHaveBeenCalled();
    expect(api.reconcile).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(api.reconcile).mock.calls) expect(call).toEqual(["same-individual-order"]);
    expect(stripe.confirm).toHaveBeenCalledTimes(1);
    expectNoCardStorage();
  });
});
