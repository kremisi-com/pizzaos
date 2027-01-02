import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndividualApi, IndividualStore, InventoryApi, InventoryMutation, StoreProfileApi } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { IndividualOperationsShell } from "../composition/individual-operations-shell";
import { AdminToastProvider } from "../composition/admin-toast";
import { rememberActiveStore } from "../composition/active-store";

const { create, refresh, poll } = vi.hoisted(() => ({ create: vi.fn(), poll: { current: undefined as (() => void) | undefined }, refresh: { current: undefined as (() => void) | undefined } }));
vi.mock("../composition/api/individual-api", () => ({ createIndividualApi: create }));
vi.mock("../composition/use-pilot-updates", () => ({
  usePilotUpdates: (_scopes: unknown, onSignals: (signals: readonly unknown[]) => void, _rider: boolean, onPoll: () => void) => {
    poll.current = onPoll;
    refresh.current = () => onSignals([]);
    return "live";
  }
}));

function reorderObjectKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(item => reorderObjectKeys(item)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorderObjectKeys(item)])) as T;
  }
  return value;
}

const conflict = () => Object.assign(new Error("La configurazione è cambiata. Ricarica la sede e ripeti la modifica."), { code: "revision_conflict" });

function fixture(initial: Partial<IndividualStore> = {}, response: (store: IndividualStore) => IndividualStore = store => store, otherStores: IndividualStore[] = [], orders: IndividualApi["orders"] = async () => []) {
  let current: IndividualStore = {
    id: "roma", name: "Roma", address: "Via Roma 10", latitude: 41.9, longitude: 12.5,
    configurationRevision: "original", acceptingOrders: true,
    ingredients: [{ id: "farina", name: "Farina", stock: 10 }], products: [], slots: [], deliveryBands: [],
    ...initial
  };
  const unexpected = async (): Promise<never> => { throw new Error("Operazione imprevista"); };
  const saveStore = vi.fn<IndividualApi["saveStore"]>(unexpected);
  const catalog = vi.fn<IndividualApi["catalog"]>(async storeId => {
    const found = storeId === current.id ? current : otherStores.find(store => store.id === storeId);
    if (!found) throw new Error("Sede fixture inesistente");
    return structuredClone(found);
  });
  const saveInventory = vi.fn<InventoryApi["saveInventory"]>(async (storeId, mutation) => {
    expect(storeId).toBe(current.id);
    const next = structuredClone(current);
    for (const update of mutation.updates) {
      const ingredient = next.ingredients.find(item => item.id === update.ingredientId);
      if (!ingredient) throw conflict();
      for (const key of ["name", "stock", "food", "extra"] as const) {
        const change = update.changes[key];
        if (!change) continue;
        let actual: unknown = ingredient[key];
        if (key === "food") actual ??= { contains: [], mayContain: [] };
        if (key === "extra") {
          const extra = ingredient.extra;
          actual = extra ? Object.fromEntries(Object.entries(extra).filter(([field]) => field !== "order")) : null;
        }
        try { expect(actual).toEqual(change.expected); } catch { throw conflict(); }
      }
      if (update.changes.name) ingredient.name = update.changes.name.value;
      if (update.changes.stock) ingredient.stock = update.changes.stock.value;
      if (update.changes.food) ingredient.food = update.changes.food.value;
      if (update.changes.extra) {
        const value = update.changes.extra.value;
        ingredient.extra = value === null ? undefined : { ...value, ...(ingredient.extra?.order === undefined ? {} : { order: ingredient.extra.order }) };
      }
    }
    for (const creation of mutation.creations) {
      if (next.ingredients.some(item => item.id === creation.id)) throw conflict();
      next.ingredients.push(structuredClone(creation));
    }
    for (const change of mutation.extraOrder ?? []) {
      const ingredient = next.ingredients.find(item => item.id === change.ingredientId);
      if (!ingredient?.extra || (ingredient.extra.order ?? null) !== change.expected) throw conflict();
      ingredient.extra.order = change.value;
    }
    current = { ...next, configurationRevision: "saved" };
    return response(structuredClone(current));
  });
  const saveProfile = vi.fn<StoreProfileApi["saveProfile"]>(async input => {
    expect(input).not.toHaveProperty("ingredients");
    expect(input).not.toHaveProperty("products");
    expect(input).not.toHaveProperty("menu");
    current = { ...current, ...input, configurationRevision: "saved" };
    return response(structuredClone(current));
  });
  const api: IndividualApi & InventoryApi & StoreProfileApi = {
    session: async () => ({ actor: { id: "staff", name: "Operatore", email: "staff@example.test" }, superadmin: false, storeIds: ["roma", ...otherStores.map(store => store.id)] }),
    stores: async () => [structuredClone(current), ...structuredClone(otherStores)], catalog, orders, saveStore, saveInventory, saveProfile, suggestQuantities: async () => [], suggestAllergens: async () => [{ ingredientId: "farina", name: "Farina", food: { contains: ["Glutine"], mayContain: [] } }],
    quote: unexpected, checkout: unexpected, reconcile: unexpected, action: unexpected, notes: unexpected, invite: unexpected
  };
  create.mockReturnValue(Object.assign(api, { setup: async () => ({ settings: { departments: [] } }) }));
  renderDom(<AdminToastProvider><IndividualOperationsShell /></AdminToastProvider>);
  return { api, saveStore, saveInventory, saveProfile, catalog,
    change: (change: Partial<IndividualStore>) => { current = { ...current, ...change }; },
    snapshot: () => structuredClone(current)
  };
}

beforeEach(() => { window.localStorage.clear(); window.history.replaceState(null, "", "/operazioni/magazzino"); });
afterEach(() => { cleanupDom(); vi.clearAllMocks(); vi.restoreAllMocks(); refresh.current = undefined; });

async function changeStock(value: string) {
  const stock = await domScreen.findByLabelText<HTMLInputElement>("Scorta Farina");
  domFireEvent.change(stock, { target: { value } });
  domFireEvent.blur(stock);
  return stock;
}

function stockMutation(expected: number | null, value: number | null): InventoryMutation {
  return { updates: [{ ingredientId: "farina", changes: { stock: { expected, value } } }], creations: [] };
}

async function confirmAi() {
  domFireEvent.click(await domScreen.findByRole("button", { name: "Allergeni AI" }));
  domFireEvent.click(domScreen.getByRole("checkbox", { name: "Farina" }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Genera Tramite AI" }));
  domFireEvent.click(await domScreen.findByRole("checkbox", { name: "Verificato Farina" }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Conferma e salva" }));
}

describe("riconnessione della coda dopo la perdita della sede", () => {
  it("ricontrolla la sede quando la rete torna prima dell'errore iniziale", async () => {
    const orders = vi.fn<IndividualApi["orders"]>(async () => []);
    const { api } = fixture({}, store => store, [], orders);
    let fail!: (reason: Error) => void;
    const stores = vi.spyOn(api, "stores").mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await act(async () => {});
    expect(stores).toHaveBeenCalledTimes(1);
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await act(async () => { fail(new TypeError("Connessione interrotta")); });
    expect(stores).toHaveBeenCalledTimes(2);
    expect(orders).toHaveBeenCalledWith("roma");
    await domScreen.findByLabelText("Scorta Farina");
  });

  it.each([401, 403])("nasconde la comanda alla revoca durante il polling (%s)", async status => {
    window.history.replaceState(null, "", "/operazioni/ordini");
    const orders = vi.fn<IndividualApi["orders"]>().mockResolvedValueOnce([{
      id: "test-1", storeId: "roma", customerId: "alice", revision: 1,
      contact: { name: "Alice", email: "alice@example.test", phone: "3331234567" },
      cart: { storeId: "roma", mode: "pickup", slotId: "slot", notes: "", lines: [] },
      quote: { fingerprint: "q", subtotalCents: 800, deliveryCents: 0, totalCents: 800, slotId: "slot",
        slotStartsAt: "2026-11-27T20:00:00.000Z", lines: [] },
      createdAt: "2026-11-27T18:00:00.000Z", submittedAt: "2026-11-27T18:00:00.000Z",
      status: "awaiting_acceptance", payment: "cash_due", method: "cash", notes: "",
      acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
      unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0,
    }]).mockRejectedValue(Object.assign(new Error("Accesso revocato"), { status }));
    fixture({}, store => store, [], orders);
    const name = "Apri ordine test-1 di Alice";
    await domScreen.findByRole("button", { name });
    await act(async () => { poll.current?.(); });
    expect(orders).toHaveBeenCalledTimes(2);
    expect(domScreen.queryByRole("button", { name })).toBeNull();
    expect(domScreen.queryByRole("link", { name: "Visualizzazione Operativa" })).toBeNull();
  });

  it("recupera la sede della scheda anche se un'altra scheda ha cambiato preferenza", async () => {
    const orders = vi.fn<IndividualApi["orders"]>(async () => []);
    const { api } = fixture({}, store => store, [{
      id: "altra", name: "Altra", latitude: 0, longitude: 0, acceptingOrders: true,
      ingredients: [], products: [], slots: [], deliveryBands: [],
    }], orders);
    await domScreen.findByLabelText("Scorta Farina");
    vi.spyOn(api, "stores").mockRejectedValueOnce(new TypeError("Connessione interrotta"));
    await act(async () => { refresh.current?.(); });
    rememberActiveStore("altra");
    orders.mockClear();
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(orders).toHaveBeenCalledWith("roma");
  });

  it.each([true, false])("ricontrolla i permessi prima di riaprire, accesso %s", async allowed => {
    const orders = vi.fn<IndividualApi["orders"]>(async () => []);
    const { api } = fixture({}, store => store, [], orders);
    await domScreen.findByLabelText("Scorta Farina");
    const session = vi.spyOn(api, "session");
    vi.spyOn(api, "stores").mockRejectedValueOnce(new TypeError("Connessione interrotta"));
    await act(async () => { refresh.current?.(); });
    expect(domScreen.queryByLabelText("Scorta Farina")).toBeNull();
    orders.mockClear();
    if (!allowed) session.mockResolvedValue({ actor: null, storeIds: [], superadmin: false });
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(session).toHaveBeenCalledTimes(2);
    if (allowed) {
      expect(orders).toHaveBeenCalledWith("roma");
      await domScreen.findByLabelText("Scorta Farina");
    } else {
      expect(orders).not.toHaveBeenCalled();
      expect(domScreen.queryByLabelText("Scorta Farina")).toBeNull();
    }
  });

  it("una lettura tardiva non ripristina una sede revocata", async () => {
    const { api, snapshot } = fixture();
    await domScreen.findByLabelText("Scorta Farina");
    let finish!: (stores: IndividualStore[]) => void;
    vi.spyOn(api, "stores").mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([]);
    await act(async () => { refresh.current?.(); });
    await act(async () => { refresh.current?.(); });
    expect(domScreen.queryByLabelText("Scorta Farina")).toBeNull();
    await act(async () => { finish([snapshot()]); });
    expect(domScreen.queryByLabelText("Scorta Farina")).toBeNull();
  });
});

describe("salvataggio configurazione dalla bozza operatore", () => {
  it("attende il risultato della coda lenta prima del polling successivo", async () => {
    vi.useFakeTimers();
    try {
      const orders = vi.fn<IndividualApi["orders"]>(async () => {
        await new Promise(resolve => setTimeout(resolve, 12000));
        return [];
      });
      await act(async () => { fixture({}, store => store, [], orders); });
      expect(orders).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); poll.current?.(); });
      expect(orders).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); poll.current?.(); });
      expect(orders).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("il polling della coda non azzera la modifica locale del magazzino", async () => {
    const f = fixture();
    const field = await domScreen.findByLabelText<HTMLInputElement>("Scorta Farina");
    domFireEvent.change(field, { target: { value: "22" } });
    const count = f.catalog.mock.calls.length;
    expect(poll.current).toBeDefined();
    poll.current?.();
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    expect(f.catalog.mock.calls.length).toBe(count);
    expect(domScreen.getByLabelText<HTMLInputElement>("Scorta Farina").value).toBe("22");
  });

  it("riconcilia la conferma AI persa e riallinea l’indirizzo remoto senza duplicare il PUT", async () => {
    const f = fixture({}, () => { throw new TypeError("Connessione interrotta"); });
    await domScreen.findByLabelText("Scorta Farina");
    f.change({ address: "Via Nuova 2" });
    await confirmAi();
    await domScreen.findByText("Configurazione salvata.");
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(f.saveInventory.mock.calls[0][1].updates[0]).toMatchObject({ expectedName: "Farina", changes: { food: { value: { contains: ["Glutine"] } } } });
    expect(domScreen.getByRole<HTMLButtonElement>("button", { name: "Allergeni AI" }).disabled).toBe(false);
  });

  it("ignora la conferma AI tardiva dopo il cambio di sede", async () => {
    const milano = { id: "milano", name: "Milano", latitude: 45, longitude: 9, acceptingOrders: true,
      ingredients: [{ id: "sale", name: "Sale", stock: 30 }], products: [], slots: [], deliveryBands: [] };
    const f = fixture({}, store => store, [milano]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let finish!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await confirmAi();
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    domFireEvent.change(domScreen.getByLabelText("Negozio Attivo"), { target: { value: "milano" } });
    await domScreen.findByLabelText("Scorta Sale");
    finish(f.snapshot());
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
    expect(domScreen.getByLabelText<HTMLInputElement>("Scorta Sale").value).toBe("30");
  });
  it("conserva il successo già mostrato quando un campo invariato perde di nuovo il focus", async () => {
    const f = fixture({}, reorderObjectKeys);
    const stock = await changeStock("12");
    const success = await domScreen.findByText("Configurazione salvata.");
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    stock.focus();
    domFireEvent.blur(stock);
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(domScreen.getByText("Configurazione salvata.")).toBe(success);
    expect(stock.value).toBe("12");
    expect(domScreen.queryByRole("button", { name: "Riprova salvataggio" })).toBeNull();
  });

  it("invia solo la scorta cambiata senza rileggere il catalogo o riscrivere la sede", async () => {
    const f = fixture();
    await domScreen.findByLabelText("Scorta Farina");
    const reads = f.catalog.mock.calls.length;
    f.change({ ingredients: [{ stock: 10, name: "Farina", id: "farina" }], contactPhone: "0612345", configurationRevision: "remote" });
    const stock = await changeStock("12");
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    expect(f.saveInventory).toHaveBeenCalledWith("roma", stockMutation(10, 12));
    expect(f.catalog).toHaveBeenCalledTimes(reads);
    expect(f.saveStore).not.toHaveBeenCalled();
    await domScreen.findByText("Configurazione salvata.");
    expect(f.snapshot()).toMatchObject({ contactPhone: "0612345", ingredients: [{ stock: 12 }] });
    expect(domScreen.getByLabelText("Scorta Farina")).toBe(stock);
    expect(stock.value).toBe("12");
  });

  it("usa la risposta canonica con chiavi riordinate nei salvataggi consecutivi", async () => {
    const f = fixture({}, reorderObjectKeys);
    const stock = await changeStock("12");
    await domScreen.findByText("Configurazione salvata.");
    domFireEvent.change(stock, { target: { value: "15" } });
    domFireEvent.blur(stock);
    stock.focus();
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(2));
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", stockMutation(12, 15)]);
    expect(domScreen.getByLabelText("Scorta Farina")).toBe(stock);
    expect(stock.value).toBe("15");
    expect(document.activeElement).toBe(stock);
  });

  it("conserva modifiche in coda e scorte remote indipendenti nella risposta canonica", async () => {
    const f = fixture({ ingredients: [{ id: "farina", name: "Farina", stock: 10 }, { id: "latte", name: "Latte", stock: 20 }] });
    let finish!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const stock = await changeStock("12");
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
    domFireEvent.change(stock, { target: { value: "15" } });
    domFireEvent.blur(stock);
    const name = domScreen.getByLabelText<HTMLInputElement>("Nome ingrediente 2");
    domFireEvent.change(name, { target: { value: "Latte intero" } });
    domFireEvent.blur(name);
    stock.focus();
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    const saved = f.snapshot();
    saved.configurationRevision = "first-saved";
    saved.ingredients[0].stock = 12;
    saved.ingredients[1].stock = 19;
    f.change(saved);
    finish(reorderObjectKeys(saved));
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(2));
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", { updates: [
      { ingredientId: "farina", changes: { stock: { expected: 12, value: 15 } } },
      { ingredientId: "latte", changes: { name: { expected: "Latte", value: "Latte intero" } } }
    ], creations: [] }]);
    await domScreen.findByText("Configurazione salvata.");
    expect(f.snapshot().ingredients).toMatchObject([{ stock: 15 }, { name: "Latte intero", stock: 19 }]);
    expect(domScreen.getByLabelText<HTMLInputElement>("Scorta Latte intero").value).toBe("19");
    expect(domScreen.getByLabelText("Scorta Farina")).toBe(stock);
    expect(document.activeElement).toBe(stock);
  });

  it("conserva il consumo remoto della scorta rinominando lo stesso ingrediente", async () => {
    const f = fixture();
    const name = await domScreen.findByLabelText("Nome ingrediente 1");
    const reads = f.catalog.mock.calls.length;
    f.change({ ingredients: [{ stock: 9, name: "Farina", id: "farina" }] });
    domFireEvent.change(name, { target: { value: "Farina 00" } });
    domFireEvent.blur(name);
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", { updates: [{ ingredientId: "farina", changes: { name: { expected: "Farina", value: "Farina 00" } } }], creations: [] }]);
    await domScreen.findByText("Configurazione salvata.");
    expect(f.snapshot().ingredients[0]).toMatchObject({ name: "Farina 00", stock: 9 });
    expect(domScreen.getByLabelText<HTMLInputElement>("Scorta Farina 00").value).toBe("9");
    expect(f.catalog).toHaveBeenCalledTimes(reads);
  });

  it("conserva le modifiche remote di un altro ingrediente senza includerlo nel comando", async () => {
    const f = fixture({ ingredients: [{ id: "farina", name: "Farina", stock: 10 }, { id: "latte", name: "Latte", stock: 20 }] });
    await domScreen.findByLabelText("Scorta Farina");
    f.change({ ingredients: [{ id: "farina", name: "Farina", stock: 10 }, { id: "latte", name: "Latte", stock: 19 }] });
    await changeStock("12");
    await domScreen.findByText("Configurazione salvata.");
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", stockMutation(10, 12)]);
    expect(f.snapshot().ingredients[1].stock).toBe(19);
  });

  it("protegge una variazione reale della scorta senza ritentare né rileggere", async () => {
    const f = fixture();
    await domScreen.findByLabelText("Scorta Farina");
    const reads = f.catalog.mock.calls.length;
    f.change({ ingredients: [{ stock: 9, name: "Farina", id: "farina" }], configurationRevision: "remote" });
    const stock = await changeStock("12");
    await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", stockMutation(10, 12)]);
    expect(f.catalog).toHaveBeenCalledTimes(reads);
    expect(f.snapshot().ingredients[0].stock).toBe(9);
    expect(stock.value).toBe("12");
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
  });

  it("accoda creazione e modifica in un unico batch dopo un salvataggio pendente", async () => {
    const f = fixture();
    let finish!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await changeStock("12");
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi ingrediente" }));
    const name = domScreen.getByLabelText("Nome ingrediente 2");
    domFireEvent.change(name, { target: { value: "Latte" } });
    domFireEvent.blur(name);
    await changeStock("15");
    const saved = f.snapshot();
    saved.ingredients[0].stock = 12;
    saved.configurationRevision = "saved";
    f.change(saved);
    finish(reorderObjectKeys(saved));
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(2));
    const mutation = f.saveInventory.mock.lastCall![1];
    expect(mutation.updates).toEqual(stockMutation(12, 15).updates);
    expect(mutation.creations).toHaveLength(1);
    expect(mutation.creations[0]).toMatchObject({ name: "Latte" });
    expect(mutation.creations[0].id).not.toBe("farina");
    await domScreen.findByText("Configurazione salvata.");
    expect(f.snapshot().ingredients).toHaveLength(2);
    expect(f.saveStore).not.toHaveBeenCalled();
  });

  it("separa il riordino extra dai dettagli commerciali e dalle scorte", async () => {
    const f = fixture({ ingredients: [
      { id: "farina", name: "Farina", stock: 10, extra: { enabled: true, priceCents: 100, dose: 1, order: 0 } },
      { id: "latte", name: "Latte", stock: 20, extra: { enabled: true, priceCents: 150, dose: 2, order: 1 } }
    ] });
    await domScreen.findByLabelText("Scorta Farina");
    const reads = f.catalog.mock.calls.length;
    domFireEvent.click(domScreen.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra" }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Sposta su Latte" }));
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", { updates: [], creations: [], extraOrder: [
      { ingredientId: "farina", expected: 0, value: 1 }, { ingredientId: "latte", expected: 1, value: 0 }
    ] }]);
    await domScreen.findByText("Configurazione salvata.");
    expect(f.catalog).toHaveBeenCalledTimes(reads);
    domFireEvent.click(domScreen.getByRole("button", { name: "Chiudi" }));
    const price = domScreen.getByLabelText("Prezzo extra Farina in euro");
    domFireEvent.change(price, { target: { value: "2" } });
    domFireEvent.blur(price);
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(2));
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", { updates: [{ ingredientId: "farina", changes: { extra: {
      expected: { enabled: true, priceCents: 100, dose: 1 }, value: { enabled: true, priceCents: 200, dose: 1 }
    } } }], creations: [] }]);
    expect(f.snapshot().ingredients[0]).toMatchObject({ stock: 10, extra: { order: 1, priceCents: 200 } });
  });

  it("mantiene significativo l'ordine degli array allergeni nel valore atteso", async () => {
    const f = fixture({ ingredients: [{ id: "farina", name: "Farina", stock: 10, food: { contains: ["Glutine", "Uova"], mayContain: [] } }] });
    await domScreen.findByLabelText("Scorta Farina");
    f.change({ ingredients: [{ id: "farina", name: "Farina", stock: 10, food: { contains: ["Uova", "Glutine"], mayContain: [] } }] });
    const summary = domScreen.getByText("Allergeni", { selector: "summary" });
    domFireEvent.click(summary);
    summary.parentElement!.setAttribute("open", "");
    const allergen = summary.parentElement!.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')!;
    domFireEvent.click(allergen);
    await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(f.saveInventory.mock.lastCall?.[1].updates[0].changes.food?.expected.contains).toEqual(["Glutine", "Uova"]);
    expect(f.snapshot().ingredients[0].food?.contains).toEqual(["Uova", "Glutine"]);
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
  });

  it("sospende e riprende la sede in contanti senza inviare i permessi al Profilo", async () => {
    window.history.replaceState(null, "", "/operazioni/profilo");
    const f = fixture({ cashOnly: true, cashAllowed: true });
    for (const acceptingOrders of [false, true]) {
      domFireEvent.click(await domScreen.findByLabelText("Accetta nuovi ordini"));
      await domWaitFor(() => expect(f.saveProfile.mock.lastCall?.[0].acceptingOrders).toBe(acceptingOrders));
      expect(f.saveProfile.mock.lastCall?.[0]).not.toHaveProperty("cashOnly");
      expect(f.saveProfile.mock.lastCall?.[0]).not.toHaveProperty("cashAllowed");
      expect(f.snapshot().cashOnly).toBe(true);
    }
    expect(f.saveProfile).toHaveBeenCalledTimes(2);
  });

  it("salva il Profilo senza ingredienti, prodotti o menu e conserva le scorte correnti", async () => {
    window.history.replaceState(null, "", "/operazioni/profilo");
    const f = fixture();
    const name = await domScreen.findByLabelText<HTMLInputElement>("Nome sede");
    f.change({ ingredients: [{ id: "farina", name: "Farina", stock: 9 }], cashAllowed: false, configurationRevision: "remote", contactPhone: "0612345" });
    domFireEvent.change(name, { target: { value: "Roma Centro" } });
    domFireEvent.blur(name);
    await domWaitFor(() => expect(f.saveProfile).toHaveBeenCalledTimes(1));
    expect(f.saveProfile.mock.lastCall?.[0]).toMatchObject({ name: "Roma Centro", configurationRevision: "remote", contactPhone: "0612345" });
    for (const field of ["ingredients", "products", "menu", "cashAllowed"]) expect(f.saveProfile.mock.lastCall?.[0]).not.toHaveProperty(field);
    await domScreen.findByText("Configurazione salvata.");
    expect(f.snapshot().ingredients[0].stock).toBe(9);
    expect(f.saveInventory).not.toHaveBeenCalled();
    expect(f.saveStore).not.toHaveBeenCalled();
    expect(domScreen.getByLabelText("Nome sede")).toBe(name);
  });

  it("mantiene la bozza quando il servizio rileva una modifica dopo la rilettura Profilo", async () => {
    window.history.replaceState(null, "", "/operazioni/profilo");
    const f = fixture();
    const name = await domScreen.findByLabelText<HTMLInputElement>("Nome sede");
    domFireEvent.change(name, { target: { value: "Bozza locale" } });
    f.saveProfile.mockRejectedValueOnce(conflict());
    domFireEvent.blur(name);
    await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    expect(name.value).toBe("Bozza locale");
    expect(f.saveProfile).toHaveBeenCalledTimes(1);
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
  });
});

describe("autosalvataggio: conflitti e risposte incerte", () => {
  it("ferma la coda quando il canonico modifica lo stesso nome digitato durante la scrittura", async () => {
    const f = fixture();
    let finish!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await changeStock("12");
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    const name = domScreen.getByLabelText<HTMLInputElement>("Nome ingrediente 1");
    domFireEvent.change(name, { target: { value: "Farina 00" } });
    domFireEvent.blur(name);
    const confirmed = f.snapshot();
    confirmed.ingredients[0] = { ...confirmed.ingredients[0], name: "Integrale", stock: 12 };
    confirmed.configurationRevision = "remote-name";
    f.change(confirmed);
    finish(reorderObjectKeys(confirmed));
    await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(name.value).toBe("Farina 00");
    expect(f.snapshot().ingredients[0]).toMatchObject({ name: "Integrale", stock: 12 });
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
  });
});

describe("autosalvataggio: riconciliazione e isolamento dell'editor", () => {
  it("rilegge prima del retry e riconosce una scrittura applicata con risposta perduta senza duplicarla", async () => {
    const f = fixture();
    await domScreen.findByLabelText("Scorta Farina");
    f.saveInventory.mockImplementationOnce(async () => {
      const saved = f.snapshot();
      saved.ingredients[0].stock = 12;
      saved.configurationRevision = "committed-without-response";
      f.change(saved);
      throw Object.assign(new Error("Esito del salvataggio non verificabile."), { uncertain: true });
    });
    const stock = await changeStock("12");
    const retry = await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    const reads = f.catalog.mock.calls.length;
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
    domFireEvent.click(retry);
    await domWaitFor(() => expect(f.catalog.mock.calls.length).toBeGreaterThan(reads));
    await domWaitFor(() => expect(domScreen.queryByRole("button", { name: "Riprova salvataggio" })).toBeNull());
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(stock.value).toBe("12");
    expect(f.snapshot().ingredients[0].stock).toBe(12);
  });

  it("una nuova modifica durante un errore incerto riconcilia la precedente prima di scrivere", async () => {
    const f = fixture();
    await domScreen.findByLabelText("Scorta Farina");
    f.saveInventory.mockImplementationOnce(async () => {
      const saved = f.snapshot();
      saved.ingredients[0].stock = 12;
      saved.configurationRevision = "committed-without-response";
      f.change(saved);
      throw Object.assign(new Error("Esito del salvataggio non verificabile."), { uncertain: true });
    });
    await changeStock("12");
    await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    const reads = f.catalog.mock.calls.length;
    const name = domScreen.getByLabelText<HTMLInputElement>("Nome ingrediente 1");
    domFireEvent.change(name, { target: { value: "Farina 00" } });
    domFireEvent.blur(name);
    await domWaitFor(() => expect(f.catalog.mock.calls.length).toBeGreaterThan(reads));
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(2));
    expect(f.catalog.mock.invocationCallOrder[reads]).toBeLessThan(f.saveInventory.mock.invocationCallOrder[1]);
    expect(f.saveInventory.mock.lastCall).toEqual(["roma", { updates: [{ ingredientId: "farina", changes: { name: { expected: "Farina", value: "Farina 00" } } }], creations: [] }]);
    await domWaitFor(() => expect(f.snapshot().ingredients[0]).toMatchObject({ name: "Farina 00", stock: 12 }));
    expect(name.value).toBe("Farina 00");
  });

  it("scarta una lettura tardiva e recupera l'invalidazione senza retrocedere il salvataggio canonico", async () => {
    const f = fixture();
    const stock = await domScreen.findByLabelText<HTMLInputElement>("Scorta Farina");
    const stale = f.snapshot();
    let finishRead!: (store: IndividualStore) => void;
    const reads = f.catalog.mock.calls.length;
    f.catalog.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
    expect(refresh.current).toBeDefined();
    refresh.current?.();
    await domWaitFor(() => expect(f.catalog).toHaveBeenCalledTimes(reads + 1));
    domFireEvent.change(stock, { target: { value: "15" } });
    domFireEvent.blur(stock);
    await domScreen.findByText("Configurazione salvata.");
    finishRead(stale);
    await domWaitFor(() => expect(f.catalog.mock.calls.length).toBeGreaterThanOrEqual(reads + 2));
    await domWaitFor(() => expect(domScreen.getByLabelText<HTMLInputElement>("Scorta Farina").value).toBe("15"));
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(f.snapshot().ingredients[0].stock).toBe(15);
  });

  it("una risposta della sede dismessa non cambia sede, campi o toast e non riapre la vecchia coda", async () => {
    const milano: IndividualStore = {
      id: "milano", name: "Milano", latitude: 45.4, longitude: 9.2, acceptingOrders: true,
      configurationRevision: "milano-original", ingredients: [{ id: "sale", name: "Sale", stock: 30 }], products: [], slots: [], deliveryBands: []
    };
    const f = fixture({}, store => store, [milano]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let finish!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const stock = await changeStock("12");
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    domFireEvent.change(stock, { target: { value: "15" } });
    domFireEvent.blur(stock);
    const selector = domScreen.getByLabelText<HTMLSelectElement>("Negozio Attivo");
    domFireEvent.change(selector, { target: { value: "milano" } });
    const salt = await domScreen.findByLabelText<HTMLInputElement>("Scorta Sale");
    const saved = f.snapshot();
    saved.ingredients[0].stock = 12;
    saved.configurationRevision = "roma-saved-late";
    f.change(saved);
    finish(saved);
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    expect(selector.value).toBe("milano");
    expect(domScreen.getByLabelText("Scorta Sale")).toBe(salt);
    expect(salt.value).toBe("30");
    expect(domScreen.queryByLabelText("Scorta Farina")).toBeNull();
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
  });

  it("la risposta della vecchia sede non invalida la lettura pendente della nuova sede", async () => {
    const milano: IndividualStore = {
      id: "milano", name: "Milano", latitude: 45.4, longitude: 9.2, acceptingOrders: true,
      configurationRevision: "milano-original", ingredients: [{ id: "sale", name: "Sale", stock: 30 }], products: [], slots: [], deliveryBands: []
    };
    const f = fixture({}, store => store, [milano]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let finishSave!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve; }));
    await changeStock("12");
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    let finishRead!: (store: IndividualStore) => void;
    f.catalog.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
    domFireEvent.change(domScreen.getByLabelText("Negozio Attivo"), { target: { value: "milano" } });
    await domWaitFor(() => expect(f.catalog.mock.lastCall?.[0]).toBe("milano"));
    const saved = f.snapshot();
    saved.ingredients[0].stock = 12;
    saved.configurationRevision = "roma-saved-late";
    f.change(saved);
    finishSave(saved);
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    finishRead(structuredClone(milano));
    const salt = await domScreen.findByLabelText<HTMLInputElement>("Scorta Sale");
    expect(salt.value).toBe("30");
    expect(domScreen.getByLabelText<HTMLSelectElement>("Negozio Attivo").value).toBe("milano");
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
  });
});

describe("autosalvataggio: invalidazione durante la scrittura", () => {
  it("attende la risposta della scrittura prima di recuperare una modifica remota successiva al commit", async () => {
    const f = fixture();
    const stock = await domScreen.findByLabelText<HTMLInputElement>("Scorta Farina");
    const reads = f.catalog.mock.calls.length;
    let finish!: (store: IndividualStore) => void;
    f.saveInventory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    domFireEvent.change(stock, { target: { value: "12" } });
    domFireEvent.blur(stock);
    await domWaitFor(() => expect(f.saveInventory).toHaveBeenCalledTimes(1));
    expect(refresh.current).toBeDefined();
    refresh.current?.();
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    expect(f.catalog).toHaveBeenCalledTimes(reads);
    const committed = f.snapshot();
    committed.ingredients[0].stock = 12;
    committed.configurationRevision = "committed";
    // The response describes our commit; the subsequent read observes a newer remote name.
    const remote = structuredClone(committed);
    remote.ingredients[0].name = "Integrale";
    remote.configurationRevision = "remote-after-commit";
    f.change(remote);
    finish(reorderObjectKeys(committed));
    await domWaitFor(() => expect(f.catalog.mock.calls.length).toBeGreaterThan(reads));
    await domWaitFor(() => expect(domScreen.getByLabelText<HTMLInputElement>("Nome ingrediente 1").value).toBe("Integrale"));
    expect(domScreen.getByLabelText<HTMLInputElement>("Scorta Integrale").value).toBe("12");
    expect(f.saveInventory).toHaveBeenCalledTimes(1);
    expect(f.catalog).toHaveBeenCalledTimes(reads + 1);
    expect(domScreen.queryByRole("button", { name: "Riprova salvataggio" })).toBeNull();
  });
});

describe("autosalvataggio: editor dismesso prima della scrittura", () => {
  it("non avvia il salvataggio Profilo se la rilettura termina dopo il cambio sede confermato", async () => {
    window.history.replaceState(null, "", "/operazioni/profilo");
    const milano: IndividualStore = {
      id: "milano", name: "Milano", latitude: 45.4, longitude: 9.2, acceptingOrders: true,
      configurationRevision: "milano-original", ingredients: [{ id: "sale", name: "Sale", stock: 30 }], products: [], slots: [], deliveryBands: []
    };
    const f = fixture({}, store => store, [milano]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const name = await domScreen.findByLabelText<HTMLInputElement>("Nome sede");
    const original = f.snapshot();
    const reads = f.catalog.mock.calls.length;
    let finishRead!: (store: IndividualStore) => void;
    f.catalog.mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
    domFireEvent.change(name, { target: { value: "Bozza Roma" } });
    domFireEvent.blur(name);
    await domWaitFor(() => expect(f.catalog).toHaveBeenCalledTimes(reads + 1));
    expect(f.saveProfile).not.toHaveBeenCalled();
    domFireEvent.change(domScreen.getByLabelText("Negozio Attivo"), { target: { value: "milano" } });
    await domWaitFor(() => expect(domScreen.getByLabelText<HTMLInputElement>("Nome sede").value).toBe("Milano"));
    finishRead(original);
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
    expect(f.saveProfile).not.toHaveBeenCalled();
    expect(domScreen.getByLabelText<HTMLInputElement>("Nome sede").value).toBe("Milano");
    expect(domScreen.getByLabelText<HTMLSelectElement>("Negozio Attivo").value).toBe("milano");
    expect(domScreen.queryByText("Configurazione salvata.")).toBeNull();
  });
});
