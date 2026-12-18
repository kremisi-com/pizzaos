// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { IndividualActor, IndividualCart } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import { buildOrderingApp } from "./http-app";
import { createIndividualCartGuard } from "./individual-cart-context";
import { GroupOrderingError } from "./group/group-validation";

const actor: IndividualActor = { id: "customer", email: "customer@example.test", name: "Andrea" };
const cart: IndividualCart = { storeId: "store", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: null, notes: "" };
const unavailable = async (): Promise<never> => { throw new Error("Unexpected economic operation"); };
function service(): OrderingService {
  return { session: unavailable, stores: unavailable, catalog: unavailable, quote: vi.fn(unavailable), checkout: vi.fn(unavailable), operatorQuote: unavailable, operatorOrder: unavailable, operatorContact: unavailable, recoverOperatorOrder: unavailable,
    additionQuote: unavailable, additions: unavailable, orders: unavailable, reconcile: unavailable, action: unavailable,
    notes: unavailable, searchStoreAddresses: unavailable, duplicateStore: unavailable, saveStore: unavailable, invite: unavailable, tick: unavailable, reconcileJob: unavailable };
}
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

describe("individual cart context at the economic HTTP boundary", () => {
  it.each(["/v1/pilot/quote", "/v1/pilot/checkouts"])("blocks a stale individual request to %s before economic effects", async url => {
    const ordering = service();
    const assertIndividualCart = vi.fn(async () => { throw new GroupOrderingError("group_conflict", 409, "Apri il carrello condiviso corrente."); });
    const app = buildOrderingApp({ service: ordering, authenticate: async () => actor,
      beforeIndividualCart: createIndividualCartGuard({ assertIndividualCart }) });
    apps.push(app);
    const response = await app.inject({ method: "POST", url,
      payload: url.endsWith("quote") ? { cart } : { cart, fingerprint: "verified", phone: "3331234567", method: "cash", idempotencyKey: "submit" } });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "group_conflict" });
    expect(assertIndividualCart).toHaveBeenCalledWith({ actor }, "store");
    expect(ordering.quote).not.toHaveBeenCalled();
    expect(ordering.checkout).not.toHaveBeenCalled();
  });

  it("uses the valid private group cookie for a guest instead of a browser supplied identity", async () => {
    const ordering = service();
    const capability = "a".repeat(43);
    const assertIndividualCart = vi.fn(async () => { throw new GroupOrderingError("group_conflict", 409, "Apri il gruppo."); });
    const app = buildOrderingApp({ service: ordering, authenticate: async () => null,
      beforeIndividualCart: createIndividualCartGuard({ assertIndividualCart }) });
    apps.push(app);
    const response = await app.inject({ method: "POST", url: "/v1/pilot/quote", payload: { cart },
      headers: { cookie: `other=ignored; pizzaos-group-access=${capability}`, "x-user-id": "spoofed" } });
    expect(response.statusCode).toBe(409);
    expect(assertIndividualCart).toHaveBeenCalledWith({ actor: null, capability }, "store");
    expect(ordering.quote).not.toHaveBeenCalled();
  });

  it("does not authorize a malformed capability or manufacture a guest group identity", async () => {
    const ordering = service();
    const assertIndividualCart = vi.fn(async () => undefined);
    const app = buildOrderingApp({ service: ordering, authenticate: async () => null,
      beforeIndividualCart: createIndividualCartGuard({ assertIndividualCart }) });
    apps.push(app);
    await app.inject({ method: "POST", url: "/v1/pilot/quote", payload: { cart }, headers: { cookie: "pizzaos-group-access=%broken" } });
    expect(assertIndividualCart).not.toHaveBeenCalled();
    expect(ordering.quote).toHaveBeenCalledWith(cart, null);
  });
});
