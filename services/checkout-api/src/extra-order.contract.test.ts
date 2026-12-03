// @vitest-environment node
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { IndividualActor, IndividualStore } from "@pizzaos/domain";
import { buildOrderingApp } from "./http-app";
import { createOrderingService } from "./ordering-service";
import type { OrderingRepository, OrderingState } from "./ordering-contract";

const owner: IndividualActor = { id: "owner", name: "Titolare", email: "owner@example.test" };
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
function fixture() {
  let state: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = { async transact(work) {
    const draft = structuredClone(state);
    const value = await work(draft);
    state = draft;
    return structuredClone(value);
  } };
  const construct = () => createOrderingService({ repository, superadminEmails: [owner.email],
    payments: {
      create: async ({ orderId }) => ({ id: orderId, status: "paid" }),
      read: async id => ({ id, status: "paid" }), cancel: async id => ({ id, status: "cancelled" }),
      refund: async ({ intentId }) => ({ id: intentId, status: "succeeded" }), readRefund: async id => ({ id, status: "succeeded" }),
    } });
  const service = construct();
  const app = buildOrderingApp({ service, authenticate: async () => owner });
  apps.push(app);
  const initial: IndividualStore = { id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
    ingredients: [{ id: "olive", name: "Olive", stock: 10, extra: { enabled: true, priceCents: 150, dose: 2 } }],
    slots: [], products: [], deliveryBands: [] };
  return { service, construct, app, initial, state: () => structuredClone(state) };
}
function withOrder(store: IndividualStore, order: unknown): IndividualStore {
  const input = structuredClone(store);
  Object.assign(input.ingredients[0].extra!, { order });
  return input;
}

describe("extra.order: servizio e HTTP", () => {
  it.each([undefined, 0, 3])("persiste ordine opzionale %s anche ricostruendo il servizio", async order => {
    const f = fixture();
    const created = await f.service.saveStore(owner, f.initial);
    const input = order === undefined ? created : withOrder(created, order);
    const response = await f.app.inject({ method: "PUT", url: "/v1/pilot/stores/roma", payload: input });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<IndividualStore>().ingredients[0].extra?.order).toBe(order);
    expect((await f.construct().catalog("roma", owner)).ingredients[0].extra?.order).toBe(order);
    const changed = response.json<IndividualStore>();
    changed.ingredients[0].extra!.priceCents = 200;
    changed.ingredients[0].extra!.dose = 4;
    const saved = await f.service.saveStore(owner, changed);
    expect(saved.ingredients[0].extra).toMatchObject({ priceCents: 200, dose: 4 });
    expect(saved.ingredients[0].extra?.order).toBe(order);
  });

  it.each([-1, 0.5, null, "0", "1", true])("rifiuta ordine %j senza scritture via servizio e HTTP", async order => {
    const f = fixture();
    const created = await f.service.saveStore(owner, f.initial);
    const before = f.state();
    const input = { ...withOrder(created, order), name: "Non salvata" };
    await expect(f.service.saveStore(owner, input)).rejects.toMatchObject({ code: "invalid_input" });
    expect(f.state()).toEqual(before);
    const response = await f.app.inject({ method: "PUT", url: "/v1/pilot/stores/roma", payload: input });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(f.state()).toEqual(before);
  });
});
