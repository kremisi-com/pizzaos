import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndividualApi, IndividualCart, IndividualLine, IndividualOrder, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { MenuLineEditor, OperationalMenu } from "../features/menu";
import { ProductPairings } from "../features/customization/components/product-pairings";
import { IndividualAdditions } from "../features/individual-ordering/components/individual-additions";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";
import { lineIssue } from "../features/menu/live-menu-model";

afterEach(cleanupDom);
beforeEach(() => { cleanupDom(); window.localStorage.clear(); });
function product(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", priceCents: 500, available: true, ingredients: {}, allergens: [], options: [], productType: "product", ...changes };
}
function store(): IndividualStore {
  return { id: "roma", name: "Roma", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [], deliveryBands: [],
    slots: [{ id: "sera", startsAt: "2030-11-05T19:00:00Z", capacity: 20 }], products: [
      product("Componente", { standaloneAvailable: false }), product("Condiviso"), product("Bibita"),
      product("Box", { productType: "box", meal: { steps: [{ id: "portata", name: "Portata", min: 1, max: 1, allowRepeat: true,
        alternatives: [{ productId: "Componente", priceCents: 50 }] }], included: [{ productId: "Componente" }] } })
    ], menu: { id: "menu", name: "Menu", sections: [
      { id: "nascosta", name: "Componenti", description: "Descrizione privata", productIds: ["Componente", "Condiviso"], hidden: true },
      { id: "visibile", name: "Menu e bibite", productIds: ["Condiviso", "Bibita", "Box"] }
    ] } };
}
const preferences = () => ({ avoid: [], save: vi.fn(), busy: false, message: "", authenticated: false, retry: vi.fn(), available: true });
const line = (productId = "Componente"): IndividualLine => ({ productId, quantity: 2, optionIds: [], notes: "Nota conservata" });
function api(catalog: IndividualStore): IndividualApi {
  const unexpected = async (): Promise<never> => { throw new Error("Operazione non prevista"); };
  return { session: async () => ({ actor: { id: "cliente", name: "Cliente", email: "cliente@example.test" }, superadmin: false, storeIds: [] }),
    stores: async () => [catalog], catalog: async () => catalog, orders: async () => [], quote: vi.fn(unexpected), checkout: vi.fn(unexpected),
    reconcile: unexpected, action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected, events: async cursor => ({ cursor, events: [] }),
    additionQuote: vi.fn(unexpected), additions: vi.fn(unexpected) };
}
function order(): IndividualOrder {
  return { id: "ordine", storeId: "roma", customerId: "cliente", cart: { storeId: "roma", mode: "pickup", slotId: "sera", notes: "", lines: [line("Bibita")] },
    quote: { fingerprint: "snapshot", subtotalCents: 1000, deliveryCents: 0, totalCents: 1000, slotId: "sera", slotStartsAt: "2030-11-05T19:00:00Z",
      lines: [{ ...line("Bibita"), name: "Bibita", unitCents: 500 }] }, contact: { name: "Cliente", email: "cliente@example.test", phone: "3331234567" },
    status: "awaiting_acceptance", payment: "cash_due", method: "cash", notes: "", createdAt: "2030-11-05T18:00:00Z", submittedAt: "2030-11-05T18:00:00Z",
    acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false, unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1 };
}

describe("categorie nascoste: confini pubblici cliente", () => {
  it("omette intestazione, descrizione e acquisto esclusivamente nascosti, mantenendo il prodotto condiviso", () => {
    renderDom(<OperationalMenu store={store()} preferences={preferences()} onAdd={vi.fn()} />);
    expect(domScreen.queryByRole("heading", { name: "Componenti" })).toBeNull();
    expect(domScreen.queryByRole("button", { name: "Componenti" })).toBeNull();
    expect(domScreen.queryByText("Descrizione privata")).toBeNull();
    expect(domScreen.queryByRole("button", { name: "Aggiungi Componente" })).toBeNull();
    expect(domScreen.getByRole("button", { name: "Aggiungi Condiviso" })).toBeTruthy();
    expect(domScreen.getByRole("button", { name: "Aggiungi Box" })).toBeTruthy();
  });

  it("non rivela i componenti nella lista alternativa quando tutte le categorie sono nascoste", () => {
    const catalog = store(); catalog.menu!.sections = catalog.menu!.sections.map(section => ({ ...section, hidden: true }));
    catalog.products = catalog.products.map(item => ({ ...item, standaloneAvailable: false }));
    renderDom(<OperationalMenu store={catalog} preferences={preferences()} onAdd={vi.fn()} />);
    for (const value of ["Componente", "Condiviso", "Bibita", "Box"]) expect(domScreen.queryByRole("button", { name: `Aggiungi ${value}` })).toBeNull();
    expect(domScreen.queryByText("Descrizione privata")).toBeNull();
  });

  it("gli abbinamenti non offrono un componente anche se disponibile per scorte", () => {
    const catalog = store(); const parent = { ...catalog.products[2], pairingProductIds: ["Componente", "Condiviso"] }; const choose = vi.fn();
    renderDom(<ProductPairings store={catalog} product={parent} disabled={false} onChoose={choose} />);
    expect(domScreen.queryByRole("button", { name: "Aggiungi Componente al carrello" })).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Condiviso al carrello" }));
    expect(choose).toHaveBeenCalledWith(expect.objectContaining({ id: "Condiviso" }));
  });

  it.each([false, true])("il configuratore diretto nascosto non salva una riga (modifica=%s)", editing => {
    const catalog = store(); const save = vi.fn(); const original = line(); const before = structuredClone(original);
    renderDom(<MenuLineEditor store={catalog} product={catalog.products[0]} line={editing ? original : undefined} avoid={[]} onSave={save} />);
    for (const button of domScreen.queryAllByRole("button")) domFireEvent.click(button);
    for (const button of domScreen.queryAllByRole("button", { name: /Aggiungi|Conferma modifica|Aggiorna scelta/i })) domFireEvent.click(button);
    expect(save).not.toHaveBeenCalled(); expect(original).toEqual(before);
  });

  it("blocca il salvataggio di una scheda singola aperta prima della nuova pubblicazione", () => {
    const visible = product("Componente"); const catalog = store(); const save = vi.fn(); const original = line();
    const view = renderDom(<MenuLineEditor store={{ ...catalog, products: [visible] }} product={visible} line={original} avoid={[]} onSave={save} />);
    domFireEvent.click(domScreen.getByRole("button", { name: "Modifica Componente" }));
    view.rerender(<MenuLineEditor store={catalog} product={catalog.products[0]} line={original} avoid={[]} onSave={save} />);
    for (const button of domScreen.queryAllByRole("button", { name: /Conferma modifica|Aggiorna scelta/i })) domFireEvent.click(button);
    expect(save).not.toHaveBeenCalled(); expect(original.notes).toBe("Nota conservata");
  });

  it("segnala la riga singola obsoleta e torna valida ripristinando la visibilità", () => {
    const catalog = store(); const hidden = catalog.products[0]; const original = line(); const before = structuredClone(original);
    expect(lineIssue(hidden, original, catalog.products)).toMatch(/non.*disponibil|non.*acquistabil|non.*vendut/i);
    expect(lineIssue({ ...hidden, standaloneAvailable: true }, original, catalog.products)).toBeUndefined();
    expect(original).toEqual(before);
  });

  it("configura e personalizza il componente nascosto dentro una Box visibile", () => {
    const catalog = store(); const save = vi.fn(); const box = catalog.products[3];
    renderDom(<MenuLineEditor store={catalog} product={box} avoid={[]} onSave={save} />);
    domFireEvent.click(domScreen.getByRole("button", { name: "Personalizza Box" }));
    const parent = domWithin(domScreen.getByRole("dialog", { name: "Box" }));
    domFireEvent.click(parent.getByRole("button", { name: "Aumenta Componente" }));
    domFireEvent.click(parent.getByRole("button", { name: "Personalizza Scelta: Portata — Componente" }));
    const child = domWithin(domScreen.getByRole("dialog", { name: "Componente" }));
    domFireEvent.change(child.getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ }), { target: { value: "Nota componente" } });
    domFireEvent.click(child.getByRole("button", { name: /Aggiungi alla box/ }));
    expect(save).not.toHaveBeenCalled();
    domFireEvent.click(parent.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ productId: "Box", mealSelections: [expect.objectContaining({ productId: "Componente", quantity: 1, notes: "Nota componente" })] }));
  });

  it("le aggiunte non propongono componenti esclusivamente nascosti", async () => {
    const catalog = store(); const ports = api(catalog);
    renderDom(<IndividualAdditions api={ports} order={order()} avoid={[]} onChanged={vi.fn(async () => undefined)} />);
    domFireEvent.click(domScreen.getByText("Aggiungi prodotti a questo ordine", { selector: "summary" }));
    await domScreen.findByRole("option", { name: /Bibita/ });
    expect(domScreen.queryByRole("option", { name: /Componente/ })).toBeNull();
    expect(domScreen.getByRole("option", { name: /Box/ })).toBeTruthy();
    expect(ports.checkout).not.toHaveBeenCalled();
  });

  it("il carrello salvato conserva riga e note mentre mostra l'indisponibilità corrente", async () => {
    const catalog = store(); const ports = api(catalog); const lines = [line()];
    const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "Nota ordine", lines };
    window.localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
    renderDom(<IndividualOrderingScreen api={ports} view="cart" />);
    await domScreen.findByText(/non.*disponibil|non.*acquistabil|non.*vendut/i);
    expect((domScreen.getByLabelText("Note per Componente") as HTMLInputElement).value).toBe("Nota conservata");
    const persisted = JSON.parse(window.localStorage.getItem("pizzaos.individual-cart.v1")!) as { cart: IndividualCart };
    expect(persisted.cart.lines).toEqual(lines); expect(persisted.cart.notes).toBe("Nota ordine");
    expect(ports.checkout).not.toHaveBeenCalled();
  });
});
