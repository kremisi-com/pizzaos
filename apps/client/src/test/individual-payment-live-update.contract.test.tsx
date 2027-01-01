import { savedCustomerContact } from "./fixtures/saved-customer-contact";
import { act, type ReactNode } from "react";
import type { CardElementProps } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js/pure";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndividualApi, IndividualCart, IndividualCheckoutResult, IndividualOrder, IndividualQuote, IndividualStore, PromotionsApi } from "@pizzaos/domain";
import { cleanupDom as cleanup, renderDom as render, domScreen as screen, domFireEvent as fireEvent, domWaitFor as waitFor, domWithin } from "@pizzaos/testing";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { readCheckoutAttempt, readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering";
import { createCheckoutAttempt, writeCheckoutAttempt } from "../features/individual-ordering/checkout-attempt";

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
  it("smonta il checkout A se arriva un ordine B, anche con una risposta A tardiva", async () => {
    const { api } = fixture();
    const { view, fields } = await prepareFirstCheckout(api);
    const slow = deferred<IndividualOrder[]>();
    vi.mocked(api.orders).mockReturnValueOnce(slow.promise).mockResolvedValueOnce([{ ...order(), customerId: "B" }]);
    view.rerender(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" orderPoll={1} />);
    view.rerender(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" orderPoll={1} refreshVersion={1} />);
    await screen.findByRole("link", { name: "Accedi" });
    await act(async () => { slow.resolve([order()]); });
    expect(fields.isConnected).toBe(false);
    expect(screen.queryByText(/3331234567/)).toBeNull();
    expect(screen.queryByText(/same-individual-order/)).toBeNull();
    expectNoCardStorage();
  });

  it("rimuove l’errore transitorio del polling dopo il recupero a ordini invariati", async () => {
    const { api } = fixture();
    const { view, fields } = await prepareFirstCheckout(api);
    vi.mocked(api.orders).mockRejectedValueOnce(new Error("Errore lettura ordini"));
    view.rerender(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" orderPoll={1} />);
    await screen.findByText(/Riprova senza inviare un nuovo ordine/);
    view.rerender(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" orderPoll={2} />);
    await waitFor(() => expect(screen.queryByText(/Riprova senza inviare un nuovo ordine/)).toBeNull());
    expectOriginalFields(fields);
  });

  it("riprende sul conto del tentativo senza confermare con i campi del conto del preventivo", async () => {
    const { api, state } = fixture();
    const accountFromQuote = "acct_Preventivo";
    const accountFromAttempt = "acct_Tentativo";
    const key = "pk_test_attempt_scope";
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", key);
    vi.mocked(api.catalog).mockResolvedValue({ ...store, acceptingCards: true, checkoutCard: accountFromQuote });
    vi.mocked(api.stores).mockResolvedValue([{ ...store, acceptingCards: true, checkoutCard: accountFromQuote }]);
    const pending: IndividualCheckoutResult = {
      order: { ...order(), stripeAccount: accountFromAttempt }, stripeAccount: accountFromAttempt, clientSecret: secret,
    };
    vi.mocked(api.checkout).mockImplementation(async () => {
      state.orders = [pending.order];
      return pending;
    });
    vi.mocked(api.reconcile).mockImplementation(async () => {
      if (stripe.confirm.mock.calls.length === 0) return pending;
      const paid = { ...order("paid", 5), stripeAccount: accountFromAttempt };
      state.orders = [paid];
      return { order: paid };
    });

    const { fields } = await prepareFirstCheckout(api);
    expect(loadStripe).toHaveBeenCalledWith(key, { locale: "it", stripeAccount: accountFromQuote });
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga/ })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: /Conferma e paga/ }));
    await waitFor(() => expect(loadStripe).toHaveBeenCalledWith(key, { locale: "it", stripeAccount: accountFromAttempt }));
    await waitFor(() => expect(screen.getByLabelText("Carta compilata di prova")).not.toBe(fields));
    expect(stripe.confirm).not.toHaveBeenCalled();
    expect(instance(fields).active).toBe(false);

    const resumedFields = await fillCard();
    fireEvent.click(await screen.findByRole("button", { name: /Riprendi pagamento esistente|Completa pagamento esistente|Recupera pagamento/i }));
    await screen.findByRole("link", { name: "Segui l'ordine" });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(stripe.confirm).toHaveBeenCalledOnce();
    expect(stripe.confirm).toHaveBeenCalledWith(instance(resumedFields).id, secret, cardValue);
    expectNoCardStorage();
  });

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
    const { view, fields } = await prepareFirstCheckout(api);
    const changed = { ...quote, fingerprint: "changed-total", totalCents: 900, subtotalCents: 900 };
    vi.mocked(api.quote).mockResolvedValue(changed);
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga/ })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: /Conferma e paga/ }));
    await screen.findAllByText("Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.");
    const reads = vi.mocked(api.orders).mock.calls.length;
    view.rerender(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" orderPoll={1} />);
    await waitFor(() => expect(api.orders).toHaveBeenCalledTimes(reads + 1));
    expect(screen.getAllByText("Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.").length).toBeGreaterThan(0);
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

describe("risultati tardivi dopo uscita dalla schermata individuale", () => {
  it.each([false, true])("la risposta checkout dopo unmount conserva il tentativo e il draft corrente con sostituzione=%s", async replaceCurrent => {
    const { api } = fixture(); const creating = deferred<IndividualCheckoutResult>(); vi.mocked(api.checkout).mockReturnValue(creating.promise);
    const { view } = await prepareFirstCheckout(api);
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga/ })).toHaveProperty("disabled", false));
    fireEvent.click(screen.getByRole("button", { name: /Conferma e paga/ }));
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    const attemptKey = "pizzaos.individual-checkout.v1"; const draftKey = "pizzaos.individual-cart.v1";
    const originalMarker = localStorage.getItem(attemptKey); expect(originalMarker).not.toBeNull();
    expect(originalMarker).toContain(vi.mocked(api.checkout).mock.calls[0]![0].idempotencyKey);
    view.unmount();
    if (replaceCurrent) {
      const currentCart = { ...cart, notes: "Draft della nuova schermata", lines: [{ ...cart.lines[0]!, quantity: 3, notes: "Nota corrente" }] };
      localStorage.setItem(draftKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: currentCart }));
      const previous = JSON.parse(originalMarker ?? "{}") as Record<string, unknown>;
      localStorage.setItem(attemptKey, JSON.stringify({ ...previous, key: "current-screen-attempt" }));
    }
    const currentDraft = localStorage.getItem(draftKey); const currentMarker = localStorage.getItem(attemptKey);
    const reads = vi.mocked(api.orders).mock.calls.length;
    await act(async () => { creating.resolve({ order: order(), clientSecret: secret }); await creating.promise; });
    expect(stripe.confirm).not.toHaveBeenCalled(); expect(api.reconcile).not.toHaveBeenCalled(); expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(api.orders).toHaveBeenCalledTimes(reads); expect(localStorage.getItem(draftKey)).toBe(currentDraft); expect(localStorage.getItem(attemptKey)).toBe(currentMarker);
    expectNoCardStorage();
  });
});

describe("blocco contesto individuale propagato ai controlli locali", () => {
  it("disabilita Aggiungi nel dialog già aperto senza perdere quantità e riprende dopo il contesto valido", async () => {
    const { api } = fixture();
    const view = render(<IndividualOrderingScreen api={api} view="menu" contextReady={true} />);
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi Pizza" }));
    const dialog = screen.getByRole("dialog", { name: "Pizza" });
    fireEvent.click(screen.getByRole("button", { name: "Aumenta quantità Pizza" }));
    expect(screen.getByRole("status", { name: "Quantità Pizza" }).textContent).toBe("2");
    view.rerender(<IndividualOrderingScreen api={api} view="menu" contextReady={false} />);
    const add = screen.getByRole<HTMLButtonElement>("button", { name: "Aggiungi" });
    expect(add.matches(":disabled")).toBe(true); fireEvent.click(add);
    expect(screen.getByRole("dialog", { name: "Pizza" })).toBe(dialog);
    expect(screen.getByRole("status", { name: "Quantità Pizza" }).textContent).toBe("2");
    expect(JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "{}").cart?.lines ?? []).toEqual([]);
    view.rerender(<IndividualOrderingScreen api={api} view="menu" contextReady={true} />);
    expect(screen.getByRole("dialog", { name: "Pizza" })).toBe(dialog); expect(add.matches(":disabled")).toBe(false);
    fireEvent.click(add); expect(screen.queryByRole("dialog")).toBeNull();
    expect(JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "{}").cart.lines).toEqual([{ productId: "pizza", quantity: 2, optionIds: [], notes: "" }]);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("blocca coupon, modalità e note durante il recupero contesto senza perdere testo né rimontare Stripe", async () => {
    const { api } = fixture();
    const promotions: PromotionsApi = { configuration: vi.fn(), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn().mockResolvedValue({ storeId: store.id,
      program: { enabled: false, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 }, balancePoints: 0, heldPoints: 0, availablePoints: 0, movements: [] }) };
    writeIndividualDraft(localStorage, cart, new Date());
    const view = render(<IndividualOrderingScreen api={api} promotionsApi={promotions} contactApi={savedCustomerContact} view="checkout" contextReady={true} />);
    await screen.findByText(/3331234567/); fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    const fields = await fillCard(); const coupon = await screen.findByLabelText<HTMLInputElement>("Codici coupon");
    const note = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note per l'ordine" });
    fireEvent.change(coupon, { target: { value: " coupon in corso " } }); fireEvent.change(note, { target: { value: "Nota locale in corso" } });
    view.rerender(<IndividualOrderingScreen api={api} promotionsApi={promotions} contactApi={savedCustomerContact} view="checkout" contextReady={false} />);
    for (const control of [coupon, note, screen.getByRole("button", { name: "Applica coupon" }), screen.getByRole("radio", { name: "Ritiro in pizzeria" }), screen.getByRole("radio", { name: "Consegna a domicilio" })]) expect(control.matches(":disabled")).toBe(true);
    expect(coupon).toHaveProperty("value", " coupon in corso "); expect(note).toHaveProperty("value", "Nota locale in corso"); expectOriginalFields(fields);
    view.rerender(<IndividualOrderingScreen api={api} promotionsApi={promotions} contactApi={savedCustomerContact} view="checkout" contextReady={true} />);
    expect(screen.getByLabelText("Codici coupon")).toBe(coupon); expect(coupon.matches(":disabled")).toBe(false);
    expect(note.matches(":disabled")).toBe(false); expect(coupon).toHaveProperty("value", " coupon in corso "); expect(note).toHaveProperty("value", "Nota locale in corso");
    expectOriginalFields(fields); expect(api.checkout).not.toHaveBeenCalled(); expect(api.reconcile).not.toHaveBeenCalled(); expect(stripe.confirm).not.toHaveBeenCalled();
  });
});

describe("preventivo verificato durante refresh equivalente individuale", () => {
  it("mantiene l'importo durante quote differita e lo ritira con retry se la nuova verifica fallisce", async () => {
    const { api } = fixture(); const { view, fields } = await prepareFirstCheckout(api);
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga.*8,00/ })).toHaveProperty("disabled", false));
    let rejectRefresh!: (reason: unknown) => void;
    const refreshing = new Promise<IndividualQuote>((_resolve, reject) => { rejectRefresh = reject; });
    vi.mocked(api.quote).mockReturnValue(refreshing); const calls = vi.mocked(api.quote).mock.calls.length;
    view.rerender(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" refreshVersion={1} />);
    await waitFor(() => expect(vi.mocked(api.quote).mock.calls.length).toBeGreaterThan(calls));
    const labelWhilePending = screen.getByRole("button", { name: /Conferma e paga/ }).textContent;
    expectOriginalFields(fields);
    await act(async () => { rejectRefresh(Object.assign(new Error("Verifica temporaneamente indisponibile"), { code: "service_unavailable" })); await refreshing.catch(() => undefined); });
    expect(labelWhilePending).toMatch(/Conferma e paga.*8,00/);
    const confirm = screen.getByRole("button", { name: /Conferma e paga/ }); expect(confirm).toHaveProperty("disabled", true);
    expect(confirm.textContent).not.toMatch(/8,00/); expect(await screen.findByRole("button", { name: /Riprova/i })).toBeTruthy();
    expectOriginalFields(fields); expect(api.checkout).not.toHaveBeenCalled(); expect(stripe.confirm).not.toHaveBeenCalled();
  });
});

describe("checkout in contanti in due schede della stessa origine", () => {
  it.each([false, true])("riprende la consegna dopo ricarica senza cancellare un nuovo indirizzo (%s)", async changed => {
    const { api } = fixture();
    const address = { text: "Via del Pilota 7, Roma", latitude: 41.9, longitude: 12.5 };
    const delivery: IndividualCart = { ...cart, mode: "delivery", address };
    const input = { cart: delivery, fingerprint: quote.fingerprint, phone: "3331234567", method: "cash" as const, idempotencyKey: "delivery-retry" };
    writeIndividualDraft(localStorage, delivery);
    writeCheckoutAttempt(localStorage, createCheckoutAttempt("customer", input));
    expect(readIndividualDraft(localStorage)?.address).toBeUndefined();
    const next = { ...address, text: "Via del Pilota 9, Roma", coordinatesAt: Date.now() };
    if (changed) writeIndividualDraft(localStorage, { ...delivery, address: next });
    vi.mocked(api.checkout).mockResolvedValueOnce({ order: { ...order("paid"), cart: delivery, method: "cash", payment: "cash_due", providerIntentId: null } });
    render(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" />);
    fireEvent.click(await screen.findByRole("button", { name: "Recupera tentativo ordine" }));
    await screen.findByRole("heading", { name: "Ordine inviato" });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(api.checkout).toHaveBeenCalledWith(input);
    expect(readCheckoutAttempt(localStorage)).toBeNull();
    expect(readIndividualDraft(localStorage)?.lines).toEqual(changed ? delivery.lines : []);
    if (changed) expect(readIndividualDraft(localStorage)?.address).toEqual(next);
  });

  async function open(tabs = 1) {
    const { api } = fixture();
    const response = deferred<IndividualCheckoutResult>();
    vi.mocked(api.checkout).mockReturnValue(response.promise);
    writeIndividualDraft(localStorage, cart);
    const views = Array.from({ length: tabs }, () =>
      render(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" />));
    const buttons = await waitFor(() => {
      const submit = screen.getAllByRole("button", { name: "Conferma e invia ordine" });
      expect(submit).toHaveLength(tabs);
      for (const button of submit) expect(button).toHaveProperty("disabled", false);
      return submit;
    }, { timeout: 4000 });
    return { api, views, buttons, response };
  }

  async function setup(tabs = 1) {
    const { api, views, buttons, response } = await open(tabs);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.checkout).mock.calls[0][0];
    const complete = () => act(async () => {
      response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } });
    });
    return { api, views, buttons, input, complete };
  }

  it("una seconda scheda già aperta recupera il tentativo in corso senza generare un altro invio", async () => {
    const { api, views, buttons, input, complete } = await setup(2);
    await act(async () => { fireEvent.click(buttons[1]); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(readCheckoutAttempt(localStorage)?.key).toBe(input.idempotencyKey);
    const second = domWithin(views[1].container);
    const recover = await second.findByRole("button", { name: "Recupera tentativo ordine" });
    expect(recover).toHaveProperty("disabled", false);
    await complete();
    vi.mocked(api.orders).mockClear();
    await act(async () => { fireEvent.click(recover); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(api.orders).toHaveBeenCalled();
    expect(readCheckoutAttempt(localStorage)).toBeNull();
  });

  it("non reinvia la vecchia chiave rifiutata se un altro tentativo è già stato completato", async () => {
    const { api, views, buttons } = await open(2);
    let reject!: (error: Error) => void;
    vi.mocked(api.checkout).mockReturnValueOnce(new Promise((_, failure) => { reject = failure; }));
    await act(async () => { fireEvent.click(buttons[0]); });
    await act(async () => { fireEvent.click(buttons[1]); });
    const second = domWithin(views[1].container);
    const recover = await second.findByRole("button", { name: "Recupera tentativo ordine" });
    const old = vi.mocked(api.checkout).mock.calls[0][0];
    await act(async () => { reject(Object.assign(new Error("Sospeso"), { code: "ordering_suspended" })); });
    expect(readCheckoutAttempt(localStorage)).toBeNull();
    const first = domWithin(views[0].container);
    const submit = await first.findByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(submit).toHaveProperty("disabled", false));
    vi.mocked(api.checkout).mockResolvedValue({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } });
    await act(async () => { fireEvent.click(submit); });
    await first.findByRole("heading", { name: "Ordine inviato" });
    expect(vi.mocked(api.checkout).mock.calls[1][0].idempotencyKey).not.toBe(old.idempotencyKey);
    vi.mocked(api.orders).mockClear();
    await act(async () => { fireEvent.click(recover); });
    expect(api.checkout).toHaveBeenCalledTimes(2);
    expect(api.orders).toHaveBeenCalled();
    expect(second.queryByRole("heading", { name: "Ordine inviato" })).toBeNull();
  });

  it("blocca il carrello superato dopo la conferma in un'altra scheda senza marker residuo", async () => {
    const { api, buttons, complete } = await setup(2);
    await complete();
    expect(readCheckoutAttempt(localStorage)).toBeNull();
    await act(async () => { fireEvent.click(buttons[1]); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(readIndividualDraft(localStorage)?.lines).toEqual([]);
    expect((await screen.findByRole("alert")).textContent).toContain("Il carrello è stato modificato in un'altra scheda");
  });

  it("mantiene il tentativo in memoria se il salvataggio locale fallisce", async () => {
    const { api, buttons, response } = await open();
    const storage: Storage = Object.getPrototypeOf(localStorage);
    vi.spyOn(storage, "setItem").mockImplementation(() => { throw new DOMException("Quota", "QuotaExceededError"); });
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    await act(async () => { response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } }); });
    await screen.findByRole("heading", { name: "Ordine inviato" });
    expect(readCheckoutAttempt(localStorage)).toBeNull();
  });

  function installCheckoutLock() {
    let held: ReturnType<typeof deferred<void>> | null = null;
    const request = vi.fn(async (_key: string, options: LockOptions, claim: (lock: object | null) => Promise<void> | void) => {
      if (held && options.ifAvailable) return claim(null);
      while (held) await held.promise;
      const owner = deferred<void>();
      held = owner;
      try { await claim({}); } finally { held = null; owner.resolve(); }
    });
    vi.stubGlobal("navigator", Object.create(navigator, { locks: { value: { request } } }));
    return { request, locked: () => !!held };
  }

  it("non duplica una POST ancora in volo prima del rifiuto e della successiva riapertura", async () => {
    installCheckoutLock();
    const { api, views, buttons, response } = await open(2);
    let reject!: (error: Error) => void;
    vi.mocked(api.checkout).mockReturnValueOnce(new Promise((_, failure) => { reject = failure; }));
    await act(async () => { fireEvent.click(buttons[0]); });
    const old = vi.mocked(api.checkout).mock.calls[0][0];
    await act(async () => { fireEvent.click(buttons[1]); });
    const recover = await domWithin(views[1].container).findByRole("button", { name: "Recupera tentativo ordine" });
    await act(async () => { fireEvent.click(recover); });
    await act(async () => { reject(Object.assign(new Error("Sospeso"), { code: "ordering_suspended" })); });
    expect(readCheckoutAttempt(localStorage)).toBeNull();
    const first = domWithin(views[0].container);
    const submit = await first.findByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(submit).toHaveProperty("disabled", false));
    const success = { order: { ...order("paid"), method: "cash" as const, payment: "cash_due" as const, providerIntentId: null } };
    vi.mocked(api.checkout).mockResolvedValueOnce(success);
    await act(async () => { fireEvent.click(submit); });
    await first.findByRole("heading", { name: "Ordine inviato" });
    await act(async () => { response.resolve(success); });
    expect(api.checkout).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.checkout).mock.calls[1][0].idempotencyKey).not.toBe(old.idempotencyKey);
  });

  it.each(["chiusura", "risposta persa"])("consente la ripresa della stessa chiave dopo %s nella scheda iniziale", async end => {
    const { locked } = installCheckoutLock();
    const { api, views, buttons, response } = await open(2);
    let reject!: (error: Error) => void;
    vi.mocked(api.checkout).mockReturnValueOnce(new Promise((_, failure) => { reject = failure; }));
    await act(async () => { fireEvent.click(buttons[0]); });
    const original = vi.mocked(api.checkout).mock.calls[0][0];
    await act(async () => { fireEvent.click(buttons[1]); });
    const second = domWithin(views[1].container);
    const recover = await second.findByRole("button", { name: "Recupera tentativo ordine" });
    await act(async () => { fireEvent.click(recover); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(locked()).toBe(true);
    await act(async () => {
      if (end === "chiusura") views[0].unmount();
      else reject(new Error("Risposta persa"));
    });
    expect(locked()).toBe(false);
    await act(async () => { fireEvent.click(recover); });
    expect(api.checkout).toHaveBeenCalledTimes(2);
    expect(api.checkout).toHaveBeenLastCalledWith(original);
    expect(locked()).toBe(true);
    await act(async () => { response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } }); });
    await second.findByRole("heading", { name: "Ordine inviato" });
    expect(locked()).toBe(false);
  });

  async function openWithFullStorage(all = false) {
    const locks = installCheckoutLock();
    const checkout = await open(2);
    const storage: Storage = Object.getPrototypeOf(localStorage);
    const save = storage.setItem;
    vi.spyOn(storage, "setItem").mockImplementation(function(this: Storage, key, value) {
      if (all || key === "pizzaos.individual-checkout.v1") throw new DOMException("Quota", "QuotaExceededError");
      save.call(this, key, value);
    });
    return { ...checkout, ...locks };
  }

  it("a quota esaurita rimuove la bozza confermata e impedisce il secondo invio", async () => {
    const { api, views, buttons, response } = await openWithFullStorage(true);
    await act(async () => { fireEvent.click(buttons[0]); });
    const first = domWithin(views[0].container);
    const warning = first.queryByText(/Il browser non consente il salvataggio del tentativo/);
    await act(async () => { response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } }); });
    await first.findByRole("heading", { name: "Ordine inviato" });
    await act(async () => { fireEvent.click(buttons[1]); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(readIndividualDraft(localStorage)).toBeNull();
    expect(warning).not.toBeNull();
  });

  it("non accoda né invia una seconda richiesta se il salvataggio del marker supera la quota", async () => {
    const { api, views, buttons, response, request, locked } = await openWithFullStorage();
    await act(async () => { fireEvent.click(buttons[0]); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(readCheckoutAttempt(localStorage)).toBeNull();
    await act(async () => { fireEvent.click(buttons[1]); });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[1][1]).toMatchObject({ ifAvailable: true });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(locked()).toBe(true);
    await domWithin(views[1].container).findByRole("alert");
    await act(async () => { response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } }); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(locked()).toBe(false);
    await domWithin(views[0].container).findByRole("heading", { name: "Ordine inviato" });
    expect(readIndividualDraft(localStorage)?.lines).toEqual([]);
  });

  it.each(["recupero", "smontaggio"])("dopo un esito incerto senza spazio mantiene il lock fino al %s", async end => {
    const { api, views, buttons, response, locked } = await openWithFullStorage();
    vi.mocked(api.checkout).mockRejectedValueOnce(new Error("Risposta persa"));
    await act(async () => { fireEvent.click(buttons[0]); });
    const input = vi.mocked(api.checkout).mock.calls[0][0];
    const recover = await domWithin(views[0].container).findByRole("button", { name: "Recupera tentativo ordine" });
    await act(async () => { fireEvent.click(buttons[1]); });
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(locked()).toBe(true);
    if (end === "smontaggio") {
      await act(async () => { views[0].unmount(); });
    } else {
      await act(async () => { fireEvent.click(recover); });
      expect(api.checkout).toHaveBeenCalledTimes(2);
      expect(api.checkout).toHaveBeenLastCalledWith(input);
      await act(async () => { response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } }); });
      await domWithin(views[0].container).findByRole("heading", { name: "Ordine inviato" });
      expect(readIndividualDraft(localStorage)?.lines).toEqual([]);
    }
    expect(locked()).toBe(false);
  });

  it("una bozza in memoria non cancella la modifica salvata nel frattempo da un'altra scheda", async () => {
    const { api, buttons, response } = await open();
    const storage: Storage = Object.getPrototypeOf(localStorage);
    const saving = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new DOMException("Quota", "QuotaExceededError"); });
    fireEvent.change(screen.getByRole("textbox", { name: "Note per l'ordine" }), { target: { value: "Nota locale" } });
    await waitFor(() => expect(buttons[0]).toHaveProperty("disabled", false));
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.checkout).mock.calls[0][0].cart.notes).toBe("Nota locale");
    saving.mockRestore();
    const next = { ...cart, notes: "Nuova nota" };
    writeIndividualDraft(localStorage, next);
    await act(async () => { response.resolve({ order: { ...order("paid"), method: "cash", payment: "cash_due", providerIntentId: null } }); });
    await screen.findByRole("heading", { name: "Ordine inviato" });
    expect(readIndividualDraft(localStorage)).toEqual(next);
  });

  it.each(["cliente", "sede", "carrello di un'altra sede"])("senza marker controlla il contesto prima della conferma (%s)", async change => {
    const { api, buttons, response } = await open();
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    localStorage.removeItem("pizzaos.individual-checkout.v1");
    if (change === "carrello di un'altra sede") writeIndividualDraft(localStorage, { ...cart, storeId: "altra" });
    const result = { ...order("paid"), method: "cash" as const, payment: "cash_due" as const, providerIntentId: null };
    if (change === "cliente") result.customerId = "altro";
    if (change === "sede") result.storeId = "altra";
    await act(async () => { response.resolve({ order: result }); });
    expect(screen.queryByRole("heading", { name: "Ordine inviato" })).toBeNull();
    expect(readCheckoutAttempt(localStorage)).toBeNull();
  });

  it.each(["account", "sede", "unmount"])("ricontrolla %s mentre attende il lock", async change => {
    const gate = deferred<void>();
    const request = vi.fn(async (_key: string, _options: LockOptions, claim: (lock: object) => void) => { await gate.promise; claim({}); });
    vi.stubGlobal("navigator", Object.create(navigator, { locks: { value: { request } } }));
    const { api, views, buttons } = await open();
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    if (change === "unmount") views[0].unmount();
    if (change === "account") {
      const replacement = fixture().api;
      vi.mocked(replacement.session).mockResolvedValue({ actor: null, superadmin: false, storeIds: [] });
      views[0].rerender(<IndividualOrderingScreen api={replacement} contactApi={savedCustomerContact} view="checkout" />);
    }
    if (change === "sede") writeIndividualDraft(localStorage, { ...cart, storeId: "altra" });
    await act(async () => { gate.resolve(); });
    expect(api.checkout).not.toHaveBeenCalled();
    expect(readCheckoutAttempt(localStorage)).toBeNull();
  });

  it("la conferma tardiva non svuota il carrello modificato da un'altra scheda", async () => {
    const { complete } = await setup();
    const changed = { ...cart, lines: [{ ...cart.lines[0], quantity: 2 }] };
    writeIndividualDraft(localStorage, changed);
    await complete();
    expect(readIndividualDraft(localStorage)).toEqual(changed);
    expect(readCheckoutAttempt(localStorage)).toBeNull();
  });

  it("la conferma tardiva non sovrascrive né elimina il tentativo successivo", async () => {
    const { complete, input } = await setup();
    const next = createCheckoutAttempt("customer", { ...input, idempotencyKey: "successivo" });
    writeCheckoutAttempt(localStorage, next);
    await complete();
    expect(readCheckoutAttempt(localStorage)).toEqual(next);
    expect(readIndividualDraft(localStorage)).toEqual(cart);
  });

  it.each([2, 3])("ricontrolla il marker sotto lock prima di aggiornarlo o rimuoverlo (passaggio %i)", async step => {
    const gate = deferred<void>();
    let calls = 0;
    const request = vi.fn(async (_key: string, _options: LockOptions, claim: (lock: object) => boolean | void) => {
      if (++calls === step) await gate.promise;
      return claim({});
    });
    vi.stubGlobal("navigator", Object.create(navigator, { locks: { value: { request } } }));
    const { complete, input } = await setup();
    await complete();
    expect(request).toHaveBeenCalledTimes(step);
    expect(request.mock.calls[step - 1][1]).toMatchObject({ ifAvailable: false });
    const next = createCheckoutAttempt("customer", { ...input, idempotencyKey: "successivo" });
    writeCheckoutAttempt(localStorage, next);
    await act(async () => { gate.resolve(); });
    expect(readCheckoutAttempt(localStorage)).toEqual(next);
    expect(readIndividualDraft(localStorage)).toEqual(cart);
    expect(screen.queryByRole("heading", { name: "Ordine inviato" })).toBeNull();
    expect(screen.queryByText(/Ordine inviato. Il ristorante/)).toBeNull();
  });
});
