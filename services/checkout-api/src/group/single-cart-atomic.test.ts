// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { IndividualActor, IndividualCart, IndividualStore } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "../ordering-contract";
import { createOrderingService } from "../ordering-service";
import { createGroupOrderingService } from "./group-service";

describe("single cart transaction boundary", () => {
  it("rejects an individual checkout quoted before the same account created a group", async () => {
    const actor: IndividualActor = { id: "buyer", email: "buyer@example.test", name: "Andrea" };
    const store: IndividualStore = { id: "store", name: "Pizzeria", acceptingOrders: true, latitude: 45, longitude: 9,
      deliveryBands: [], ingredients: [{ id: "dough", name: "Impasto", stock: 10 }],
      products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: { dough: 1 }, options: [] }],
      slots: [{ id: "slot", startsAt: new Date(Date.now() + 3600000).toISOString(), capacity: 5 }] };
    let state: OrderingState = { stores: { store }, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 };
    const repository: OrderingRepository = { async transact(work) {
      const next = structuredClone(state);
      const result = await work(next);
      state = next;
      return structuredClone(result);
    } };
    const unavailable = async (): Promise<never> => { throw new Error("No provider operation expected"); };
    const payments = { create: unavailable, read: unavailable, cancel: unavailable, refund: unavailable, readRefund: unavailable };
    const ordering = createOrderingService({ repository, payments, superadminEmails: [] });
    const groups = createGroupOrderingService({ repository, ordering, payments });
    const cart: IndividualCart = { storeId: "store", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: "slot", notes: "" };
    const quote = await ordering.quote(cart, actor);
    await groups.create({ actor }, { storeId: "store", lines: cart.lines, idempotencyKey: "group" });
    await expect(ordering.quote(cart, actor)).rejects.toMatchObject({ code: "group_conflict" });
    await expect(ordering.checkout(actor, { cart, fingerprint: quote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: "stale-tab" }))
      .rejects.toMatchObject({ code: "group_conflict" });
    expect(Object.keys(state.orders)).toHaveLength(0);
  });
});
