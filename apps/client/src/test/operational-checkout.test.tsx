import { savedCustomerContact } from "./fixtures/saved-customer-contact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadStripe } from "@stripe/stripe-js/pure";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type {
  IndividualApi, IndividualCart, IndividualCheckout, IndividualOrder, IndividualQuote,
  IndividualSession, IndividualStore, PromotionsApi
} from "@pizzaos/domain";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";

vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => null) }));

const PHONE = "3331234567";
const store: IndividualStore = {
  id: "checkout-store", name: "Sede Centro", latitude: 45, longitude: 9,
  acceptingOrders: true, timeZone: "Europe/Rome", ingredients: [],
  deliveryBands: [{ upToKm: 10, feeCents: 300, minimumCents: 0 }],
  products: [{ id: "margherita", name: "Margherita", description: "Pomodoro e mozzarella",
    priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [{ id: "sera", startsAt: "2030-11-27T18:00:00.000Z",
    endsAt: "2030-11-27T18:30:00.000Z", timeZone: "Europe/Rome", capacity: 20 }]
};
const cart: IndividualCart = {
  storeId: store.id, mode: "pickup", slotId: null, notes: "",
  lines: [{ productId: "margherita", quantity: 2, optionIds: [], notes: "" }]
};

function copy<Value>(value: Value): Value
{
  return JSON.parse(JSON.stringify(value)) as Value;
}

function quoteFixture(totalCents = 1900): IndividualQuote
{
  return {
    fingerprint: `preventivo-${totalCents}`, subtotalCents: 1600, deliveryCents: 300,
    totalCents, slotId: "sera", slotStartsAt: "2030-11-27T18:00:00.000Z",
    slotEndsAt: "2030-11-27T18:30:00.000Z", slotTimeZone: "Europe/Rome",
    lines: [{ productId: "margherita", name: "Margherita", quantity: 2,
      unitCents: 800, optionIds: [], notes: "" }]
  };
}

function checkoutFixture(guest = false)
{
  const state = { quote: quoteFixture(), catalog: copy(store), loseResponse: false };
  const actor = { id: "cliente", name: "Andrea", email: "andrea@example.test" };
  const session: IndividualSession = { actor: guest ? null : actor, superadmin: false, storeIds: [] };
  const completed: IndividualOrder[] = [];
  const accepted = new Map<string, IndividualOrder>();
  const quote = vi.fn<IndividualApi["quote"]>(async () => copy(state.quote));
  const checkout = vi.fn(async (input: IndividualCheckout) =>
  {
    let order = accepted.get(input.idempotencyKey);
    if (!order)
    {
      order = {
        id: `ordine-${accepted.size + 1}`, storeId: store.id, customerId: actor.id,
        cart: copy(input.cart), quote: copy(state.quote), method: input.method,
        contact: { ...actor, phone: input.phone }, status: "awaiting_acceptance",
        payment: input.method === "cash" ? "cash_due" : "paid", notes: input.cart.notes,
        createdAt: new Date().toISOString(), submittedAt: new Date().toISOString(),
        acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
        unavailableProductIds: [], providerIntentId: null, refundId: null,
        refundAttempt: 0, revision: 1
      };
      accepted.set(input.idempotencyKey, order);
      completed.push(order);
    }
    if (state.loseResponse) throw new TypeError("Connessione interrotta");
    return { order: copy(order) };
  });
  const api: IndividualApi = {
    session: async () => copy(session), stores: async () => [copy(state.catalog)],
    catalog: async () => copy(state.catalog), quote, checkout,
    orders: async () => [],
    reconcile: vi.fn(async () => { throw new Error("Nessun pagamento da riconciliare"); }),
    action: async () => { throw new Error("Azione non prevista"); },
    notes: async () => { throw new Error("Modifica non prevista"); },
    saveStore: async () => { throw new Error("Modifica non prevista"); },
    invite: async () => undefined
  };
  return { api, state, quote, checkout, completed };
}

async function openCheckout(fake: ReturnType<typeof checkoutFixture>, draft = cart) {
  window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: draft }));
  const view = renderDom(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" />);
  await domScreen.findByRole("textbox", { name: /note/i });
  return view;
}
function confirmButton(): HTMLButtonElement {
  return domScreen.getByRole<HTMLButtonElement>("button", { name: /Conferma e (invia ordine|paga)/ });
}
async function ready() {
  await domScreen.findAllByText("Totale", { exact: true });
  await domWaitFor(() => expect(confirmButton().disabled).toBe(false));
}

describe("checkout operativo con verifica implicita", () => {
  beforeEach(() => { cleanupDom(); window.localStorage.clear(); vi.clearAllMocks(); });
  afterEach(() => cleanupDom());

  it("rinnova solo i termini prima di un nuovo ordine, senza invio implicito", async () => {
    const fake = checkoutFixture();
    const documents = { termsVersion: "2", privacyVersion: "1", registration: false, termsAccepted: false, privacyRead: true };
    const session = await fake.api.session();
    fake.api.session = async () => ({ ...session, documents });
    fake.api.confirmDocuments = vi.fn(async () => ({ ...documents, termsAccepted: true }));
    await openCheckout(fake);
    await domScreen.findAllByText("Totale", { exact: true });
    expect(confirmButton().disabled).toBe(true);
    expect(domScreen.queryByRole("checkbox", { name: /Ho preso visione/ })).toBeNull();
    domFireEvent.click(domScreen.getByRole("checkbox", { name: /Accetto/ }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Conferma documenti" }));
    await ready();
    expect(fake.api.confirmDocuments).toHaveBeenCalledWith({ expectedCustomerId: "cliente", termsVersion: "2",
      privacyVersion: "1", termsAccepted: true });
    expect(fake.checkout).not.toHaveBeenCalled();
    domFireEvent.click(confirmButton());
    await domWaitFor(() => expect(fake.checkout).toHaveBeenCalledTimes(1));
  });

  it("rilegge la versione dopo un cambio sostanziale tra verifica e invio", async () => {
    const fake = checkoutFixture();
    const session = await fake.api.session();
    fake.api.session = vi.fn().mockResolvedValueOnce(session).mockResolvedValue({ ...session,
      documents: { termsVersion: "2", privacyVersion: "1", registration: false, termsAccepted: false, privacyRead: true } });
    fake.checkout.mockRejectedValueOnce(Object.assign(new Error("Conferma i documenti."), { code: "documents_required" }));
    await openCheckout(fake); await ready();
    domFireEvent.click(confirmButton());
    expect(await domScreen.findByRole("checkbox", { name: /Accetto/ })).toHaveProperty("checked", false);
    expect(confirmButton().disabled).toBe(true);
    expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(domScreen.queryByRole("button", { name: /Recupera tentativo/ })).toBeNull();
  });

  it("mostra l’informativa della sede per il carrello del pilota", async () => {
    const fake = checkoutFixture();
    fake.state.catalog.id = "verifica-online";
    await openCheckout(fake, { ...cart, storeId: fake.state.catalog.id });
    expect(await domScreen.findByRole("link", { name: "Privacy La Pizza Speciale" })).toBeTruthy();
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("aggiorna automaticamente il totale completo senza creare ordini", async () => {
    const fake = checkoutFixture();
    await openCheckout(fake); await ready();
    expect(domScreen.queryByRole("button", { name: /Verifica disponibilità|Verifica totale/ })).toBeNull();
    expect(domScreen.getAllByText(/19,00\s*€/).length).toBeGreaterThan(0);
    expect(fake.quote).toHaveBeenCalledWith(cart);
    expect(domScreen.getByRole("link", { name: "Privacy Policy PizzaOS" }).getAttribute("href")).toBe("/privacy/pizzaos.pdf");
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("propone al guest soltanto accesso e conserva il carrello", async () => {
    const fake = checkoutFixture(true);
    await openCheckout(fake);
    const login = domScreen.getByRole("link", { name: "Accedi per completare l'ordine" });
    expect(login.getAttribute("href")).toBe("/accesso?ritorno=%2Fordina%2Fcheckout%3Fsede%3Dcheckout-store");
    expect(domScreen.queryByRole("button", { name: /Verifica disponibilità|Verifica totale/ })).toBeNull();
    expect(domScreen.queryByRole("button", { name: /Conferma e/ })).toBeNull();
    expect(JSON.parse(window.localStorage.getItem("pizzaos.individual-cart.v1") ?? "{}").cart).toEqual(cart);
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("richiede un indirizzo per confermare la consegna senza cambiarne la modalità", async () => {
    const fake = checkoutFixture();
    await openCheckout(fake); await ready();
    domFireEvent.click(domScreen.getByRole("radio", { name: "Consegna a domicilio" }));
    expect(confirmButton().disabled).toBe(true);
    expect((domScreen.getByRole("radio", { name: "Consegna a domicilio" }) as HTMLInputElement).checked).toBe(true);
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("espone modalità e pagamento come radio con stato selezionato", async () => {
    await openCheckout(checkoutFixture()); await ready();
    const pickup = domScreen.getByRole<HTMLInputElement>("radio", { name: "Ritiro in pizzeria" });
    const cash = domScreen.getByRole<HTMLInputElement>("radio", { name: "Contanti al ritiro o alla consegna" });
    const card = domScreen.getByRole<HTMLInputElement>("radio", { name: "Carta" });
    expect(pickup.checked).toBe(true); expect(cash.checked).toBe(true);
    domFireEvent.click(card); expect(card.checked).toBe(true); expect(cash.checked).toBe(false);
    domFireEvent.click(cash); expect(cash.checked).toBe(true); expect(card.checked).toBe(false);
  });

  it.each(["service_unavailable", "internal_error", ""])("segnala il preventivo non verificabile senza inviare ordini (%s)", async code => {
    const fake = checkoutFixture();
    fake.quote.mockRejectedValueOnce(code ? { code } : new Error());
    await openCheckout(fake);
    await domWaitFor(() => expect(domScreen.getAllByText(/Non è stato possibile verificare il totale/).length).toBeGreaterThan(0));
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("riporta alla modalità senza cambiarla quando la consegna è fuori zona", async () => {
    const fake = checkoutFixture(); const scroll = vi.fn(); const previous = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      fake.quote.mockRejectedValueOnce({ code: "outside_delivery_area" });
      await openCheckout(fake, { ...cart, mode: "delivery", address: { text: "Via Roma 10", latitude: 46, longitude: 10, coordinatesAt: Date.now() } });
      await domWaitFor(() => expect(document.activeElement).toBe(domScreen.getByRole("group", { name: "Modalità" })));
      expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: "start" }));
      expect((domScreen.getByRole("radio", { name: "Consegna a domicilio" }) as HTMLInputElement).checked).toBe(true);
      domFireEvent.click(domScreen.getByRole("radio", { name: "Ritiro in pizzeria" }));
      expect(domScreen.queryByText(/fuori dalla zona/)).toBeNull();
      await ready(); expect(fake.quote.mock.lastCall?.[0].mode).toBe("pickup");
    } finally { HTMLElement.prototype.scrollIntoView = previous; }
  });

  it("usa il telefono account senza campo modificabile nel checkout", async () => {
    await openCheckout(checkoutFixture()); await ready();
    expect(domScreen.queryByRole("textbox", { name: /Telefono/ })).toBeNull();
    expect(domScreen.getByText(/3331234567/)).toBeTruthy();
  });

  it("aggiorna dopo le note senza sottrarre il focus", async () => {
    const fake = checkoutFixture();
    await openCheckout(fake);
    const notes = domScreen.getByRole("textbox", { name: /note/i }); notes.focus();
    await ready(); expect(document.activeElement).toBe(notes);
    domFireEvent.change(notes, { target: { value: "Citofonare" } });
    await domWaitFor(() => expect(fake.quote).toHaveBeenLastCalledWith({ ...cart, notes: "Citofonare" }));
    await ready(); expect(document.activeElement).toBe(notes);
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("ignora risposte superate e accorpa modifiche ravvicinate", async () => {
    const fake = checkoutFixture(); let resolveQuote: ((quote: IndividualQuote) => void) | undefined;
    fake.quote.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
    await openCheckout(fake);
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(1));
    const notes = domScreen.getByRole("textbox", { name: /note/i });
    for (const value of ["C", "Ci", "Citofonare"]) domFireEvent.change(notes, { target: { value } });
    await domWaitFor(() => expect(fake.quote).toHaveBeenLastCalledWith({ ...cart, notes: "Citofonare" }));
    await ready();
    if (!resolveQuote) throw new Error("Preventivo non avviato"); resolveQuote(quoteFixture(9900));
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(2));
    expect(domScreen.queryByText(/99,00\s*€/)).toBeNull();
  });

  it("permette di correggere dopo un errore del riepilogo automatico", async () => {
    const fake = checkoutFixture(); fake.quote.mockRejectedValueOnce({ code: "service_unavailable" });
    await openCheckout(fake);
    await domScreen.findAllByText(/non disponibile|riprova|problema|impossibile|non.*(verific|riusc)/i);
    expect(confirmButton().disabled).toBe(true); expect(fake.checkout).not.toHaveBeenCalled();
    domFireEvent.change(domScreen.getByRole("textbox", { name: /note/i }), { target: { value: "Citofonare" } });
    await ready();
  });

  it.each([2100, 1700])("richiede nuova conferma se il totale cambia da 1900 a %s", async total => {
    const fake = checkoutFixture(); await openCheckout(fake); await ready();
    fake.state.quote = quoteFixture(total); domFireEvent.click(confirmButton());
    await domScreen.findAllByText("Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.");
    expect(fake.checkout).not.toHaveBeenCalled(); expect(fake.quote).toHaveBeenCalledTimes(2);
    await domWaitFor(() => expect(confirmButton().disabled).toBe(false)); domFireEvent.click(confirmButton());
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.quote).toHaveBeenCalledTimes(3); expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(fake.checkout.mock.calls[0]?.[0].fingerprint).toBe(`preventivo-${total}`);
  });

  it("invia al primo clic anche se il servizio riordina le proprietà del riepilogo", async () => {
    const fake = checkoutFixture(); await openCheckout(fake); await ready();
    fake.state.quote.lines = fake.state.quote.lines.map(line => ({
      notes: line.notes, optionIds: line.optionIds, unitCents: line.unitCents,
      quantity: line.quantity, name: line.name, productId: line.productId
    }));
    domFireEvent.click(confirmButton());
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(fake.quote).toHaveBeenCalledTimes(2);
  });

  it.each(["slot_unavailable", "product_unavailable", "inventory_changed", "service_unavailable"])("non invia se il controllo finale fallisce con %s", async code => {
    const fake = checkoutFixture(); await openCheckout(fake); await ready();
    fake.quote.mockRejectedValueOnce({ code }); domFireEvent.click(confirmButton());
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(2));
    await domScreen.findAllByText(/disponibil|fascia|prodotto|riprova|quantità/i);
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("richiede riconferma se cambia la fascia assegnata anche a totale invariato", async () => {
    const fake = checkoutFixture(); await openCheckout(fake); await ready();
    fake.state.quote = { ...fake.state.quote, fingerprint: "nuova-fascia", slotId: "altra", slotStartsAt: "2030-11-27T18:30:00.000Z", slotEndsAt: "2030-11-27T19:00:00.000Z" };
    domFireEvent.click(confirmButton());
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(2));
    await domScreen.findAllByText("Il riepilogo è cambiato. Controlla le scelte e conferma di nuovo.");
    await domWaitFor(() => expect(confirmButton().disabled).toBe(false));
    expect(fake.checkout).not.toHaveBeenCalled();
    domFireEvent.click(confirmButton());
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.checkout.mock.calls[0]?.[0].fingerprint).toBe("nuova-fascia");
  });

  it("non invia un controllo finale superato da una revisione remota", async () => {
    const fake = checkoutFixture(); const view = await openCheckout(fake); await ready();
    let resolveQuote: ((quote: IndividualQuote) => void) | undefined;
    fake.quote.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
    domFireEvent.click(confirmButton());
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(2));
    view.rerender(<IndividualOrderingScreen contactApi={savedCustomerContact} api={fake.api} view="checkout" refreshVersion={1} />);
    if (!resolveQuote) throw new Error("Controllo finale non avviato"); resolveQuote(quoteFixture());
    await ready();
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("ricontrolla una volta e impedisce il doppio invio", async () => {
    const fake = checkoutFixture(); await openCheckout(fake); await ready();
    let resolveQuote: ((quote: IndividualQuote) => void) | undefined;
    fake.quote.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
    const confirm = confirmButton(); domFireEvent.click(confirm); domFireEvent.click(confirm);
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(2)); expect(fake.checkout).not.toHaveBeenCalled();
    if (!resolveQuote) throw new Error("Controllo finale non avviato"); resolveQuote(quoteFixture());
    await domScreen.findByRole("link", { name: "Segui l'ordine" }); expect(fake.checkout).toHaveBeenCalledTimes(1);
  });

  it.each(["cash", "card"] as const)("invia %s nello stesso clic se il totale coincide", async method => {
    const fake = checkoutFixture(); if (method === "card") fake.state.quote = quoteFixture(0);
    await openCheckout(fake); await ready();
    if (method === "card") domFireEvent.click(domScreen.getByRole("radio", { name: "Carta" }));
    domFireEvent.click(confirmButton());
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.quote).toHaveBeenCalledTimes(2); expect(fake.checkout).toHaveBeenCalledTimes(1);
    expect(fake.checkout.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ cart, method, phone: PHONE, fingerprint: fake.state.quote.fingerprint, idempotencyKey: expect.any(String) }));
    expect(loadStripe).not.toHaveBeenCalled();
    expect(domScreen.getByRole("heading", { name: "Ordine inviato", level: 1 })).toBeTruthy();
    expect(domScreen.queryByRole("heading", { name: "Consegna e pagamento" })).toBeNull();
    expect(domScreen.queryByText("Il carrello è vuoto. Scegli dal menu.")).toBeNull();
    expect(domScreen.getAllByText("Il ristorante deve ancora accettarlo.")).toHaveLength(1);
    expect(domScreen.queryByText("Ordine inviato. Il ristorante deve ancora accettarlo.")).toBeNull();
    expect(domScreen.getByRole("link", { name: "Menu" }).getAttribute("href")).toBe("/ordina#il-menu");
    expect(domScreen.queryByRole("button", { name: "Aggiorna ordini" })).toBeNull();
    expect(domScreen.queryByRole("heading", { name: "I tuoi ordini" })).toBeNull();
  });

  it("non monta Stripe durante il refresh di un totale zero con carta selezionata", async () => {
    vi.stubEnv("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "pk_test_zero_refresh");
    try {
      const fake = checkoutFixture(); fake.state.quote = quoteFixture(0);
      await openCheckout(fake); await ready();
      domFireEvent.click(domScreen.getByRole("radio", { name: "Carta" }));
      expect(loadStripe).not.toHaveBeenCalled();
      let resolveQuote: ((quote: IndividualQuote) => void) | undefined;
      fake.quote.mockImplementationOnce(() => new Promise(resolve => { resolveQuote = resolve; }));
      domFireEvent.change(domScreen.getByRole("textbox", { name: /note/i }), { target: { value: "Citofonare" } });
      await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(2));
      expect(loadStripe).not.toHaveBeenCalled();
      if (!resolveQuote) throw new Error("Aggiornamento totale non avviato"); resolveQuote(quoteFixture(0));
      await ready(); expect(loadStripe).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it("recupera la richiesta originale dopo un esito incerto senza ricontrollarla", async () => {
    const fake = checkoutFixture(); fake.state.loseResponse = true;
    await openCheckout(fake); await ready(); domFireEvent.click(confirmButton());
    const recover = await domScreen.findByRole("button", { name: "Recupera tentativo ordine" });
    expect(fake.checkout).toHaveBeenCalledTimes(1); const original = copy(fake.checkout.mock.calls[0]?.[0]);
    const quotes = fake.quote.mock.calls.length; fake.state.loseResponse = false; domFireEvent.click(recover);
    await domScreen.findByRole("link", { name: "Segui l'ordine" });
    expect(fake.checkout).toHaveBeenCalledTimes(2); expect(fake.checkout.mock.calls[1]?.[0]).toEqual(original);
    expect(fake.quote).toHaveBeenCalledTimes(quotes); expect(fake.completed).toHaveLength(1);
  });

  it("verifica coupon applicati e permette correzione senza inviare ordini", async () => {
    const fake = checkoutFixture();
    const promotions: PromotionsApi = { configuration: vi.fn(), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn().mockResolvedValue({ storeId: store.id, program: { enabled: false }, availablePoints: 0 }) };
    fake.quote.mockImplementation(async candidate => {
      if (candidate.benefits?.couponCodes.includes("PIZZA10")) throw Object.assign(new Error("Coupon non applicabile"), { code: "coupon_unavailable" });
      return copy(fake.state.quote);
    });
    window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
    renderDom(<IndividualOrderingScreen api={fake.api} contactApi={savedCustomerContact} promotionsApi={promotions} view="checkout" />);
    const input = await domScreen.findByLabelText<HTMLInputElement>("Codici coupon");
    domFireEvent.change(input, { target: { value: " pizza10 " } });
    domFireEvent.click(domScreen.getByRole("button", { name: "Applica coupon" }));
    const alert = await domScreen.findByRole("alert");
    expect(alert.textContent).toContain("Coupon non applicabile"); expect(input.getAttribute("aria-describedby")).toBe(alert.id);
    expect(confirmButton().disabled).toBe(true);
    for (const code of ["VALIDO", ""]) {
      domFireEvent.change(input, { target: { value: code } }); domFireEvent.click(domScreen.getByRole("button", { name: "Applica coupon" }));
      await ready();
      expect(fake.quote).toHaveBeenLastCalledWith(expect.objectContaining({ benefits: { couponCodes: code ? [code] : [], redeemReward: false } }));
      expect(domScreen.queryByRole("alert")).toBeNull();
    }
    expect(fake.checkout).not.toHaveBeenCalled();
  });
});
