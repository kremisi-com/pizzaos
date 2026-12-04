// @vitest-environment node
// Independent tests from checkout-availability REQUIREMENTS and CONTRACT_DESIGN.
import { describe, expect, it, vi } from "vitest";
import type { IndividualActor, IndividualCart, IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import type { OrderingPayments, OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";

const actor: IndividualActor = { id: "customer", email: "customer@example.test", name: "Cliente" };
const owner: IndividualActor = { id: "owner", email: "owner@example.test", name: "Operatore" };
const line = (productId: string, quantity = 1): IndividualLine => ({ productId, quantity, optionIds: [], notes: "Nota conservata" });
const product = (id: string, ingredients: IndividualProduct["ingredients"]): IndividualProduct => ({
  id, name: id === "sacher" ? "Sacher" : "Dolce", description: "", priceCents: 600, available: true,
  allergens: [], options: [], ingredients
});
const cart = (lines: IndividualLine[]): IndividualCart => ({ storeId: "store", mode: "pickup", slotId: "slot", notes: "Citofonare", lines });
function configuration(): IndividualStore {
  return { id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true,
    ingredients: [{ id: "sacher-stock", name: "Sacher", stock: 1 }, { id: "dessert-stock", name: "Dolce", stock: 1 }],
    products: [product("sacher", { "sacher-stock": 1 }), product("dessert", { "dessert-stock": 1 })],
    deliveryBands: [], slots: [{ id: "slot", startsAt: "2030-12-04T18:00:00.000Z", capacity: 20 }] };
}
async function fixture(store = configuration()) {
  let state: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = {
    transact: async work => { const candidate = structuredClone(state); const result = await work(candidate); state = candidate; return structuredClone(result); }
  };
  const payments: OrderingPayments = {
    create: vi.fn(async () => ({ id: "intent", status: "requires_action" as const, clientSecret: "secret" })),
    read: vi.fn(async () => ({ id: "intent", status: "requires_action" as const })),
    cancel: vi.fn(async () => ({ id: "intent", status: "cancelled" as const })),
    refund: vi.fn(async () => ({ id: "refund", status: "pending" as const })),
    readRefund: vi.fn(async () => ({ id: "refund", status: "pending" as const }))
  };
  let sequence = 0;
  const service = createOrderingService({ repository, payments, superadminEmails: [owner.email],
    now: () => new Date("2030-12-04T17:00:00.000Z"), id: () => `order-${++sequence}` });
  await service.saveStore(owner, store);
  return { service, repository, payments };
}

describe("authoritative checkout availability details", () => {
  it("reports every excessive product with exact requested lines and no recipe disclosure", async () => {
    const f = await fixture(); const input = cart([line("sacher", 2), line("dessert", 4)]);
    await expect(f.service.quote(input)).rejects.toMatchObject({ code: "inventory_changed", availability: {
      storeId: input.storeId, lines: input.lines,
      issues: [
        { lineIndex: 0, productId: "sacher", name: "Sacher", requestedQuantity: 2, availableQuantity: 1, reason: "quantity" },
        { lineIndex: 1, productId: "dessert", name: "Dolce", requestedQuantity: 4, availableQuantity: 1, reason: "quantity" }
      ]
    } });
    try { await f.service.quote(input); } catch (failure) {
      const details = JSON.stringify(failure);
      expect(details).not.toContain("sacher-stock"); expect(details).not.toContain("dessert-stock");
    }
    expect(await f.service.orders(actor)).toEqual([]); expect(f.payments.create).not.toHaveBeenCalled();
  });

  it("reports unavailable and missing products together as removals", async () => {
    const store = configuration(); store.products[0]!.available = false;
    const f = await fixture(store); const input = cart([line("sacher"), line("missing", 3)]);
    await expect(f.service.quote(input)).rejects.toMatchObject({ availability: { issues: [
      { lineIndex: 0, productId: "sacher", availableQuantity: 0, reason: "unavailable" },
      { lineIndex: 1, productId: "missing", availableQuantity: 0, reason: "unavailable" }
    ] } });
  });

  it("offers both shared-stock alternatives and accepts either chosen removal", async () => {
    const store = configuration(); store.products[1]!.ingredients = { "sacher-stock": 1 };
    const f = await fixture(store); const input = cart([line("sacher"), line("dessert")]);
    await expect(f.service.quote(input)).rejects.toMatchObject({ availability: { issues: [
      { lineIndex: 0, availableQuantity: 0, reason: "shared_stock" },
      { lineIndex: 1, availableQuantity: 0, reason: "shared_stock" }
    ] } });
    await expect(f.service.quote(cart([input.lines[0]!]))).resolves.toMatchObject({ totalCents: 600 });
    await expect(f.service.quote(cart([input.lines[1]!]))).resolves.toMatchObject({ totalCents: 600 });
  });

  it("counts repeated customized lines separately while respecting their common stock", async () => {
    const f = await fixture(); const second = { ...line("sacher"), notes: "Altra nota" };
    await expect(f.service.quote(cart([line("sacher"), second]))).rejects.toMatchObject({ availability: {
      lines: [line("sacher"), second], issues: [{ lineIndex: 0, availableQuantity: 0 }, { lineIndex: 1, availableQuantity: 0 }]
    } });
  });

  it("treats null stock and null dose as untracked, but zero as exhaustion", async () => {
    const store = configuration(); store.ingredients[0]!.stock = null; store.products[1]!.ingredients = { "dessert-stock": null };
    const f = await fixture(store);
    await expect(f.service.quote(cart([line("sacher", 20), line("dessert", 20)]))).resolves.toMatchObject({ totalCents: 24000 });
    const zero = configuration(); zero.ingredients[0]!.stock = 0;
    await expect((await fixture(zero)).service.quote(cart([line("sacher")]))).rejects.toMatchObject({
      availability: { issues: [{ lineIndex: 0, availableQuantity: 0 }] }
    });
    zero.outOfStockBehavior = "allow";
    await expect((await fixture(zero)).service.quote(cart([line("sacher", 3)]))).resolves.toMatchObject({ totalCents: 1800 });
  });

  it("includes selected extras and Box components when computing the row limit", async () => {
    const store = configuration(); store.ingredients.push({ id: "extra", name: "Extra", stock: 2 });
    store.products[0]!.ingredients = {};
    store.products[0]!.options = [{ id: "extra", name: "Extra", priceCents: 0, ingredients: { extra: 2 } }];
    store.products.push({ ...product("box", {}), name: "Box", productType: "box", meal: {
      steps: [{ id: "portions", name: "Porzioni", min: 2, max: 2, allowRepeat: true,
        alternatives: [{ productId: "dessert", priceCents: 0 }] }]
    } });
    const f = await fixture(store);
    const selected = { ...line("sacher", 2), optionIds: ["extra"] };
    await expect(f.service.quote(cart([selected]))).rejects.toMatchObject({ availability: { issues: [
      { lineIndex: 0, requestedQuantity: 2, availableQuantity: 1 }
    ] } });
    const boxLine: IndividualLine = { ...line("box"), mealSelections: [
      { stepId: "portions", productId: "dessert", quantity: 2, removedIngredientIds: [], notes: "" }
    ] };
    await expect(f.service.quote(cart([boxLine]))).rejects.toMatchObject({ availability: { issues: [
      { lineIndex: 0, productId: "box", availableQuantity: 0 }
    ] } });
  });

  it("revalidates active reservations at submission before creating a second payment", async () => {
    const f = await fixture(); const input = cart([line("sacher")]); const quote = await f.service.quote(input);
    await f.service.checkout(actor, { cart: input, fingerprint: quote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: "first" });
    await expect(f.service.checkout(actor, { cart: input, fingerprint: quote.fingerprint, phone: "3331234567", method: "card", idempotencyKey: "second" }))
      .rejects.toMatchObject({ code: "inventory_changed", availability: { lines: input.lines, issues: [{ lineIndex: 0, availableQuantity: 0 }] } });
    expect(await f.service.orders(actor)).toHaveLength(1); expect(f.payments.create).not.toHaveBeenCalled();
  });
});
