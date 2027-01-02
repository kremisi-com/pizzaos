import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { loadStripe } from "@stripe/stripe-js/pure";
import type { IndividualApi, IndividualCart, IndividualOrder, IndividualQuote, IndividualSession, IndividualStore } from "@pizzaos/domain";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { savedCustomerContact } from "./fixtures/saved-customer-contact";

vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => null) }));

const actor = { id: "customer", name: "Cliente", email: "customer@example.test" };
const session: IndividualSession = { actor, superadmin: false, storeIds: [] };
const guest: IndividualSession = { actor: null, superadmin: false, storeIds: [] };
const store: IndividualStore = {
  id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], deliveryBands: [],
  products: [{ id: "pizza", name: "Margherita", description: "Pomodoro e mozzarella", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [{ id: "slot", startsAt: "2030-12-05T18:00:00.000Z", capacity: 20 }],
};
const cart: IndividualCart = { storeId: store.id, mode: "pickup", slotId: "slot", notes: "Citofonare", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Ben cotta" }] };
const zeroQuote: IndividualQuote = { fingerprint: "zero-autorevole", subtotalCents: 0, deliveryCents: 0, totalCents: 0, slotId: "slot", slotStartsAt: store.slots[0]!.startsAt, lines: [{ ...cart.lines[0]!, name: "Margherita", unitCents: 0 }] };
const zeroOrder: IndividualOrder = {
  id: "order", storeId: store.id, customerId: actor.id, cart, quote: zeroQuote,
  contact: { name: actor.name, email: actor.email, phone: "3331234567" }, status: "awaiting_acceptance", payment: "paid", method: "card", notes: cart.notes,
  createdAt: "2030-12-05T17:00:00.000Z", submittedAt: "2030-12-05T17:00:00.000Z", acceptanceDeadline: null,
  reservationExpiresAt: null, reservationReleased: false, unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1,
};
const draftKey = "pizzaos.individual-cart.v1";
const unexpected = async (): Promise<never> => { throw new Error("Operazione non prevista"); };
function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>(done => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  return {
    session: vi.fn<IndividualApi["session"]>().mockResolvedValue(session), stores: vi.fn<IndividualApi["stores"]>().mockResolvedValue([store]),
    catalog: vi.fn<IndividualApi["catalog"]>().mockResolvedValue(store), orders: vi.fn<IndividualApi["orders"]>().mockResolvedValue([]),
    quote: vi.fn<IndividualApi["quote"]>().mockResolvedValue(zeroQuote), checkout: vi.fn<IndividualApi["checkout"]>().mockResolvedValue({ order: zeroOrder }),
    reconcile: unexpected, action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected,
  } satisfies IndividualApi;
}
function seed() { localStorage.setItem(draftKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart })); }
function confirmButton() { return domScreen.getByRole<HTMLButtonElement>("button", { name: /^Conferma e paga/ }); }

beforeEach(() => { cleanupDom(); localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); });
afterEach(() => { cleanupDom(); vi.unstubAllEnvs(); });

describe("stati iniziali dell'ordinazione senza dati temporanei ingannevoli", () => {
  it("non mostra né cancella il carrello del Pilot quando cambia il rilascio sullo stesso host", async () => {
    seed();
    const original = localStorage.getItem(draftKey);
    vi.stubEnv("NEXT_PUBLIC_PIZZAOS_PRODUCTION", "1");
    const api = fixture();
    renderDom(<IndividualOrderingScreen api={api} view="menu" />);
    await domWaitFor(() => expect(api.catalog).toHaveBeenCalled());
    await domWaitFor(() => expect(domScreen.queryByRole("status")).toBeNull());
    expect(localStorage.getItem(draftKey)).toBe(original);
    expect(api.quote).not.toHaveBeenCalled();
  });

  it("a zero sedi pubblicate ignora il carrello precedente e non avvia ordini o cataloghi demo", async () => {
    seed();
    const api = fixture();
    api.stores.mockResolvedValue([]);
    api.session.mockResolvedValue(guest);
    renderDom(<IndividualOrderingScreen api={api} view="menu" />);
    expect(await domScreen.findByText("Non ci sono sedi disponibili per ordinare.")).toBeTruthy();
    expect(domScreen.queryByText("Margherita")).toBeNull();
    expect(api.catalog).not.toHaveBeenCalled();
    expect(api.quote).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("attende la sessione prima di mostrare il profilo o collegare l'accesso ospite", async () => {
    const api = fixture(); const pending = deferred<IndividualSession>(); api.session.mockReturnValue(pending.promise);
    renderDom(<IndividualOrderingScreen api={api} view="menu" />);
    await domWaitFor(() => expect(api.session).toHaveBeenCalled());
    expect(domScreen.getAllByRole("status")).toHaveLength(1);
    expect(domScreen.queryByLabelText(/profilo/i)).toBeNull();
    expect(domScreen.queryAllByRole("link", { name: /Accedi|Profilo/i }).filter(link => link.hasAttribute("href"))).toEqual([]);
    pending.resolve(guest);
    await domWaitFor(() => expect(domScreen.getAllByRole("link").some(link => link.getAttribute("href")?.startsWith("/accesso"))).toBe(true));
  });

  it.each(["stores", "session"] as const)("l'errore iniziale di %s resta recuperabile e non inventa un menu assente", async resource => {
    const api = fixture(); api[resource].mockRejectedValueOnce(new Error("Connessione interrotta")); seed(); const draft = localStorage.getItem(draftKey);
    renderDom(<IndividualOrderingScreen api={api} view="menu" />);
    await domScreen.findByRole("alert");
    expect(domScreen.queryByText(/Menu non ancora disponibile/i)).toBeNull(); expect(localStorage.getItem(draftKey)).toBe(draft);
    const retry = domScreen.getByRole("button", { name: /Riprova/i }); domFireEvent.click(retry);
    await domWaitFor(() => expect(api[resource]).toHaveBeenCalledTimes(2));
    await domScreen.findByRole("button", { name: "Aggiungi Margherita" });
    expect(domScreen.queryByText(/Menu non ancora disponibile/i)).toBeNull(); expect(api.checkout).not.toHaveBeenCalled();
  });
});

describe("importo carta non noto e totale zero autorevole", () => {
  it("attende il preventivo con Conferma e paga disabilitato senza importo zero sostitutivo", async () => {
    const api = fixture(); const pending = deferred<IndividualQuote>(); api.quote.mockReturnValue(pending.promise); seed();
    renderDom(<IndividualOrderingScreen api={api} contactApi={savedCustomerContact} view="checkout" />);
    domFireEvent.click(await domScreen.findByRole("radio", { name: "Carta" }));
    await domWaitFor(() => expect(api.quote).toHaveBeenCalled());
    const confirm = confirmButton(); expect(confirm.disabled).toBe(true); expect(confirm.textContent?.trim()).toBe("Conferma e paga");
    expect(confirm.textContent).not.toMatch(/0,00/); expect(api.checkout).not.toHaveBeenCalled(); expect(loadStripe).not.toHaveBeenCalled();
    pending.resolve(zeroQuote);
    await domWaitFor(() => expect(confirmButton().disabled).toBe(false));
    expect(api.checkout).not.toHaveBeenCalled(); expect(loadStripe).not.toHaveBeenCalled();
    domFireEvent.click(confirmButton()); await domWaitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    expect(api.checkout).toHaveBeenCalledWith(expect.objectContaining({ method: "card", fingerprint: zeroQuote.fingerprint, cart }));
    await domScreen.findByRole("heading", { name: "Ordine inviato" }); expect(loadStripe).not.toHaveBeenCalled();
  });
});

describe("precedenza della sede nel pilota multisede", () => {
  it.each([
    { preferredStoreId: "B", expectedStoreId: "B" },
    { preferredStoreId: "sede-estranea", expectedStoreId: "A" },
  ])("senza draft usa $expectedStoreId con preferenza $preferredStoreId", async ({ preferredStoreId, expectedStoreId }) => {
    const api = fixture(); const a = { ...store, id: "A", name: "Sede A" }; const b = { ...store, id: "B", name: "Sede B" };
    api.stores.mockResolvedValue([a, b]); api.catalog.mockImplementation(async id => id === "B" ? b : a);
    renderDom(<IndividualOrderingScreen api={api} view="menu" preferredStoreId={preferredStoreId} />);
    await domScreen.findByRole("button", { name: "Aggiungi Margherita" });
    expect(api.catalog).toHaveBeenLastCalledWith(expectedStoreId); expect(api.checkout).not.toHaveBeenCalled();
  });

  it("conserva il draft valido di A anche se la sede ricordata è B", async () => {
    const api = fixture(); const a = { ...store, id: "A", name: "Sede A" }; const b = { ...store, id: "B", name: "Sede B" };
    const draft: IndividualCart = { ...cart, storeId: "A" };
    localStorage.setItem(draftKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: draft }));
    api.stores.mockResolvedValue([a, b]); api.catalog.mockImplementation(async id => id === "B" ? b : a);
    renderDom(<IndividualOrderingScreen api={api} view="cart" preferredStoreId="B" />);
    const notes = await domScreen.findByLabelText("Note per Margherita");
    expect(notes).toHaveProperty("value", "Ben cotta"); expect(api.catalog).toHaveBeenLastCalledWith("A");
    expect(JSON.parse(localStorage.getItem(draftKey) ?? "{}").cart).toEqual(draft);
    expect(api.checkout).not.toHaveBeenCalled(); expect(api.quote).not.toHaveBeenCalled();
  });
});

describe("ritorno caldo al carrello con dati iniziali validi", () => {
  it("espone immediatamente righe e note iniziali mentre le riletture restano sospese", () => {
    const api = fixture();
    api.session.mockReturnValue(deferred<IndividualSession>().promise);
    api.stores.mockReturnValue(deferred<IndividualStore[]>().promise);
    api.catalog.mockReturnValue(deferred<IndividualStore>().promise);
    api.orders.mockReturnValue(deferred<IndividualOrder[]>().promise);
    renderDom(<IndividualOrderingScreen api={api} view="cart" initialData={{ session, stores: [store], store, cart }} />);
    expect(domScreen.getByRole("button", { name: "Aumenta quantità Margherita" })).toBeTruthy();
    expect(domScreen.getByLabelText("Note per Margherita")).toHaveProperty("value", "Ben cotta");
    expect(domScreen.queryByText(/Il carrello è vuoto/i)).toBeNull();
    expect(domScreen.queryByText(/Caricamento del (menu|carrello)/i)).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled(); expect(api.quote).not.toHaveBeenCalled();
  });
});
