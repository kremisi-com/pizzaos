// @vitest-environment node
import { createECDH } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { buildOrderingApp } from "./http-app";
import { createOrderPushService, withOrderPush } from "./order-push";
import { registerOrderPushRoutes } from "./order-push/http";

const origin = "https://client.pizzaos.test";
const tenant = "https://roma.pizzaos.test";
const buyer = { id: "buyer", email: "buyer@pizzaos.test", name: "Cliente" };
const ec = createECDH("prime256v1");
const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/test-http", keys: { p256dh: ec.generateKeys().toString("base64url"), auth: Buffer.alloc(16, 2).toString("base64url") } };
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
async function fixture() {
  let current: OrderingState = { stores: {}, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 };
  for (const id of ["roma", "napoli"]) current.stores[id] = { id, name: "Sede", orderingSubdomain: id, latitude: 45, longitude: 9, acceptingOrders: true, deliveryBands: [], ingredients: [], products: [], slots: [] };
  const raw: OrderingRepository = { async transact(work) { const draft = structuredClone(current); const result = await work(draft); current = draft; return result; } };
  const repository = withOrderPush(raw);
  const service = createOrderingService({ repository, superadminEmails: [], payments: {
    async create() { return { id: "intent", status: "paid" }; }, async read() { return { id: "intent", status: "paid" }; },
    async cancel() { return { id: "intent", status: "cancelled" }; }, async refund() { return { id: "refund", status: "succeeded" }; }, async readRefund() { return { id: "refund", status: "succeeded" }; }
  } });
  const authenticate = async (request: import("fastify").FastifyRequest) => request.headers["x-test-user"] === "guest" ? null : buyer;
  const push = createOrderPushService({ repository, configuration: { publicKey: "public", privateKey: "private", subject: "mailto:push@pizzaos.test" }, sender: { async send() {} }, isSessionActive: async id => id === "session" });
  const app = buildOrderingApp({ service, authenticate, authorizeProxy: request => request.headers["x-pizzaos-proxy-secret"] === "test-proxy",
    isDemoRequest: request => request.headers["x-test-user"] === "demo", orderingSites: { domain: "pizzaos.test", origins: [origin], repository } });
  registerOrderPushRoutes(app, { push, authenticate, sessionId: () => "session" });
  apps.push(app); await app.ready(); return app;
}
function headers(value = origin) { return { origin: value, "x-pizzaos-origin": value, "x-pizzaos-proxy-secret": "test-proxy" }; }

describe("order push HTTP boundary", () => {
  it("separates promotion subscriptions from order subscriptions on the same endpoint", async () => {
    const app = await fixture();
    const url = "/v1/pilot/push?storeId=roma&endpoint=" + encodeURIComponent(subscription.endpoint);
    const added = await app.inject({ method: "POST", url: "/v1/pilot/push/subscriptions?purpose=marketing", headers: headers(), payload: { storeId: "roma", subscription, expectedCustomerId: buyer.id } });
    expect(added.statusCode).toBe(204);
    for (const [action, detail] of [["subscriptions", { subscription }], ["unsubscribe", { endpoint: subscription.endpoint }]] as const) {
      const wrongAccount = await app.inject({ method: "POST", url: "/v1/pilot/push/" + action + "?purpose=marketing",
        headers: headers(), payload: { storeId: "roma", expectedCustomerId: "previous", ...detail } });
      expect(wrongAccount.statusCode).toBe(403);
    }
    expect((await app.inject({ url, headers: headers() })).json().subscribed).toBe(false);
    expect((await app.inject({ url: url + "&purpose=marketing", headers: headers() })).json().subscribed).toBe(true);
    expect((await app.inject({ url: url.replace("roma", "napoli") + "&purpose=marketing", headers: headers() })).json().subscribed).toBe(false);
  });

  it("registers and recognizes only the current endpoint with no-store responses", async () => {
    const app = await fixture();
    const added = await app.inject({ method: "POST", url: "/v1/pilot/push/subscriptions", headers: headers(), payload: { storeId: "roma", subscription } });
    expect(added.statusCode).toBe(204); expect(added.headers["cache-control"]).toBe("no-store");
    const config = await app.inject({ url: `/v1/pilot/push?storeId=roma&endpoint=${encodeURIComponent(subscription.endpoint)}`, headers: headers() });
    expect(config.statusCode).toBe(200); expect(config.json()).toEqual({ enabled: true, publicKey: "public", subscribed: true }); expect(config.headers["cache-control"]).toBe("no-store");
    expect((await app.inject({ url: "/v1/pilot/push?storeId=roma", headers: headers() })).json().subscribed).toBe(false);
    expect((await app.inject({ method: "POST", url: "/v1/pilot/push/unsubscribe", headers: headers(), payload: { storeId: "roma", endpoint: subscription.endpoint } })).statusCode).toBe(204);
  });
  it("rejects guest, demo, absent proxy authorization and forged origin", async () => {
    const app = await fixture();
    expect((await app.inject({ url: "/v1/pilot/push?storeId=roma", headers: { ...headers(), "x-test-user": "guest" } })).statusCode).toBe(401);
    expect((await app.inject({ url: "/v1/pilot/push?storeId=roma", headers: { ...headers(), "x-test-user": "demo" } })).statusCode).toBe(403);
    expect((await app.inject({ url: "/v1/pilot/push?storeId=roma", headers: { ...headers(), "x-pizzaos-proxy-secret": "wrong" } })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url: "/v1/pilot/push/subscriptions", headers: { ...headers(), origin: "https://evil.test" }, payload: { storeId: "roma", subscription } })).statusCode).toBe(403);
  });
  it("checks the assigned host store on reads, subscribe and unsubscribe", async () => {
    const app = await fixture();
    expect((await app.inject({ url: "/v1/pilot/push?storeId=roma", headers: headers(tenant) })).statusCode).toBe(200);
    expect((await app.inject({ url: "/v1/pilot/push?storeId=napoli", headers: headers(tenant) })).statusCode).toBe(404);
    for (const [url, payload] of [["/v1/pilot/push/subscriptions", { storeId: "napoli", subscription }], ["/v1/pilot/push/unsubscribe", { storeId: "napoli", endpoint: subscription.endpoint }]] as const) {
      expect((await app.inject({ method: "POST", url, payload, headers: headers(tenant) })).statusCode).toBe(404);
    }
  });
  it("rejects identity fields, unknown properties and internal push destinations", async () => {
    const app = await fixture();
    for (const payload of [{ storeId: "roma", subscription, customerId: "other" }, { storeId: "roma", subscription: { ...subscription, unknown: true } }, { storeId: "roma", subscription: { ...subscription, endpoint: "https://127.0.0.1/push" } }]) {
      expect((await app.inject({ method: "POST", url: "/v1/pilot/push/subscriptions", headers: headers(), payload })).statusCode).toBe(400);
    }
  });
});
