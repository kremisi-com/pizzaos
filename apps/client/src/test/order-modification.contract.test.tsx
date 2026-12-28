import { act, type ReactNode } from "react";
import type { CardElementProps } from "@stripe/react-stripe-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndividualAdditionQuote, IndividualApi, IndividualCart, IndividualCheckoutResult, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { cleanupDom as cleanup, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, domWithin as within, renderDom as render } from "@pizzaos/testing";
import {
  beginOrderModification, endOrderModification, OrderModificationScreen, readOrderModification,
  writeIndividualDraft, writeOrderModification, type OrderModificationDraft
} from "../features/individual-ordering";

type CardProbe = { id: number; value: string; active: boolean; unmount: () => void };
const stripe = vi.hoisted(() => ({
  nextId: 0, instances: [] as CardProbe[],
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
        card: null, elements: { getElement: () => current.card },
        stripe: { confirmCardPayment: async (secret, input) => {
          const card = input.payment_method.card;
          if (!card.active || card !== current.card) throw new Error("Campi carta originali non disponibili");
          await stripe.confirm(card.id, secret, card.value);
          if (!card.active || card !== current.card) throw new Error("Campi carta smontati durante 3DS");
          return { paymentIntent: { id: "pi_addition", status: "succeeded" } };
        } }
      };
      return current;
    });
    return <Context.Provider value={environment}>{children}</Context.Provider>;
  }
  function CardElement({ onChange }: CardElementProps) {
    const environment = React.useContext(Context);
    if (!environment) throw new Error("Campi carta senza Elements");
    const [card] = React.useState(() => {
      const current: CardProbe = { id: ++stripe.nextId, value: "", active: false, unmount: vi.fn() };
      stripe.instances.push(current); return current;
    });
    const [value, setValue] = React.useState("");
    React.useEffect(() => {
      card.active = true; environment.card = card;
      return () => { card.active = false; card.unmount(); if (environment.card === card) environment.card = null; };
    }, [card, environment]);
    return <input aria-label="Carta aggiunta compilata di prova" data-instance={card.id} value={value} onChange={event => {
      card.value = event.target.value; setValue(event.target.value);
      onChange?.({ elementType: "card", brand: "visa", empty: !event.target.value, complete: Boolean(event.target.value), error: undefined, value: { postalCode: "00100" } });
    }} />;
  }
  return { Elements, CardElement, useStripe: () => React.useContext(Context)?.stripe ?? null, useElements: () => React.useContext(Context)?.elements ?? null };
});

const standardKey = "pizzaos.individual-cart.v1";
const modificationKey = "pizzaos.order-modification.v1";
const sevenDays = 7 * 24 * 60 * 60 * 1000;
const standard: IndividualCart = { storeId: "sede", mode: "pickup", slotId: null, notes: "Nota standard",
  lines: [{ productId: "altra", quantity: 3, optionIds: ["extra"], notes: "Nota conservata", selections: [{ optionId: "extra", quantity: 2 }] }] };
const additions: IndividualCart["lines"] = [{ productId: "bibita", quantity: 2, optionIds: [], notes: "Senza ghiaccio" }];
const store: IndividualStore = {
  id: "sede", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], deliveryBands: [],
  slots: [{ id: "slot", startsAt: "2030-12-01T19:00:00.000Z", capacity: 20 }],
  products: [
    { id: "pizza", name: "Nome corrente pizza", description: "", priceCents: 1500, available: true, allergens: [], ingredients: {}, options: [] },
    { id: "bibita", name: "Bibita", description: "", priceCents: 300, available: true, allergens: [], ingredients: {}, options: [] },
    { id: "interno", name: "Componente riservato", description: "", priceCents: 100, available: true, standaloneAvailable: false, allergens: [], ingredients: {}, options: [] }
  ]
};

function order(overrides: Partial<IndividualOrder> = {}): IndividualOrder {
  return {
    id: "ordine", storeId: store.id, customerId: "cliente",
    cart: { storeId: store.id, mode: "pickup", slotId: "slot", notes: "Nota ordine", lines: [{ productId: "pizza", quantity: 2, optionIds: [], notes: "Nota acquistata" }] },
    quote: { fingerprint: "acquistato", subtotalCents: 1600, deliveryCents: 0, totalCents: 1600,
      slotId: "slot", slotStartsAt: "2030-12-01T19:00:00.000Z",
      lines: [{ productId: "pizza", name: "Pizza acquistata", quantity: 2, unitCents: 800, optionIds: [], notes: "Nota acquistata" }] },
    contact: { name: "Cliente", email: "cliente@example.test", phone: "3331234567" },
    status: "awaiting_acceptance", payment: "cash_due", method: "cash", notes: "Nota ordine",
    createdAt: "2026-12-02T12:00:00.000Z", submittedAt: "2026-12-02T12:00:00.000Z", acceptanceDeadline: null,
    reservationExpiresAt: null, reservationReleased: false, unavailableProductIds: [], providerIntentId: null,
    refundId: null, refundAttempt: 0, revision: 1, ...overrides
  };
}

function fixture() {
  const state = { orders: [order()], customerId: "cliente" };
  const quote: IndividualAdditionQuote = { fingerprint: "delta-verificato", deltaCents: 600,
    quote: { ...order().quote, fingerprint: "nuovo-totale", subtotalCents: 2200, totalCents: 2200,
      lines: [...order().quote.lines, { productId: "bibita", name: "Bibita", quantity: 2, unitCents: 300, optionIds: [], notes: "Senza ghiaccio" }] } };
  const unexpected = async (): Promise<never> => { throw new Error("Port non previsto dal contratto modifica ordine"); };
  const api: IndividualApi = {
    session: vi.fn(async () => ({ actor: { id: state.customerId, name: "Cliente", email: "cliente@example.test" }, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => [structuredClone(store)]), catalog: vi.fn(async () => structuredClone(store)),
    orders: vi.fn(async () => structuredClone(state.orders)),
    quote: vi.fn(unexpected), checkout: vi.fn(unexpected), reconcile: vi.fn(unexpected), action: vi.fn(unexpected), notes: vi.fn(unexpected),
    additionQuote: vi.fn(async () => structuredClone(quote)),
    additions: vi.fn(async () => ({ order: order({ quote: quote.quote, revision: 2, additions: [{
      id: "aggiunta-applicata", lines: additions, quote: quote.quote, deltaCents: 600, method: "cash", payment: "cash_due", applied: true,
      providerIntentId: null, refundId: null, refundAttempt: 0, reservationExpiresAt: null, reservationReleased: false,
      createdAt: new Date().toISOString()
    }] }) })),
    saveStore: vi.fn(unexpected), invite: vi.fn(unexpected)
  };
  return { api, state, quote };
}

function seed(lines = additions) {
  const raw = ` { "version": 1, "updatedAt": "${new Date().toISOString()}", "cart": ${JSON.stringify(standard)} } `;
  window.localStorage.setItem(standardKey, raw);
  const initial = beginOrderModification(window.localStorage, order());
  const draft: OrderModificationDraft = { ...initial, cart: { ...initial.cart, lines: structuredClone(lines) } };
  writeOrderModification(window.localStorage, draft);
  const saved = readOrderModification(window.localStorage);
  if (!saved) throw new Error("Il draft appena salvato deve essere leggibile");
  return { draft: saved, raw };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}

function unusable(button: HTMLElement | null) { return button === null || (button as HTMLButtonElement).disabled; }
async function verifyQuote(confirmName = /Conferma aggiunta .* in contanti/) {
  const button = await screen.findByRole("button", { name: confirmName });
  await waitFor(() => expect(button).toHaveProperty("disabled", false));
  return button;
}

beforeEach(() => { cleanup(); window.localStorage.clear(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => {
  cleanup(); stripe.instances.length = 0; stripe.nextId = 0;
  stripe.confirm.mockReset().mockImplementation(async () => {});
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); window.localStorage.clear();
});

describe("persistenza pubblica della composizione aggiunte", () => {
  it("preserva byte esatti e personalizzazioni del carrello standard entrando, modificando e uscendo", () => {
    const { draft, raw } = seed();
    expect(draft.cart.lines).toEqual(additions);
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    writeOrderModification(window.localStorage, { ...draft, cart: { ...draft.cart, lines: [{ ...additions[0], quantity: 4 }] } });
    expect(readOrderModification(window.localStorage)?.cart.lines[0].quantity).toBe(4);
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    endOrderModification(window.localStorage, draft.id);
    expect(readOrderModification(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it.each(["awaiting_acceptance", "awaiting_customer", "accepted"] as const)("inizia vuoto nello stato %s senza convertire prodotti già comprati o standard in aggiunte", status => {
    window.localStorage.setItem(standardKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: standard }));
    const draft = beginOrderModification(window.localStorage, order({ status }));
    expect(draft).toMatchObject({ version: 1, orderId: "ordine", customerId: "cliente", cart: { storeId: "sede", lines: [] } });
    expect(draft.id).toEqual(expect.any(String));
  });

  it("la lettura non rinnova il TTL e scade inclusivamente dopo sette giorni", () => {
    const { draft } = seed();
    const raw = window.localStorage.getItem(modificationKey);
    const origin = new Date(draft.updatedAt).getTime();
    expect(readOrderModification(window.localStorage, new Date(origin + sevenDays - 1))).toEqual(draft);
    expect(window.localStorage.getItem(modificationKey)).toBe(raw);
    expect(readOrderModification(window.localStorage, new Date(origin + sevenDays))).toBeNull();
    expect(window.localStorage.getItem(modificationKey)).toBeNull();
  });

  it.each(["{", "null", JSON.stringify({ version: 2 }), JSON.stringify({ version: 1, id: "x", orderId: "ordine", customerId: "cliente", updatedAt: "non-data", cart: standard })])("elimina un draft malformato senza toccare quello standard: %s", value => {
    const { raw } = seed();
    window.localStorage.setItem(modificationKey, value);
    expect(readOrderModification(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(modificationKey)).toBeNull();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it("copiando il draft scarta snapshot, contatti e segreti estranei alla composizione", () => {
    const { draft } = seed();
    const untrusted = { ...draft, order: order(), clientSecret: "segreto-da-escludere", credential: "credenziale", cart: { ...draft.cart, contact: order().contact, payment: { number: "4242424242424242" } } };
    writeOrderModification(window.localStorage, untrusted);
    expect(JSON.parse(window.localStorage.getItem(modificationKey)!)).toEqual({ ...draft, updatedAt: expect.any(String) });
  });

  it("una scheda superata non ricrea una composizione cancellata e non cancella la sostituta", () => {
    const { draft, raw } = seed();
    endOrderModification(window.localStorage, draft.id);
    try { writeOrderModification(window.localStorage, draft); } catch { /* Il contratto consente rifiuto esplicito o no-op. */ }
    expect(readOrderModification(window.localStorage)).toBeNull();
    const replacement = beginOrderModification(window.localStorage, order({ id: "secondo" }));
    try { writeOrderModification(window.localStorage, draft); } catch { /* Stessa garanzia per una modifica sostituita. */ }
    endOrderModification(window.localStorage, draft.id);
    expect(readOrderModification(window.localStorage)).toEqual(replacement);
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it("rifiuta il passaggio a un altro ordine mentre una composizione è attiva", () => {
    const { draft } = seed();
    try { beginOrderModification(window.localStorage, order({ id: "altro" })); } catch { /* Rifiuto consentito dal contratto. */ }
    expect(readOrderModification(window.localStorage)).toEqual(draft);
  });

  it("una scrittura standard superata non sovrascrive il carrello originale durante la modifica", () => {
    const { raw } = seed();
    try { writeIndividualDraft(window.localStorage, { ...standard, lines: [] }, new Date()); } catch { /* Deve restare preservato. */ }
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });
});

describe("schermata pubblica modifica ordine", () => {
  it("mostra subito le aggiunte e le note e verifica automaticamente senza spostare il focus", async () => {
    const { api, quote } = fixture(); const { draft } = seed();
    const reading = deferred<IndividualAdditionQuote>();
    vi.mocked(api.additionQuote!).mockReturnValueOnce(reading.promise);
    render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={vi.fn()} />);
    const summary = await screen.findByRole("region", { name: "Riepilogo da confermare" });
    expect(within(summary).getByText("2 × Bibita")).toBeTruthy();
    expect(within(summary).getByText("Senza ghiaccio")).toBeTruthy();
    expect(within(summary).queryByText(/Pizza acquistata/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Verifica totale aggiunta" })).toBeNull();
    const back = screen.getByRole("link", { name: /← Carrello/ });
    back.focus();
    expect(screen.getByRole("button", { name: /Conferma aggiunta/ })).toHaveProperty("disabled", true);
    await act(async () => { reading.resolve(quote); await reading.promise; });
    await verifyQuote();
    expect(document.activeElement).toBe(back);
    expect(api.additionQuote).toHaveBeenCalledTimes(1);
    expect(api.additions).not.toHaveBeenCalled();
  });

  it("un errore di verifica conserva il riepilogo e Riprova aggiorna il totale senza inviare aggiunte", async () => {
    const { api } = fixture(); const { draft } = seed();
    vi.mocked(api.additionQuote!).mockRejectedValueOnce(new Error("Verifica non disponibile"));
    render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={vi.fn()} />);
    await screen.findByText("Verifica non disponibile");
    expect(screen.getByText("2 × Bibita")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Conferma aggiunta/ })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
    await verifyQuote();
    expect(api.additionQuote).toHaveBeenCalledTimes(2);
    expect(api.additions).not.toHaveBeenCalled();
  });
  it("presenta snapshot acquistati in sola lettura e controlli solo per le righe nuove", async () => {
    const { api } = fixture(); const { draft, raw } = seed();
    render(<OrderModificationScreen api={api} draft={draft} view="cart" onExit={vi.fn()} />);
    await screen.findByText(/Pizza acquistata/);
    expect(screen.getAllByText(/16,00/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /(?:Aumenta|Diminuisci|Rimuovi).*Pizza acquistata/ })).toBeNull();
    expect(screen.queryByLabelText("Note per Pizza acquistata")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Aumenta quantità Bibita" }));
    await waitFor(() => expect(readOrderModification(window.localStorage)?.cart.lines[0].quantity).toBe(3));
    fireEvent.change(screen.getByLabelText("Note per Bibita"), { target: { value: "Nota nuova" } });
    await waitFor(() => expect(readOrderModification(window.localStorage)?.cart.lines[0].notes).toBe("Nota nuova"));
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("annulla soltanto la composizione e non chiama action, additions, checkout o reconcile", async () => {
    const { api } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    render(<OrderModificationScreen api={api} draft={draft} view="cart" onExit={onExit} />);
    fireEvent.click(await screen.findByRole("button", { name: "Annulla modifica ordine" }));
    expect(onExit).toHaveBeenCalledWith();
    expect(readOrderModification(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    for (const port of [api.action, api.additions, api.checkout, api.reconcile]) expect(port).not.toHaveBeenCalled();
  });

  it("menu e reload conservano solo le nuove righe ed escludono prodotti riservati alle composizioni", async () => {
    const { api } = fixture(); const { draft } = seed([]);
    const page = render(<OrderModificationScreen api={api} draft={draft} view="menu" onExit={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi Bibita" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /aggiungi/i }));
    await waitFor(() => expect(readOrderModification(window.localStorage)?.cart.lines).toHaveLength(1));
    expect(screen.queryByRole("button", { name: "Aggiungi Componente riservato" })).toBeNull();
    page.unmount();
    const saved = readOrderModification(window.localStorage);
    if (!saved) throw new Error("Composizione non salvata");
    render(<OrderModificationScreen api={api} draft={saved} view="cart" onExit={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Aumenta quantità Bibita" })).toBeTruthy();
    expect(saved.cart.lines.map(line => line.productId)).toEqual(["bibita"]);
  });

  it("verifica e invia soltanto il delta con fingerprint e idempotenza, preservando il carrello standard al successo", async () => {
    const { api } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} />);
    const confirm = await verifyQuote();
    expect(api.additionQuote).toHaveBeenCalledWith("ordine", additions);
    expect(screen.getAllByText("Da aggiungere").length).toBeGreaterThan(0);
    expect(screen.getByText("Nuovo totale ordine")).toBeTruthy();
    expect(screen.getAllByText(/6,00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/22,00/).length).toBeGreaterThan(0);
    fireEvent.click(confirm);
    await waitFor(() => expect(api.additions).toHaveBeenCalledWith("ordine", { lines: additions, fingerprint: "delta-verificato", idempotencyKey: expect.any(String) }));
    await waitFor(() => expect(onExit).toHaveBeenCalledWith("ordine"));
    expect(readOrderModification(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    expect(api.quote).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("un rifiuto del servizio conserva le nuove scelte senza dichiarare successo", async () => {
    const { api } = fixture(); const { draft } = seed(); const onExit = vi.fn();
    vi.mocked(api.additions!).mockRejectedValueOnce(new Error("Disponibilità cambiata"));
    render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} />);
    fireEvent.click(await verifyQuote());
    await screen.findByText(/Disponibilità cambiata/);
    expect(readOrderModification(window.localStorage)?.cart.lines).toEqual(additions);
    expect(onExit).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("dopo risposta additions persa e reload ritenta lo stesso payload e chiave anche con draft modificato", async () => {
    const { api } = fixture(); const { draft, raw } = seed();
    const response = deferred<void>();
    vi.mocked(api.additions!).mockImplementationOnce(async () => {
      await response.promise;
      throw new Error("Risposta additions persa");
    });
    const first = render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={vi.fn()} />);
    const cashNotice = "L’esito dell’aggiunta è da verificare. Recuperalo prima di riprovare.";
    fireEvent.click(await verifyQuote());
    expect(api.additions).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Conferma aggiunta .*in contanti/ })).toHaveProperty("disabled", true);
    expect(screen.queryByText(cashNotice)).toBeNull();
    expect(screen.queryByRole("button", { name: "Recupera esito aggiunta" })).toBeNull();
    response.resolve();
    await screen.findByText(/Risposta additions persa/);
    expect(screen.getByText(cashNotice)).toBeTruthy();
    expect(screen.queryByText(/finché il pagamento non sarà confermato/)).toBeNull();
    expect(readOrderModification(window.localStorage)?.cart.lines).toEqual(additions);
    const originalCall = structuredClone(vi.mocked(api.additions!).mock.calls[0]);
    expect(originalCall).toEqual(["ordine", { lines: additions, fingerprint: "delta-verificato", idempotencyKey: expect.any(String) }]);
    expect(originalCall[1].idempotencyKey.length).toBeGreaterThan(0);
    first.unmount();
    const changed: OrderModificationDraft = { ...draft, cart: { ...draft.cart, lines: [{ ...additions[0], quantity: 3, notes: "Modifica successiva" }] } };
    const cart = render(<OrderModificationScreen api={api} draft={draft} view="cart" onExit={vi.fn()} />);
    const link = await screen.findByRole("link", { name: "Recupera esito aggiunta" });
    expect(link.getAttribute("href")).toBe("/ordina/checkout");
    expect(screen.getByText(cashNotice)).toBeTruthy();
    cart.unmount();
    writeOrderModification(window.localStorage, changed);
    const saved = readOrderModification(window.localStorage);
    if (!saved) throw new Error("Il nuovo draft deve sopravvivere al reload");
    const onRecovered = vi.fn();
    render(<OrderModificationScreen api={api} draft={saved} view="checkout" onExit={onRecovered} />);
    const recover = await screen.findByRole("button", { name: "Recupera esito aggiunta" });
    expect(screen.getByText(cashNotice)).toBeTruthy();
    await waitFor(() => expect(recover).toHaveProperty("disabled", false));
    fireEvent.click(recover);
    await waitFor(() => expect(api.additions).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.additions!).mock.calls[1]).toEqual(originalCall);
    await waitFor(() => expect(onRecovered).toHaveBeenCalledWith("ordine"));
    expect(api.additionQuote).toHaveBeenCalledTimes(1);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it("conserva i campi carta originali durante pending concorrente, refresh e 3DS e conferma una sola volta", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_addition_contract");
    const { api, state, quote } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    state.orders = [order({ method: "card", payment: "paid" })];
    const pending: NonNullable<IndividualOrder["additions"]>[number] = {
      id: "aggiunta-carta", lines: additions, quote: quote.quote, deltaCents: 600, method: "card", payment: "requires_action", applied: false,
      providerIntentId: "pi_addition", refundId: null, refundAttempt: 0, reservationExpiresAt: null, reservationReleased: false,
      createdAt: new Date().toISOString()
    };
    const creating = deferred<IndividualCheckoutResult>();
    const confirming = deferred<void>();
    const reading = deferred<IndividualOrder[]>();
    vi.mocked(api.additions!).mockReturnValueOnce(creating.promise);
    stripe.confirm.mockReturnValueOnce(confirming.promise);
    vi.mocked(api.reconcile).mockResolvedValue({ order: order({ method: "card", payment: "paid", quote: quote.quote,
      additions: [{ ...pending, payment: "paid", applied: true }], revision: 5 }) });
    const page = render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={0} />);
    const confirm = await verifyQuote(/Conferma e paga aggiunta/);
    const fields = await screen.findByLabelText("Carta aggiunta compilata di prova");
    const cardValue = "carta soltanto nei campi sicuri originali";
    const secret = "pi_addition_secret_transient";
    fireEvent.change(fields, { target: { value: cardValue } });
    const card = stripe.instances.find(candidate => String(candidate.id) === fields.getAttribute("data-instance"));
    if (!card) throw new Error("Campi carta non montati");
    const expectOriginalFields = () => {
      expect(screen.getByLabelText("Carta aggiunta compilata di prova")).toBe(fields);
      expect(fields).toHaveProperty("value", cardValue);
      expect(card.active).toBe(true); expect(card.unmount).not.toHaveBeenCalled();
      const stored = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.getItem(window.localStorage.key(index) ?? ""));
      expect(JSON.stringify(stored)).not.toContain(cardValue);
      expect(JSON.stringify(stored)).not.toContain(secret);
    };
    fireEvent.click(confirm);
    await waitFor(() => expect(api.additions).toHaveBeenCalledTimes(1));
    const reads = vi.mocked(api.orders).mock.calls.length;
    vi.mocked(api.orders).mockReturnValueOnce(reading.promise);
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={1} />);
    await waitFor(() => expect(vi.mocked(api.orders).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => { reading.resolve([order({ method: "card", payment: "paid", additions: [{ ...pending, payment: "processing" }], revision: 2 })]); await reading.promise; });
    expectOriginalFields();
    expect(stripe.confirm).not.toHaveBeenCalled();
    await act(async () => { creating.resolve({ order: order({ method: "card", payment: "paid", additions: [pending], revision: 3 }), clientSecret: secret }); await creating.promise; });
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith(card.id, secret, cardValue));
    expectOriginalFields();
    state.orders = [order({ method: "card", payment: "paid", additions: [{ ...pending, payment: "processing" }], revision: 4 })];
    const readsDuring3ds = vi.mocked(api.orders).mock.calls.length;
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={2} />);
    await waitFor(() => expect(vi.mocked(api.orders).mock.calls.length).toBeGreaterThan(readsDuring3ds));
    expectOriginalFields();
    await act(async () => { confirming.resolve(); await confirming.promise; });
    await waitFor(() => expect(onExit).toHaveBeenCalledWith("ordine"));
    expect(stripe.confirm).toHaveBeenCalledTimes(1);
    expect(api.additions).toHaveBeenCalledTimes(1);
    expect(api.reconcile).toHaveBeenCalledWith("ordine");
    expect(api.checkout).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it("cambiare una nuova riga invalida il preventivo prima di inviarla", async () => {
    const { api } = fixture(); const { draft } = seed();
    render(<OrderModificationScreen api={api} draft={draft} view="all" onExit={vi.fn()} />);
    await verifyQuote();
    const increase = screen.getByRole("button", { name: "Aumenta quantità Bibita" });
    const updated = deferred<IndividualAdditionQuote>();
    vi.mocked(api.additionQuote!).mockReturnValueOnce(updated.promise);
    await waitFor(() => expect(increase).toHaveProperty("disabled", false));
    fireEvent.click(increase);
    await waitFor(() => expect(readOrderModification(window.localStorage)?.cart.lines[0].quantity).toBe(3));
    expect(unusable(screen.queryByRole("button", { name: /Conferma aggiunta/ }))).toBe(true);
    expect(api.additions).not.toHaveBeenCalled();
    await waitFor(() => expect(api.additionQuote).toHaveBeenLastCalledWith("ordine", [{ ...additions[0], quantity: 3 }]));
    await act(async () => { updated.resolve(fixture().quote); await updated.promise; });
  });

  it.each(["awaiting_acceptance", "accepted"] as const)("recupera un'aggiunta carta pending anche in stato %s senza duplicare le aggiunte", async status => {
    const { api, state, quote } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    const pending: NonNullable<IndividualOrder["additions"]>[number] = {
      id: "aggiunta-pending", lines: additions, quote: quote.quote, deltaCents: 600, method: "card", payment: "processing", applied: false,
      providerIntentId: "pi_addition", refundId: null, refundAttempt: 0, reservationExpiresAt: null, reservationReleased: false,
      createdAt: new Date().toISOString()
    };
    state.orders = [order({ status, method: "card", payment: "paid", additions: [pending] })];
    vi.mocked(api.reconcile).mockResolvedValue({ order: order({ method: "card", payment: "paid", quote: quote.quote,
      additions: [{ ...pending, payment: "paid", applied: true }], revision: 3 }) });
    render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} />);
    const recover = await screen.findByRole("button", { name: "Recupera pagamento aggiunta" });
    expect(screen.getByText(/Non verrà applicata finché il pagamento non sarà confermato/)).toBeTruthy();
    expect(screen.queryByText(/L’esito dell’aggiunta è da verificare/)).toBeNull();
    fireEvent.click(recover);
    await waitFor(() => expect(api.reconcile).toHaveBeenCalledWith("ordine"));
    await waitFor(() => expect(onExit).toHaveBeenCalledWith("ordine"));
    expect(api.additions).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    expect(window.localStorage.getItem(modificationKey) ?? "").not.toContain("pi_addition");
  });

  it("annullare la composizione con aggiunta pending lascia il recupero all'ordine", async () => {
    const { api, state, quote } = fixture(); const { draft, raw } = seed();
    state.orders = [order({ method: "card", payment: "paid", additions: [{
      id: "pending", lines: additions, quote: quote.quote, deltaCents: 600, method: "card", payment: "processing", applied: false,
      providerIntentId: "pi_pending", refundId: null, refundAttempt: 0, reservationExpiresAt: null, reservationReleased: false,
      createdAt: new Date().toISOString()
    }] })];
    render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={vi.fn()} />);
    await screen.findByRole("button", { name: "Recupera pagamento aggiunta" });
    fireEvent.click(screen.getByRole("button", { name: "Annulla modifica ordine" }));
    expect(readOrderModification(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    expect(state.orders[0].additions?.[0].payment).toBe("processing");
    for (const port of [api.action, api.additions, api.checkout, api.reconcile]) expect(port).not.toHaveBeenCalled();
  });

  it("refreshVersion invalida anche una quote ancora in volo", async () => {
    const { api, quote } = fixture(); const { draft } = seed(); const onExit = vi.fn();
    const reading = deferred<IndividualAdditionQuote>();
    const updated = deferred<IndividualAdditionQuote>();
    vi.mocked(api.additionQuote!).mockReturnValueOnce(reading.promise);
    vi.mocked(api.additionQuote!).mockReturnValueOnce(updated.promise);
    const page = render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={0} />);
    await waitFor(() => expect(api.additionQuote).toHaveBeenCalled());
    const reads = vi.mocked(api.orders).mock.calls.length;
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={1} />);
    await waitFor(() => expect(vi.mocked(api.orders).mock.calls.length).toBeGreaterThan(reads));
    await act(async () => { reading.resolve(quote); await reading.promise; });
    expect(unusable(screen.queryByRole("button", { name: /Conferma aggiunta/ }))).toBe(true);
    expect(api.additions).not.toHaveBeenCalled();
    expect(readOrderModification(window.localStorage)?.cart.lines).toEqual(additions);
    await act(async () => { updated.resolve(quote); await updated.promise; });
    await verifyQuote();
  });

  it("mantiene le nuove scelte e consente la conferma quando l'ordine viene accettato", async () => {
    const { api, state } = fixture(); const { draft, raw } = seed();
    const page = render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={vi.fn()} refreshVersion={0} />);
    await verifyQuote();
    state.orders = [order({ status: "accepted", revision: 2 })];
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={vi.fn()} refreshVersion={1} />);
    await waitFor(() => expect(api.additionQuote).toHaveBeenCalledTimes(2));
    await verifyQuote();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(readOrderModification(window.localStorage)?.cart.lines).toEqual(additions);
    fireEvent.click(screen.getByRole("button", { name: /Conferma aggiunta/ }));
    await waitFor(() => expect(api.additions).toHaveBeenCalledWith("ordine", expect.objectContaining({ lines: additions })));
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it.each(["preparing", "cancelled", "completed", "missing", "account", "group"] as const)("dopo quote impedisce invii quando il contesto diventa %s, consentendo uscita", async context => {
    const { api, state } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    const page = render(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={0} />);
    await verifyQuote();
    if (context === "missing") state.orders = [];
    else if (context === "account") state.customerId = "altro-cliente";
    else if (context !== "group") state.orders = [order({ status: context, revision: 2 })];
    const reads = vi.mocked(api.orders).mock.calls.length;
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="checkout" onExit={onExit} refreshVersion={1} blocked={context === "group"} />);
    if (context !== "group" && context !== "account") await waitFor(() => expect(vi.mocked(api.orders).mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(unusable(screen.queryByRole("button", { name: /Conferma aggiunta/ }))).toBe(true));
    expect(api.additions).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
    if (["preparing", "cancelled", "completed"].includes(context)) {
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Torna al carrello" }));
    } else fireEvent.click(screen.getByRole("button", { name: "Annulla modifica ordine" }));
    expect(onExit).toHaveBeenCalledWith();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });

  it.each(["menu", "cart", "checkout"] as const)("l'avvio della preparazione interrompe %s con un modal e ripristina il carrello standard", async view => {
    const { api, state } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    const page = render(<OrderModificationScreen api={api} draft={draft} view={view} onExit={onExit} />);
    await screen.findByRole("button", { name: "Annulla modifica ordine" });
    if (view === "checkout") await verifyQuote();
    else await screen.findByText(view === "cart" ? /Pizza acquistata/ : "Il menu");
    state.orders = [order({ status: "preparing", revision: 2 })];
    page.rerender(<OrderModificationScreen api={api} draft={draft} view={view} onExit={onExit} refreshVersion={1} />);
    const dialog = await screen.findByRole("dialog", { name: "Ordine non più modificabile" });
    const back = within(dialog).getByRole("button", { name: "Torna al carrello" });
    expect(document.activeElement).toBe(back);
    expect(screen.queryByRole("button", { name: "Aggiungi Bibita" })).toBeNull();
    expect(screen.queryByLabelText("Note per Bibita")).toBeNull();
    expect(screen.queryByRole("button", { name: /Conferma aggiunta/ })).toBeNull();
    fireEvent.click(back);
    expect(onExit).toHaveBeenCalledWith();
    expect(readOrderModification(window.localStorage)).toBeNull();
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
    for (const port of [api.action, api.additions, api.checkout, api.reconcile]) expect(port).not.toHaveBeenCalled();
  });

  it("ignora una rilettura superata e Escape termina soltanto la modifica visualizzata", async () => {
    const { api, state } = fixture(); const { draft, raw } = seed(); const onExit = vi.fn();
    const page = render(<OrderModificationScreen api={api} draft={draft} view="menu" onExit={onExit} />);
    await screen.findByRole("button", { name: "Aggiungi Bibita" });
    const stale = deferred<IndividualOrder[]>();
    vi.mocked(api.orders).mockReturnValueOnce(stale.promise);
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="menu" onExit={onExit} refreshVersion={1} />);
    state.orders = [order({ status: "preparing", revision: 3 })];
    page.rerender(<OrderModificationScreen api={api} draft={draft} view="menu" onExit={onExit} refreshVersion={2} />);
    const dialog = await screen.findByRole("dialog", { name: "Ordine non più modificabile" });
    await act(async () => { stale.resolve([order({ revision: 2 })]); await stale.promise; });
    expect(screen.getByRole("dialog", { name: "Ordine non più modificabile" })).toBe(dialog);
    endOrderModification(window.localStorage, draft.id);
    const newer = beginOrderModification(window.localStorage, order({ id: "altro-ordine" }));
    fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
    expect(onExit).toHaveBeenCalledWith();
    expect(readOrderModification(window.localStorage)?.id).toBe(newer.id);
    expect(window.localStorage.getItem(standardKey)).toBe(raw);
  });
});
