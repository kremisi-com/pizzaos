// Independent tests from checkout-availability REQUIREMENTS and CONTRACT_DESIGN.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type { IndividualApi, IndividualCart, IndividualCheckout, IndividualQuote, IndividualStore } from "@pizzaos/domain";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { createIndividualApi } from "../composition/api/individual-api";
import { savedCustomerContact } from "./fixtures/saved-customer-contact";

vi.mock("@stripe/stripe-js/pure", () => ({ loadStripe: vi.fn(async () => null) }));
const key = "pizzaos.individual-cart.v1";
const store: IndividualStore = { id: "availability-store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true,
  ingredients: [], deliveryBands: [{ upToKm: 20, minimumCents: 0, feeCents: 300 }],
  slots: [{ id: "slot", startsAt: "2030-12-04T18:00:00.000Z", capacity: 20 }], products: [
    { id: "sacher", name: "Sacher", description: "", priceCents: 600, available: true, allergens: [], ingredients: {}, options: [] },
    { id: "dessert", name: "Dolce", description: "", priceCents: 600, available: true, allergens: [], ingredients: {}, options: [] }
  ] };
const draft: IndividualCart = { storeId: store.id, mode: "delivery", slotId: "slot", notes: "Citofonare",
  address: { coordinatesAt: Date.now(), text: "Via Roma 1", latitude: 45, longitude: 9 }, benefits: { couponCodes: [], redeemReward: false },
  lines: [
    { productId: "sacher", quantity: 2, optionIds: [], notes: "Per prima" },
    { productId: "dessert", quantity: 4, optionIds: [], notes: "Per seconda" }
  ] };
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
function quoteFor(cart: IndividualCart): IndividualQuote {
  const subtotalCents = cart.lines.reduce((sum, line) => sum + line.quantity * 600, 0);
  return { fingerprint: JSON.stringify(cart), subtotalCents, deliveryCents: 300, totalCents: subtotalCents + 300,
    slotId: "slot", slotStartsAt: "2030-12-04T18:00:00.000Z",
    lines: cart.lines.map(line => ({ ...copy(line), name: line.productId === "sacher" ? "Sacher" : "Dolce", unitCents: 600 })) };
}
function availability(cart = draft, limits = [1, 1]) {
  return { storeId: cart.storeId, lines: copy(cart.lines), issues: cart.lines.flatMap((line, lineIndex) => {
    const availableQuantity = limits[lineIndex] ?? line.quantity;
    return availableQuantity < line.quantity ? [{ lineIndex, productId: line.productId,
      name: line.productId === "sacher" ? "Sacher" : "Dolce", requestedQuantity: line.quantity,
      availableQuantity, reason: "quantity" as const }] : [];
  }) };
}
function conflict(cart = draft, limits = [1, 1]) {
  return Object.assign(new Error("Disponibilità insufficiente"), { code: "inventory_changed", availability: availability(cart, limits) });
}
function fixture() {
  const quote = vi.fn<IndividualApi["quote"]>(async cart => {
    if (cart.lines.some(line => line.quantity > 1)) throw conflict(cart);
    return quoteFor(cart);
  });
  const checkout = vi.fn<IndividualApi["checkout"]>(async () => { throw new Error("Nessun invio previsto"); });
  const api: IndividualApi = { session: async () => ({ actor: { id: "customer", name: "Cliente", email: "customer@example.test" }, superadmin: false, storeIds: [] }),
    stores: async () => [copy(store)], catalog: async () => copy(store), orders: async () => [], quote, checkout,
    reconcile: vi.fn(), action: vi.fn(), notes: vi.fn(), saveStore: vi.fn(), invite: vi.fn() };
  return { api, quote, checkout };
}
function open(fake: ReturnType<typeof fixture>, cart = draft) {
  localStorage.setItem(key, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
  return renderDom(<IndividualOrderingScreen api={fake.api} contactApi={savedCustomerContact} view="checkout" />);
}
const saved = (): IndividualCart => JSON.parse(localStorage.getItem(key) ?? "{}").cart as IndividualCart;
const confirm = () => domScreen.getByRole<HTMLButtonElement>("button", { name: "Conferma e invia ordine" });

describe("explicit quantity corrections at checkout", () => {
  beforeEach(() => { cleanupDom(); localStorage.clear(); vi.clearAllMocks(); });
  afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); });

  it("shows all excessive products and corrects one row at a time without submitting", async () => {
    const fake = fixture(); open(fake);
    const removeSacher = await domScreen.findByRole("button", { name: "Rimuovi 1 Sacher" }, { timeout: 5000 });
    expect(domScreen.getByRole("button", { name: "Rimuovi 3 Dolce" })).toBeTruthy();
    expect(confirm().disabled).toBe(true);
    expect(domScreen.queryByText(/rimborso della carta/)).toBeNull();
    expect(domScreen.queryByRole("button", { name: "Riprova caricamento" })).toBeNull();
    domFireEvent.click(removeSacher);
    const corrected = { ...draft, lines: [{ ...draft.lines[0]!, quantity: 1 }, draft.lines[1]!] };
    expect(saved()).toEqual(corrected);
    await domWaitFor(() => expect(fake.quote).toHaveBeenLastCalledWith(corrected));
    expect(domScreen.queryByRole("button", { name: "Rimuovi 1 Sacher" })).toBeNull();
    domFireEvent.click(await domScreen.findByRole("button", { name: "Rimuovi 3 Dolce" }));
    const final = { ...draft, lines: draft.lines.map(line => ({ ...line, quantity: 1 })) };
    await domWaitFor(() => expect(fake.quote).toHaveBeenLastCalledWith(final));
    await domWaitFor(() => expect(confirm().disabled).toBe(false));
    expect(saved()).toEqual(final); expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("removes a fully unavailable row, preserving all other rows and checkout fields", async () => {
    const fake = fixture(); fake.quote.mockImplementationOnce(async cart => { throw conflict(cart, [0, 4]); });
    fake.quote.mockImplementation(async cart => quoteFor(cart)); open(fake);
    domFireEvent.click(await domScreen.findByRole("button", { name: "Rimuovi 2 Sacher" }));
    await domWaitFor(() => expect(fake.quote).toHaveBeenLastCalledWith({ ...draft, lines: [draft.lines[1]!] }));
    expect(saved()).toEqual({ ...draft, lines: [draft.lines[1]!] }); expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("invalidates previous actions immediately when the draft is edited", async () => {
    const fake = fixture(); open(fake);
    await domScreen.findByRole("button", { name: "Rimuovi 1 Sacher" });
    fake.quote.mockImplementation(() => new Promise<IndividualQuote>(() => undefined));
    domFireEvent.change(domScreen.getByRole("textbox", { name: /Note per l.ordine/ }), { target: { value: "Nuova nota" } });
    expect(domScreen.queryByRole("button", { name: "Rimuovi 1 Sacher" })).toBeNull();
    expect(saved().notes).toBe("Nuova nota"); expect(saved().lines).toEqual(draft.lines);
  });

  it("refuses an old removal when another tab has changed the persisted cart lines", async () => {
    const fake = fixture(); open(fake);
    const remove = await domScreen.findByRole("button", { name: "Rimuovi 1 Sacher" }, { timeout: 5000 });
    const otherTab: IndividualCart = { ...draft, notes: "Modifica altra scheda",
      lines: [{ ...draft.lines[0]!, quantity: 3 }, draft.lines[1]!] };
    localStorage.setItem(key, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: otherTab }));
    domFireEvent.click(remove);
    expect(saved()).toEqual(otherTab);
    expect(fake.checkout).not.toHaveBeenCalled();
    expect(fake.quote).not.toHaveBeenCalledWith({ ...otherTab, lines: [{ ...otherTab.lines[0]!, quantity: 1 }, otherTab.lines[1]!] });
  });

  it("preserves independent checkout edits from another tab when reducing an unchanged row", async () => {
    const fake = fixture(); open(fake);
    const remove = await domScreen.findByRole("button", { name: "Rimuovi 1 Sacher" }, { timeout: 5000 });
    const otherTab: IndividualCart = { ...draft, mode: "delivery", slotId: null, notes: "Orario e note aggiornati",
      address: { coordinatesAt: Date.now(), text: "Via Milano 2", latitude: 45.01, longitude: 9.01 },
      benefits: { couponCodes: ["NUOVO"], redeemReward: false } };
    localStorage.setItem(key, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: otherTab }));
    domFireEvent.click(remove);
    const corrected: IndividualCart = { ...otherTab, lines: [{ ...otherTab.lines[0]!, quantity: 1 }, otherTab.lines[1]!] };
    expect(saved()).toEqual(corrected);
    await domWaitFor(() => expect(fake.quote).toHaveBeenLastCalledWith(corrected));
    expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("ignores a late conflict for the earlier draft after a new successful verification", async () => {
    const fake = fixture(); let rejectOld: ((error: unknown) => void) | undefined;
    fake.quote.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectOld = reject; }));
    open(fake); await domWaitFor(() => expect(fake.quote).toHaveBeenCalledTimes(1));
    fake.quote.mockImplementation(async cart => quoteFor(cart));
    domFireEvent.change(domScreen.getByRole("textbox", { name: /Note per l.ordine/ }), { target: { value: "Aggiornata" } });
    await domWaitFor(() => expect(confirm().disabled).toBe(false));
    if (!rejectOld) throw new Error("Prima verifica non avviata"); rejectOld(conflict());
    await domWaitFor(() => expect(domScreen.queryByRole("button", { name: "Rimuovi 1 Sacher" })).toBeNull());
    expect(saved().notes).toBe("Aggiornata"); expect(confirm().disabled).toBe(false);
  });

  it("clears old corrections on remote invalidation before allowing another action", async () => {
    const fake = fixture(); const view = open(fake);
    await domScreen.findByRole("button", { name: "Rimuovi 1 Sacher" });
    fake.quote.mockImplementation(() => new Promise<IndividualQuote>(() => undefined));
    view.rerender(<IndividualOrderingScreen api={fake.api} contactApi={savedCustomerContact} view="checkout" refreshVersion={1} />);
    expect(domScreen.queryByRole("button", { name: "Rimuovi 1 Sacher" })).toBeNull();
    expect(saved()).toEqual(draft); expect(fake.checkout).not.toHaveBeenCalled();
  });

  it("does not offer an action whose availability snapshot belongs to another draft", async () => {
    const fake = fixture(); fake.quote.mockRejectedValue(conflict({ ...draft, lines: [{ ...draft.lines[0]!, notes: "Superata" }, draft.lines[1]!] }));
    open(fake); await domWaitFor(() => expect(fake.quote).toHaveBeenCalled());
    await domScreen.findAllByText(/carrello|disponibil|prodott/i);
    expect(domScreen.queryByRole("button", { name: "Rimuovi 1 Sacher" })).toBeNull();
    expect(saved()).toEqual(draft);
  });

  it.each(["inventory_changed", "product_unavailable"])("offers cart correction instead of reload when %s has no safe details", async code => {
    const fake = fixture(); fake.quote.mockRejectedValue({ code }); open(fake);
    await domWaitFor(() => expect(fake.quote).toHaveBeenCalled());
    await domScreen.findAllByText(/carrello|disponibil|prodott/i);
    expect(domScreen.queryByRole("button", { name: "Riprova caricamento" })).toBeNull();
    expect(domScreen.queryByRole("button", { name: "Riprova verifica" })).toBeNull();
    expect(domScreen.getAllByRole("link").some(link => link.getAttribute("href") === "/ordina/carrello")).toBe(true);
  });

  it("offers technical verification retry and rechecks without submitting", async () => {
    const fake = fixture(); fake.quote.mockRejectedValueOnce({ code: "service_unavailable" });
    fake.quote.mockImplementation(async cart => quoteFor(cart)); open(fake);
    domFireEvent.click(await domScreen.findByRole("button", { name: "Riprova verifica" }));
    await domWaitFor(() => expect(confirm().disabled).toBe(false));
    expect(fake.quote).toHaveBeenCalledTimes(2); expect(fake.checkout).not.toHaveBeenCalled(); expect(saved()).toEqual(draft);
  });

  it("preserves the original uncertain attempt and never offers quantity removal during recovery", async () => {
    const fake = fixture(); fake.quote.mockImplementation(async cart => quoteFor(cart)); open(fake);
    await domWaitFor(() => expect(confirm().disabled).toBe(false));
    fake.checkout.mockRejectedValue(new TypeError("Risposta persa")); domFireEvent.click(confirm());
    const recover = await domScreen.findByRole("button", { name: "Recupera tentativo ordine" });
    const original = copy(fake.checkout.mock.calls[0]?.[0]) as IndividualCheckout;
    fake.quote.mockRejectedValue(conflict());
    expect(domScreen.queryByRole("button", { name: /Rimuovi \d/ })).toBeNull(); domFireEvent.click(recover);
    await domWaitFor(() => expect(fake.checkout).toHaveBeenCalledTimes(2));
    expect(fake.checkout.mock.calls[1]?.[0]).toEqual(original); expect(saved()).toEqual(draft);
  });
});

describe("availability error HTTP transport", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("preserves valid public availability details on the client error", async () => {
    const details = availability(); vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      code: "inventory_changed", message: "Scorte insufficienti", availability: details
    }), { status: 409 })));
    await expect(createIndividualApi().quote(draft)).rejects.toMatchObject({ code: "inventory_changed", availability: details });
  });

  it.each([null, { storeId: store.id, lines: draft.lines, issues: [{ lineIndex: 99, productId: "sacher", name: "Sacher", requestedQuantity: 2, availableQuantity: 1, reason: "quantity" }] },
    { storeId: store.id, lines: draft.lines, issues: [{ lineIndex: 0, productId: "sacher", name: "Sacher", requestedQuantity: 2, availableQuantity: -1, reason: "quantity" }] }])("does not expose malformed correction details %#", async details => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "inventory_changed", message: "Scorte insufficienti", availability: details }), { status: 409 })));
      try { await createIndividualApi().quote(draft); throw new Error("Richiesta non rifiutata"); } catch (failure) {
        expect(failure).toMatchObject({ code: "inventory_changed" });
        expect(failure && typeof failure === "object" && "availability" in failure ? failure.availability : undefined).toBeUndefined();
      }
    });
});
