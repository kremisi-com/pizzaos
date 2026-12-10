import { act } from "react";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type { CartPriceView, IndividualApi, IndividualStore } from "@pizzaos/domain";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { IndividualOrderingScreen } from "../features/individual-ordering/components/individual-ordering-screen";

beforeEach(() => { cleanupDom(); localStorage.clear(); });
afterEach(cleanupDom);

it("l'avvio differito della garanzia sul primo abbinamento conserva la scheda e la bozza principale", async () => {
  const store: IndividualStore = {
    id: "pairing-store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true,
    ingredients: [], deliveryBands: [], slots: [], products: [
      { id: "panino", name: "Panino", description: "", productType: "sandwich", priceCents: 900,
        available: true, ingredients: {}, allergens: [], options: [], pairingProductIds: ["bibita"] },
      { id: "bibita", name: "Bibita", description: "", productType: "product", priceCents: 200,
        available: true, ingredients: {}, allergens: [], options: [] },
    ],
  };
  let finish!: (value: CartPriceView) => void;
  const starting = new Promise<CartPriceView>(resolve => { finish = resolve; });
  const unexpected = async (): Promise<never> => { throw new Error("Operazione fuori dal percorso di aggiunta"); };
  const api: IndividualApi = {
    session: vi.fn(async () => ({ actor: null, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => [structuredClone(store)]), catalog: vi.fn(async () => structuredClone(store)),
    orders: vi.fn(async () => []), quote: vi.fn(unexpected), checkout: vi.fn(unexpected), reconcile: vi.fn(unexpected),
    action: vi.fn(unexpected), notes: vi.fn(unexpected), saveStore: vi.fn(unexpected), invite: vi.fn(unexpected),
    cartPrices: vi.fn(() => starting),
  };
  renderDom(<IndividualOrderingScreen api={api} view="menu" />);
  domFireEvent.click(await domScreen.findByRole("button", { name: "Aggiungi Panino" }));
  const dialog = domScreen.getByRole("dialog", { name: "Panino" });
  const notes = domScreen.getByLabelText("Messaggio opzionale");
  domFireEvent.change(notes, { target: { value: "Da dividere" } });
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Bibita al carrello" }));
  await domWaitFor(() => expect(api.cartPrices).toHaveBeenCalledWith(store.id, expect.objectContaining({ action: "start" })));
  expect(domScreen.getByRole("dialog", { name: "Panino" })).toBe(dialog);
  expect(domScreen.getByLabelText("Messaggio opzionale")).toBe(notes);
  expect(notes).toHaveProperty("value", "Da dividere");
  expect(domScreen.getByText("Bibita aggiunto al carrello")).toBeTruthy();
  expect(domScreen.getByRole("button", { name: /Aggiungi al carrello/ })).toHaveProperty("disabled", true);

  await act(async () => finish({ revision: "price-start", expiresAt: new Date(Date.now() + 900_000).toISOString(),
    canExtend: true, reviewRequired: false, lineAmounts: [{ lineIndex: 0, unitCents: 200 }], changes: [], catalog: store }));
  await domWaitFor(() => expect(domScreen.getByRole("button", { name: /Aggiungi al carrello/ })).toHaveProperty("disabled", false));
  expect(domScreen.getByRole("dialog", { name: "Panino" })).toBe(dialog);
  expect(domScreen.getByLabelText("Messaggio opzionale")).toHaveProperty("value", "Da dividere");
  const draft = JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null") as { cart: { lines: unknown[] } };
  expect(draft.cart.lines).toEqual([{ productId: "bibita", quantity: 1, optionIds: [], notes: "" }]);
  expect(api.cartPrices).toHaveBeenCalledTimes(1);
  expect(api.checkout).not.toHaveBeenCalled();
});


it("il menu recuperato attende il listino della garanzia prima di mostrare le card", async () => {
  const store: IndividualStore = { id: "protected-store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true,
    ingredients: [], deliveryBands: [], slots: [], products: [{ id: "pizza", name: "Pizza", description: "",
      priceCents: 800, available: true, ingredients: {}, allergens: [], options: [] }] };
  const token = crypto.randomUUID();
  localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(),
    cart: { storeId: store.id, mode: "pickup", slotId: null, notes: "", priceToken: token,
      lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] } }));
  let finish!: (value: CartPriceView) => void;
  const reading = new Promise<CartPriceView>(resolve => { finish = resolve; });
  const unexpected = async (): Promise<never> => { throw new Error("Operazione fuori dal bootstrap"); };
  const api: IndividualApi = {
    session: vi.fn(async () => ({ actor: null, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => [structuredClone(store)]), catalog: vi.fn(async () => structuredClone(store)),
    orders: vi.fn(async () => []), quote: vi.fn(unexpected), checkout: vi.fn(unexpected), reconcile: vi.fn(unexpected),
    action: vi.fn(unexpected), notes: vi.fn(unexpected), saveStore: vi.fn(unexpected), invite: vi.fn(unexpected),
    cartPrices: vi.fn(() => reading),
  };
  renderDom(<IndividualOrderingScreen api={api} view="menu" />);
  await domWaitFor(() => expect(api.cartPrices).toHaveBeenCalledWith(store.id, expect.objectContaining({ action: "read", token })));
  expect(domScreen.queryByRole("button", { name: "Aggiungi Pizza" })).toBeNull();
  expect(domScreen.getByText("Verifica dei prezzi del carrello…")).toBeTruthy();
  const protectedCatalog = { ...store, products: [{ ...store.products[0], priceCents: 450 }] };
  await act(async () => finish({ revision: "protected-read", expiresAt: new Date(Date.now() + 900_000).toISOString(),
    canExtend: true, reviewRequired: false, lineAmounts: [{ lineIndex: 0, unitCents: 450 }], changes: [], catalog: protectedCatalog }));
  expect(await domScreen.findByRole("button", { name: "Aggiungi Pizza" })).toBeTruthy();
  expect(domScreen.getAllByText(/4,50/).length).toBeGreaterThan(0);
  expect(api.checkout).not.toHaveBeenCalled();
});
