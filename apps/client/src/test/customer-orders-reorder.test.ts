import type { GroupOrderingApi, GroupSnapshot, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { reorderCustomerOrder } from "../composition/reorder-customer-order";

function purchased(): IndividualOrder {
  return {
    id: "storico", storeId: "roma", customerId: "alice", status: "completed", method: "cash", payment: "cash_paid", notes: "Citofono aggiornato",
    cart: { storeId: "roma", mode: "pickup", slotId: "vecchia-fascia", notes: "Note precedenti", benefits: { couponCodes: ["SCADUTO"], redeemReward: true }, lines: [
      { productId: "pizza", quantity: 2, optionIds: ["extra"], notes: "Ben cotta", selections: [{ optionId: "extra", quantity: 1 }] },
      { productId: "rimossa", quantity: 1, optionIds: [], notes: "" }
    ] },
    quote: { fingerprint: "vecchio", totalCents: 1700, subtotalCents: 1700, deliveryCents: 0, slotId: "vecchia-fascia", slotStartsAt: "2026-11-26T19:00:00Z", lines: [] },
    contact: { name: "Alice", email: "alice@example.test", phone: "3331234567" }, createdAt: "2026-11-26T18:00:00Z", submittedAt: null,
    acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: true, unavailableProductIds: ["rimossa"], providerIntentId: null,
    refundId: null, refundAttempt: 0, revision: 1
  };
}
const draftKey = "pizzaos.individual-cart.v1";
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());
describe("riordino nel carrello operativo", () => {
  it("ricrea la composizione senza riutilizzare un’attivazione promozionale già consumata", async () => {
    const order = purchased(); order.cart.lines = [{ ...order.cart.lines[0], quantity: 1, promotionActivationId: "consumed-activation" }];
    const original = structuredClone(order);
    await reorderCustomerOrder({ orders: async () => [order] }, window.localStorage, order);
    const stored = JSON.parse(window.localStorage.getItem(draftKey) ?? "null") as { cart: IndividualOrder["cart"] };
    expect(stored.cart.lines).toEqual([{ productId: "pizza", quantity: 1, optionIds: ["extra"], notes: "Ben cotta", selections: [{ optionId: "extra", quantity: 1 }] }]);
    expect(order).toEqual(original);
  });
  it("elimina entrambe le finestre flessibili quando ricrea un ordine storico", async () => {
    const order = purchased();
    order.cart.flexibleSlotId = "seconda-vecchia-fascia";
    await reorderCustomerOrder({ orders: async () => [order] }, window.localStorage, order);
    const stored = JSON.parse(window.localStorage.getItem(draftKey) ?? "null") as { cart: IndividualOrder["cart"] };
    expect(stored.cart.slotId).toBeNull();
    expect(stored.cart.flexibleSlotId).toBeUndefined();
  });
  it("ricrea soltanto composizione acquistata, senza fascia e benefici precedenti", async () => {
    const order = purchased();
    const before = structuredClone(order);
    const api = { orders: vi.fn(async () => [order]) };
    await reorderCustomerOrder(api, window.localStorage, order);
    const stored = JSON.parse(window.localStorage.getItem(draftKey) ?? "null") as { cart: IndividualOrder["cart"] };
    expect(stored.cart).toEqual({ ...order.cart, lines: [order.cart.lines[0]], slotId: null, notes: order.notes, benefits: undefined });
    expect(order).toEqual(before);
    expect(window.localStorage.getItem(draftKey)).not.toContain(order.contact.phone);
    expect(api.orders).toHaveBeenCalledWith();
  });
  it("non sovrascrive il draft quando c'è un tentativo checkout persistito", async () => {
    window.localStorage.setItem(draftKey, "draft-esistente");
    window.localStorage.setItem("pizzaos.individual-checkout.v1", JSON.stringify({ key: "retry-originale" }));
    const api = { orders: vi.fn(async () => []) };
    await expect(reorderCustomerOrder(api, window.localStorage, purchased())).rejects.toThrow(/tentativo/);
    expect(window.localStorage.getItem(draftKey)).toBe("draft-esistente");
    expect(api.orders).not.toHaveBeenCalled();
  });
  it.each(["requires_action", "processing"] as const)("rilegge e blocca il pagamento %s prima di scrivere", async payment => {
    window.localStorage.setItem(draftKey, "draft-esistente");
    const api = { orders: vi.fn(async () => [{ ...purchased(), id: "incerto", status: "pending_payment" as const, payment }]) };
    await expect(reorderCustomerOrder(api, window.localStorage, purchased())).rejects.toThrow(/pagamento/);
    expect(window.localStorage.getItem(draftKey)).toBe("draft-esistente");
  });
  it("conserva il draft se lo storage rifiuta il salvataggio", async () => {
    window.localStorage.setItem(draftKey, "draft-esistente");
    const unavailable = { getItem: (key: string) => window.localStorage.getItem(key), setItem: () => { throw new Error("Storage non disponibile"); } };
    await expect(reorderCustomerOrder({ orders: async () => [] }, unavailable, purchased())).rejects.toThrow(/Storage/);
    expect(window.localStorage.getItem(draftKey)).toBe("draft-esistente");
  });
  it("rifiuta un tentativo iniziato durante la rilettura server", async () => {
    const api = { orders: async () => {
      window.localStorage.setItem("pizzaos.individual-checkout.v1", JSON.stringify({ key: "iniziato-durante-lettura" }));
      return [];
    } };
    await expect(reorderCustomerOrder(api, window.localStorage, purchased())).rejects.toThrow(/tentativo/);
    expect(window.localStorage.getItem(draftKey)).toBeNull();
  });
});


describe("riordino nel gruppo corrente", () => {
  const group: GroupSnapshot = { id: "group", name: "Basilico Vivace", storeId: "roma", status: "open", revision: 3, role: "participant", participantId: "alice", participants: [{ id: "alice", name: "Alice", host: false, lines: [{ productId: "gia-presente", quantity: 1, optionIds: [], notes: "" }] }] };
  const catalog: IndividualStore = { id: "roma", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], slots: [], deliveryBands: [], products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, ingredients: {}, allergens: [], options: [] }] };
  const individual = () => ({ orders: async () => [], catalog: vi.fn(async () => catalog) });
  function groups() {
    const api: Pick<GroupOrderingApi, "context" | "read" | "transfer"> = { context: vi.fn(async () => ({ activeId: group.id, groups: [group] })), read: vi.fn(async () => group), transfer: vi.fn(async () => group) };
    return api;
  }
  it("dopo conferma aggiunge al contributo senza scrivere un draft parallelo", async () => {
    const api = groups(); const confirm = vi.fn(() => true);
    await reorderCustomerOrder(individual(), localStorage, purchased(), api, confirm);
    expect(confirm).toHaveBeenCalledWith(group);
    expect(api.transfer).toHaveBeenCalledWith(group.id, { revision: 3, lines: [purchased().cart.lines[0]], idempotencyKey: expect.any(String) });
    expect(localStorage.getItem(draftKey)).toBeNull();
  });
  it("annullare la conferma non modifica gruppo o draft", async () => {
    const api = groups();
    await reorderCustomerOrder(individual(), localStorage, purchased(), api, () => false);
    expect(api.transfer).not.toHaveBeenCalled();
    expect(localStorage.getItem(draftKey)).toBeNull();
  });
  it("non modifica una quota già pagata", async () => {
    const api = groups();
    vi.mocked(api.read).mockResolvedValue({ ...group, participants: [{ ...group.participants[0], payment: { id: "paid", participantId: "alice", status: "paid", amountCents: 800 } }] });
    await expect(reorderCustomerOrder(individual(), localStorage, purchased(), api, () => true)).rejects.toThrow(/bloccate/);
    expect(api.transfer).not.toHaveBeenCalled();
    expect(localStorage.getItem(draftKey)).toBeNull();
  });
  it("filtra prodotti non più disponibili nel catalogo corrente", async () => {
    const api = groups(); const live = individual();
    live.catalog.mockResolvedValue({ ...catalog, products: [{ ...catalog.products[0], available: false }] });
    await expect(reorderCustomerOrder(live, localStorage, purchased(), api, () => true)).rejects.toThrow(/non sono disponibili/);
    expect(api.transfer).not.toHaveBeenCalled();
  });
  it("recupera lo stesso append dopo risposta persa senza duplicare il riordino", async () => {
    const api = groups(); const live = individual();
    vi.mocked(api.transfer).mockRejectedValueOnce(new Error("Risposta persa"));
    await expect(reorderCustomerOrder(live, localStorage, purchased(), api, () => true)).rejects.toThrow("Risposta persa");
    await reorderCustomerOrder(live, localStorage, purchased(), api, () => true);
    expect(api.transfer).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.transfer).mock.calls[1]).toEqual(vi.mocked(api.transfer).mock.calls[0]);
    expect(api.read).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(draftKey)).toBeNull();
  });

});
