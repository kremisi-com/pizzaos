import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { emptyPizzaCatalog, materializePizzaMenu, type IndividualApi, type IndividualCart, type IndividualProduct, type IndividualStore } from "@pizzaos/domain";
import { resetIndividualCart } from "../composition/shared-cart-bootstrap";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";

const draftKey = "pizzaos.individual-cart.v1";
const pizza: IndividualProduct = { id: "pizza", name: "Margherita", description: "Pomodoro e mozzarella", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] };

function fixture(products: IndividualProduct[] = [pizza]) {
  const store: IndividualStore = {
    id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
    ingredients: [], deliveryBands: [], products,
    slots: [{ id: "sera", startsAt: "2030-11-05T19:00:00.000Z", capacity: 20 }]
  };
  const unexpected = async (): Promise<never> => { throw new Error("Operazione non prevista prima del preventivo"); };
  const api: IndividualApi = {
    session: async () => ({ actor: null, superadmin: false, storeIds: [] }),
    stores: async () => [store], catalog: async () => store,
    orders: async () => [], quote: vi.fn(unexpected), checkout: vi.fn(unexpected),
    reconcile: unexpected, action: unexpected, notes: unexpected,
    saveStore: async next => next, invite: async () => undefined,
  };
  return { store, api };
}

function seed(lines: IndividualCart["lines"] = [{ productId: "pizza", quantity: 2, optionIds: [], notes: "" }]) {
  const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines };
  window.localStorage.setItem(draftKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
}

function persistedCart(): IndividualCart {
  const raw = window.localStorage.getItem(draftKey);
  return raw ? (JSON.parse(raw) as { cart: IndividualCart }).cart : { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [] };
}

beforeEach(() => { cleanupDom(); window.localStorage.clear(); });
afterEach(cleanupDom);

describe("contratto della vista carrello individuale", () => {
  it("salta il secondo polling mentre la lettura del carrello dura dodici secondi", async () => {
    const { api } = fixture();
    api.session = async () => ({ actor: { id: "cliente", name: "Cliente", email: "cliente@example.test" }, superadmin: false, storeIds: [] });
    const orders = vi.spyOn(api, "orders");
    seed();
    const view = renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByText("Margherita");
    vi.useFakeTimers();
    try {
      orders.mockImplementationOnce(async () => {
        await new Promise(resolve => setTimeout(resolve, 12000));
        return [];
      });
      const poll = (version: number) => view.rerender(<IndividualOrderingScreen api={api} view="cart" orderPoll={version} />);
      poll(1);
      expect(orders).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      poll(2);
      expect(orders).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      poll(3);
      expect(orders).toHaveBeenCalledTimes(3);
      expect(persistedCart().lines[0].quantity).toBe(2);
    } finally { vi.useRealTimers(); }
  });

  it("il polling degli ordini conserva quantità e note del carrello senza ricaricare il menu", async () => {
    const { api } = fixture();
    api.session = async () => ({ actor: { id: "cliente", name: "Cliente", email: "cliente@example.test" }, superadmin: false, storeIds: [] });
    const orders = vi.spyOn(api, "orders");
    const catalog = vi.spyOn(api, "catalog");
    seed([{ productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotta" }]);
    const rendered = renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByText("Margherita");
    const before = persistedCart();
    const reads = catalog.mock.calls.length;
    rendered.rerender(<IndividualOrderingScreen api={api} view="cart" orderPoll={1} />);
    await domWaitFor(() => expect(orders).toHaveBeenCalledTimes(2));
    expect(catalog.mock.calls.length).toBe(reads);
    expect(persistedCart()).toEqual(before);
    expect(domScreen.getByText("Margherita")).toBeTruthy();
  });

  it("al ritorno sulla scheda rilegge il listino senza inviare ordini o rinnovare il prezzo", async () => {
    const { api, store } = fixture();
    seed();
    const readPrices = vi.fn<NonNullable<IndividualApi["cartPrices"]>>().mockResolvedValue({
      revision: "reserved", expiresAt: new Date(Date.now() + 900_000).toISOString(),
      canExtend: true, reviewRequired: false, catalog: store, changes: []
    });
    api.cartPrices = readPrices;
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("timer");
    const { priceToken, lines } = persistedCart();
    expect(priceToken).toBeTruthy();
    readPrices.mockClear();
    act(() => { window.dispatchEvent(new Event("focus")); });
    await domWaitFor(() => expect(readPrices).toHaveBeenCalledWith("roma", { token: priceToken, action: "read", lines }));
    expect(readPrices).toHaveBeenCalledTimes(1);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("ripristina il prezzo del carrello e chiede conferma del prezzo corrente dopo la scadenza", async () => {
    const { api, store } = fixture([{ ...pizza, priceCents: 1000 }]);
    const token = "1b67718a-26cb-4fa9-afea-e1d9cff38967";
    const lines = [{ productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotta" }];
    seed(lines);
    const raw = JSON.parse(window.localStorage.getItem(draftKey) ?? "{}") as { cart: IndividualCart };
    window.localStorage.setItem(draftKey, JSON.stringify({ ...raw, cart: { ...raw.cart, priceToken: token } }));
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const readPrices = vi.fn<NonNullable<IndividualApi["cartPrices"]>>()
      .mockResolvedValueOnce({ revision: "reserved", expiresAt, canExtend: true, reviewRequired: false,
        catalog: { ...store, products: [pizza] }, changes: [], lineAmounts: [{ lineIndex: 0, unitCents: 800 }] })
      .mockResolvedValueOnce({ revision: "expired", expiresAt: new Date(Date.now() - 1000).toISOString(), canExtend: false, reviewRequired: true,
        catalog: store, changes: [{ productId: "pizza", name: pizza.name, lineIndex: 0, previousUnitCents: 800, currentUnitCents: 1000 }] })
      .mockResolvedValue({ revision: "fresh", expiresAt, canExtend: true, reviewRequired: false, catalog: store, changes: [] });
    api.cartPrices = readPrices;
    const rendered = renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("timer");
    expect(domScreen.getAllByText(/16,00\s*€/).length).toBeGreaterThan(0);
    expect(readPrices).toHaveBeenCalledWith("roma", { token, action: "read", lines });
    expect(domScreen.queryByRole("region", { name: "Verifica del carrello" })).toBeNull();
    expect(domScreen.queryByRole("dialog")).toBeNull();
    expect(domScreen.queryByRole("button", { name: /Proroga/ })).toBeNull();
    rendered.rerender(<IndividualOrderingScreen api={api} view="cart" refreshVersion={1} />);
    await domScreen.findByText(/Prima 8,00\s*€ · Ora 10,00\s*€/);
    expect(domScreen.queryByRole("dialog")).toBeNull();
    expect(domScreen.getByRole("timer").textContent).toBe("00:00");
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Conferma gli aggiornamenti" }));
    await domScreen.findByRole("link", { name: /Vai al checkout/ });
    expect(readPrices).toHaveBeenCalledWith("roma", { token, action: "renew", revision: "expired", lines });
    expect(domScreen.getAllByText(/20,00\s*€/).length).toBeGreaterThan(0);
    expect(persistedCart()).toMatchObject({ priceToken: token, lines });
  });

  it.each([false, true])("riconcilia la conferma interrotta con commit=%s prima di permettere un altro invio", async committed => {
    const { api, store } = fixture();
    const token = "1b67718a-26cb-4fa9-afea-e1d9cff38967";
    seed();
    const cart = persistedCart();
    window.localStorage.setItem(draftKey, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: { ...cart, priceToken: token } }));
    const expired = { revision: "expired", expiresAt: new Date(Date.now() - 1000).toISOString(), canExtend: false,
      reviewRequired: true, catalog: store, changes: [] };
    const fresh = { ...expired, revision: "fresh", expiresAt: new Date(Date.now() + 900_000).toISOString(), reviewRequired: false };
    let reconcile!: (value: typeof expired) => void;
    const read = vi.fn<NonNullable<IndividualApi["cartPrices"]>>()
      .mockResolvedValueOnce(expired)
      .mockRejectedValueOnce(new Error("Risposta interrotta"))
      .mockImplementationOnce(() => new Promise(resolve => { reconcile = resolve; }))
      .mockResolvedValue(fresh);
    api.cartPrices = read;
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    domFireEvent.click(await domScreen.findByRole("button", { name: "Conferma gli aggiornamenti" }));
    await domWaitFor(() => expect(read).toHaveBeenCalledTimes(3));
    expect(domScreen.getByRole("button", { name: "Conferma gli aggiornamenti" }).hasAttribute("disabled")).toBe(true);
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
    expect(domScreen.queryByRole("dialog")).toBeNull();
    reconcile(committed ? fresh : expired);
    if (!committed) {
      await domWaitFor(() => expect(domScreen.getByRole("button", { name: "Conferma gli aggiornamenti" }).hasAttribute("disabled")).toBe(false));
      expect(domScreen.getByRole("alert").textContent).toContain("Non è stato possibile completare");
      domFireEvent.click(domScreen.getByRole("button", { name: "Conferma gli aggiornamenti" }));
    }
    await domScreen.findByRole("link", { name: /Vai al checkout/ });
    expect(read).toHaveBeenCalledTimes(committed ? 3 : 4);
    expect(persistedCart().lines).toEqual(cart.lines);
  });

  it("mostra il carrello anche mentre lo storico autenticato resta in attesa", async () => {
    const { api } = fixture();
    api.session = async () => ({ actor: { id: "customer", name: "Cliente", email: "customer@example.test" }, superadmin: false, storeIds: [] });
    api.orders = vi.fn(() => new Promise<Awaited<ReturnType<IndividualApi["orders"]>>>(() => {}));
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("button", { name: "Aumenta quantità Margherita" });
    expect(domScreen.queryByText("Caricamento del menu…")).toBeNull();
    expect(persistedCart().lines[0].quantity).toBe(2);
  });

  it("attende il catalogo senza mostrare identificativi o false indisponibilità", async () => {
    const { api, store } = fixture();
    let resolveCatalog!: (store: IndividualStore) => void;
    api.catalog = vi.fn(() => new Promise<IndividualStore>(resolve => { resolveCatalog = resolve; }));
    seed([{ productId: "pizza", quantity: 1, optionIds: ["olive"], notes: "Ben cotta" }]);
    const saved = window.localStorage.getItem(draftKey);
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domWaitFor(() => expect(api.catalog).toHaveBeenCalled());
    expect(domScreen.getByText("Caricamento del menu…")).toBeTruthy();
    expect(domScreen.queryByText("pizza")).toBeNull();
    expect(domScreen.queryByText(/non più/)).toBeNull();
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
    expect(window.localStorage.getItem(draftKey)).toBe(saved);
    resolveCatalog({ ...store, products: [{ ...pizza, options: [{ id: "olive", name: "Olive", priceCents: 100, ingredients: {} }] }] });
    await domScreen.findByLabelText("Note per Margherita");
    expect(domScreen.getByText("Olive")).toBeTruthy();
    expect(domScreen.queryByText(/non più/)).toBeNull();
    expect(persistedCart().lines[0].notes).toBe("Ben cotta");
  });

  it("riprova il catalogo dopo un errore senza perdere il draft", async () => {
    const { api, store } = fixture();
    api.catalog = vi.fn().mockRejectedValueOnce(new Error("Catalogo irraggiungibile")).mockResolvedValue(store);
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("alert");
    expect(domScreen.queryByText(/Prodotto non più/)).toBeNull();
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Riprova caricamento" }));
    await domScreen.findByLabelText("Note per Margherita");
    expect(api.catalog).toHaveBeenCalledTimes(2);
    expect(persistedCart().lines[0].quantity).toBe(2);
  });

  it("non espone l'identificativo tecnico di un prodotto realmente rimosso", async () => {
    const { api } = fixture([]);
    seed([{ productId: "internal-product-id", quantity: 1, optionIds: [], notes: "Ben cotta" }]);
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("heading", { name: "Prodotto non più nel menu" });
    expect(document.body.textContent).not.toContain("internal-product-id");
    expect((domScreen.getByLabelText("Note per Prodotto non più nel menu") as HTMLInputElement).value).toBe("Ben cotta");
    domFireEvent.click(domScreen.getByRole("button", { name: /^Rimuovi$/ }));
    await domWaitFor(() => expect(persistedCart().lines).toEqual([]));
  });

  it("nasconde al checkout le avvertenze del menu già salvate", async () => {
    const { api, store } = fixture();
    const kitchenNotice = "Avvertenza cucina salvata nel menu";
    store.menu = { id: "menu", name: "Menu", kitchenNotice, sections: [] };
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="checkout" />);
    await domScreen.findByText(/Prima fascia disponibile:/);
    expect(domScreen.queryByText(kitchenNotice)).toBeNull();
  });

  it("mostra il draft e il subtotale stimato senza catalogo né preventivo implicito", async () => {
    const { api } = fixture();
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("button", { name: "Aumenta quantità Margherita" });
    expect(domScreen.getAllByText("Margherita").length).toBeGreaterThan(0);
    expect(domScreen.getAllByText(/16,00\s*€/).length).toBeGreaterThanOrEqual(2);
    expect(domScreen.getByText(/subtotale/i)).toBeTruthy();
    expect(domScreen.getByText(/totale stimato/i)).toBeTruthy();
    expect(domScreen.queryByRole("button", { name: "Aggiungi Margherita" })).toBeNull();
    expect(domScreen.queryByRole("region", { name: "Consegna e pagamento" })).toBeNull();
    expect(domScreen.getByRole("link", { name: /Vai al checkout/ }).getAttribute("href")).toBe("/ordina/checkout");
    expect(api.quote).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("aggiorna quantità e prezzo, conserva le modifiche al reload e rimuove diminuendo da uno", async () => {
    const { api } = fixture();
    seed();
    const page = renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    domFireEvent.click(await domScreen.findByRole("button", { name: "Aumenta quantità Margherita" }));
    await domWaitFor(() => expect(persistedCart().lines[0].quantity).toBe(3));
    expect(domScreen.getAllByText(/24,00\s*€/).length).toBeGreaterThanOrEqual(2);
    page.unmount();
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("button", { name: "Diminuisci quantità Margherita" });
    expect(domScreen.getAllByText(/24,00\s*€/).length).toBeGreaterThanOrEqual(2);
    for (let index = 0; index < 3; index++) domFireEvent.click(domScreen.getByRole("button", { name: "Diminuisci quantità Margherita" }));
    await domWaitFor(() => expect(persistedCart().lines).toEqual([]));
    expect(domScreen.getByRole("link", { name: /Sfoglia il menu/ }).getAttribute("href")).toBe("/ordina#il-menu");
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
  });

  it("una vista superata non ripristina le scelte dopo il reset del gruppo in un'altra scheda", async () => {
    const { api } = fixture();
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    const increase = await domScreen.findByRole("button", { name: "Aumenta quantità Margherita" });
    resetIndividualCart("roma");
    domFireEvent.click(increase);
    await domScreen.findByText(/Riapri il carrello prima di continuare/);
    expect(persistedCart().lines).toEqual([]);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it.each(["Rimuovi", "Svuota carrello"])("%s svuota il draft e impedisce il checkout", async action => {
    const { api } = fixture();
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("button", { name: "Aumenta quantità Margherita" });
    domFireEvent.click(domScreen.getByRole("button", { name: new RegExp(`^${action}(?: Margherita)?$`, "i") }));
    await domWaitFor(() => expect(persistedCart().lines).toEqual([]));
    expect(domScreen.getByRole("link", { name: /Sfoglia il menu/ })).toBeTruthy();
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
    expect(domScreen.queryByRole("button", { name: /Vai al checkout/ })).toBeNull();
  });

  it("conserva note e scelte di un prodotto non disponibile, consentendone la rimozione", async () => {
    const { api } = fixture([{ ...pizza, available: false, options: [{ id: "olive", name: "Olive", priceCents: 100, ingredients: {} }] }]);
    seed([{ productId: "pizza", quantity: 1, optionIds: ["olive"], notes: "Ben cotta" }]);
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByText(/non disponibile|esaurito/i);
    expect((domScreen.getByLabelText("Note per Margherita") as HTMLInputElement).value).toBe("Ben cotta");
    const warning = "Non inserire dati sanitari o informazioni relative ad allergie.";
    expect(domScreen.getAllByText(warning).length).toBeGreaterThan(0);
    expect(domScreen.getByLabelText("Note per Margherita").getAttribute("aria-description")).toBe(warning);
    expect(domScreen.getAllByText(/Olive/).length).toBeGreaterThan(0);
    domFireEvent.click(domScreen.getByRole("button", { name: /^Rimuovi(?: Margherita)?$/i }));
    await domWaitFor(() => expect(persistedCart().lines).toEqual([]));
  });

  it("include scelte ripetute nel prezzo di un prodotto Menu", async () => {
    const product: IndividualProduct = { ...pizza, id: "box", productType: "box", name: "Menu", priceCents: 500,
      meal: { steps: [{ id: "scelte", name: "Scelte", min: 0, max: 3, allowRepeat: true, alternatives: [{ productId: "olive", priceCents: 100 }] }] } };
    const { api } = fixture([product, { ...pizza, id: "olive", productType: "product", name: "Olive" }]);
    seed([{ productId: "box", quantity: 2, optionIds: [], mealSelections: [{ stepId: "scelte", productId: "olive", quantity: 2, removedIngredientIds: [], notes: "" }], notes: "" }]);
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("button", { name: "Aumenta quantità Menu" });
    expect(domScreen.getAllByText(/14,00\s*€/).length).toBeGreaterThanOrEqual(2);
  });

  it("include il sovrapprezzo dell'impasto nella stima Pizza", async () => {
    const component = (id: string, name: string, priceCents = 0) => ({ id, name, description: "", priceCents, available: true, ingredients: {} });
    const catalog = emptyPizzaCatalog();
    catalog.doughs = [component("classico", "Classico"), component("integrale", "Integrale", 120)];
    catalog.bases = [component("rossa", "Rossa")];
    catalog.formats = [component("tonda", "Tonda")];
    catalog.tastes = [{ id: "pizza", name: "Margherita", description: "", priceCents: 800, available: true,
      standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda",
      doughIds: ["classico", "integrale"], baseIds: ["rossa"], formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] }];
    const menu = materializePizzaMenu({ id: "menu", name: "Menu", sections: [], products: [], pizzaCatalog: catalog });
    const { api, store } = fixture(menu.products);
    store.menu = menu;
    seed([{ productId: "pizza", kind: "pizza_taste", quantity: 2, optionIds: [], notes: "", selections: [
      { optionId: "dough:integrale", quantity: 1 }, { optionId: "base:rossa", quantity: 1 }, { optionId: "format:tonda", quantity: 1 }
    ] }]);
    renderDom(<IndividualOrderingScreen api={api} view="cart" />);
    await domScreen.findByRole("button", { name: "Aumenta quantità Margherita" });
    expect(domScreen.getAllByText(/18,40\s*€/).length).toBeGreaterThanOrEqual(2);
  });

  it("apre direttamente consegna e pagamento con lo stesso draft nella vista checkout", async () => {
    const { api } = fixture();
    api.session = async () => ({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] });
    seed();
    renderDom(<IndividualOrderingScreen api={api} view="checkout" />);
    await domScreen.findByRole("region", { name: "Consegna e pagamento" });
    await domScreen.findByLabelText("Come paghi?");
    expect(domScreen.queryByRole("heading", { name: "I tuoi ordini" })).toBeNull();
    expect(domScreen.queryByRole("button", { name: "Aggiorna ordini" })).toBeNull();
    expect(domScreen.getByLabelText("Modalità")).toBeTruthy();
    expect(domScreen.queryByRole("button", { name: "Aggiungi Margherita" })).toBeNull();
    expect(domScreen.getByRole("link", { name: /Menu$/ }).getAttribute("href")).toBe("/ordina#il-menu");
    expect(persistedCart().lines[0].quantity).toBe(2);
    expect(api.checkout).not.toHaveBeenCalled();
  });
});
