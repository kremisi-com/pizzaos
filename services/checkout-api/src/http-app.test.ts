// @vitest-environment node
import { Pool } from "pg";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";
import { requestLimits } from "./request-limits";
// Independent HTTP acceptance tests: public factory/options and wire contract only.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import Stripe from "stripe";
import { createConnectTipWebhook } from "./delivery-tips/stripe";
import type { IndividualActor } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import { buildOrderingApp } from "./http-app";

const customer: IndividualActor = { id: "alice", email: "alice@example.it", name: "Alice" };
const unauthorized = () => Object.assign(new Error("Accesso richiesto"), { code: "unauthorized", statusCode: 401 });
const unavailable = async (): Promise<never> => { throw new Error("Unexpected test service call"); };
function fakeService(): OrderingService {
  return {
    session: vi.fn(async (actor) => ({ actor, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => []),
    catalog: unavailable,
    quote: unavailable,
    checkout: unavailable, operatorQuote: unavailable, operatorOrder: unavailable, operatorContact: unavailable, recoverOperatorOrder: unavailable,
    additionQuote: unavailable,
    additions: unavailable,
    orders: vi.fn(async (actor) => { if (!actor) throw unauthorized(); return []; }),
    reconcile: unavailable,
    action: unavailable,
    notes: unavailable,
    searchStoreAddresses: unavailable,
    duplicateStore: unavailable, saveStore: unavailable,
    invite: unavailable,
    tick: vi.fn(async () => undefined),
    reconcileJob: unavailable,
  };
}
const openApps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(openApps.splice(0).map((app) => app.close())); });

describe("individual ordering HTTP boundary", () => {
  it("rejects Connect, checkout and wire receipts before storage without a Stripe client", async () => {
    const pool = new Pool();
    const connect = vi.spyOn(pool, "connect");
    const query = vi.spyOn(pool, "query");
    try {
      const onboarding = createRestaurantOnboarding({
        pool, stripe: undefined, releaseTarget: "production", repository: { transact: unavailable },
        ordering: fakeService(), superadminEmails: [customer.email], adminOrigin: "https://admin.pizzaos.app"
      });
      const { port } = onboarding;
      for (const call of [
        () => port.checkout(customer),
        () => port.trialCheckout(customer, "store", "revision"),
        () => port.existingGrowCheckout(customer, "store"),
        () => port.commercial(customer, "store", { action: "wire", revision: "revision", cents: 100 }),
        () => port.connect(customer, "store", "new"),
        () => port.inviteStripe(customer, "store", "revision"),
        () => port.billingProfile(customer, "store"),
        () => port.startBillingCard(customer, "store", "request")
      ]) await expect((async () => call())()).rejects.toMatchObject({ statusCode: 503 });
      expect(query).not.toHaveBeenCalled();
      expect(connect).not.toHaveBeenCalled();
    } finally { connect.mockRestore(); query.mockRestore(); await pool.end(); }
  });

  it("reports disabled payments and blocks cash, card, counter orders and both webhook dispatchers", async () => {
    const service = fakeService();
    const publicReleaseSha = "a".repeat(40);
    const webhook = vi.fn(async () => {});
    const app = buildOrderingApp({ service, publicReleaseSha, paymentsDisabled: true, webhook, connectWebhook: webhook,
      authenticate: async () => customer, authorizeProxy: () => true });
    openApps.push(app);
    expect((await app.inject("/health")).json()).toEqual({
      status: "ok", target: "production", mode: "public", paymentsDisabled: true, sha: publicReleaseSha
    });
    for (const url of ["/v1/pilot/checkouts", "/v1/pilot/operator/orders", "/v1/stripe/webhook", "/v1/stripe/connect-webhook"]) {
      for (const method of ["cash", "card"]) {
        const response = await app.inject({ method: "POST", url, headers: { "stripe-signature": "fixture" }, payload: { method } });
        expect(response.statusCode).toBe(503);
        expect(response.json()).toMatchObject({ code: "service_unavailable" });
      }
    }
    expect(webhook).not.toHaveBeenCalled();
    expect((await app.inject("/v1/pilot/session")).statusCode).toBe(200);
  });

  it("keeps electronic tips blocked before dispatch even when cash is enabled", async () => {
    const app = buildOrderingApp({ service: fakeService(), paymentsDisabled: true, allowAuthorizedCash: true,
      authenticate: async () => customer, authorizeProxy: () => true });
    openApps.push(app);
    const handler = vi.fn(async () => ({}));
    const actions = ["", "/reconcile", "/cancel"];
    for (const action of actions) app.post("/v1/pilot/orders/:id/tip" + action, handler);
    for (const action of actions) {
      expect((await app.inject({ method: "POST", url: "/v1/pilot/orders/example/tip" + action })).statusCode).toBe(503);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("reports the server-bound public release with zero stores and no caller-selected mode", async () => {
    const sha = "a".repeat(40);
    for (const publicReleaseSha of [sha, undefined]) {
      const service = fakeService();
      const app = buildOrderingApp({ service, publicReleaseSha, authenticate: async () => null, authorizeProxy: () => false });
      openApps.push(app);
      const response = await app.inject({ url: "/health?mode=public", headers: { "x-pizzaos-release-sha": "x".repeat(40) } });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(publicReleaseSha
        ? { status: "ok", target: "production", mode: "public", sha, paymentsDisabled: false }
        : { status: "ok" });
      if (publicReleaseSha) expect(response.headers["cache-control"]).toBe("no-store");
      const session = await app.inject("/v1/pilot/session");
      expect(session.statusCode).toBe(403);
      expect(session.json()).toMatchObject({ code: "forbidden" });
      expect(service.session).not.toHaveBeenCalled();
      expect(service.stores).not.toHaveBeenCalled();
    }
  });
  it("verifies the raw Connect delivery tip webhook without accepting the ordering signing secret", async () => {
    const stripe = new Stripe("sk_test_fixture");
    const providerEvent = vi.fn(async () => {});
    const connectWebhook = createConnectTipWebhook(stripe, "whsec_connect_fixture", false, { providerEvent });
    const webhook = vi.fn(async () => {});
    const app = buildOrderingApp({ service: fakeService(), authenticate: async () => null, authorizeProxy: () => false,
      webhook, connectWebhook });
    openApps.push(app);
    const event = { type: "payment_intent.succeeded", account: "acct_roma", livemode: false,
      data: { object: { object: "payment_intent", id: "pi_tip", metadata: { pizzaosDeliveryTipId: "tip" } } } };
    const payload = JSON.stringify(event, null, 2);
    const send = (secret: string) => app.inject({ method: "POST", url: "/v1/stripe/connect-webhook", payload, headers: {
      "content-type": "application/json", "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret })
    } });
    expect((await send("whsec_connect_fixture")).statusCode).toBe(204);
    expect((await send("whsec_order_fixture")).statusCode).toBe(400);
    expect(providerEvent).toHaveBeenCalledWith("acct_roma", "pi_tip", "tip");
    expect(providerEvent).toHaveBeenCalledTimes(1);
    expect(webhook).not.toHaveBeenCalled();
  });
  it("allows anonymous session and catalog discovery, denies anonymous order reads", async () => {
    const service = fakeService();
    const app = buildOrderingApp({ service, authenticate: async () => null }); openApps.push(app);
    const session = await app.inject({ method: "GET", url: "/v1/pilot/session" });
    expect(session.statusCode).toBe(200);
    expect(session.json()).toEqual({ actor: null, superadmin: false, storeIds: [] });
    expect((await app.inject({ method: "GET", url: "/v1/pilot/stores" })).statusCode).toBe(200);
    const orders = await app.inject({ method: "GET", url: "/v1/pilot/orders" });
    expect(orders.statusCode).toBe(401);
    expect(orders.json()).toMatchObject({ code: "unauthorized", message: expect.any(String) });
  });

  it("nega la duplicazione dal proxy cliente anche con una sessione valida", async () => {
    const app = buildOrderingApp({ service: fakeService(), customerOrigin: "https://cliente.example", authenticate: async () => customer });
    openApps.push(app);
    const response = await app.inject({ method: "POST", url: "/v1/pilot/stores/store-a/duplicate",
      headers: { "x-pizzaos-origin": "https://cliente.example" }, payload: { mode: "preview" } });
    expect(response.statusCode).toBe(403);
  });

  it("uses authenticated identity without trusting impersonation headers", async () => {
    const service = fakeService();
    const app = buildOrderingApp({ service, authenticate: async (request) => request.headers.cookie === "session=valid" ? customer : null }); openApps.push(app);
    const spoofed = await app.inject({ method: "GET", url: "/v1/pilot/orders", headers: { "x-user-id": customer.id, "x-user-email": customer.email, "x-superadmin": "true" } });
    expect(spoofed.statusCode).toBe(401);
    const authenticated = await app.inject({ method: "GET", url: "/v1/pilot/orders", headers: { cookie: "session=valid", "x-user-id": "someone-else" } });
    expect(authenticated.statusCode).toBe(200);
    expect(service.orders).toHaveBeenLastCalledWith(customer, undefined);
  });

  it("rejects invalid JSON and malformed cart before invoking the service", async () => {
    const service = fakeService();
    const quote = vi.fn(unavailable); service.quote = quote;
    const app = buildOrderingApp({ service, authenticate: async () => customer }); openApps.push(app);
    for (const payload of ["{", JSON.stringify({ cart: null }), JSON.stringify({ cart: { storeId: "roma", lines: "not-an-array" } })]) {
      const response = await app.inject({ method: "POST", url: "/v1/pilot/quote", headers: { "content-type": "application/json" }, payload });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: "invalid_input", message: expect.any(String) });
    }
    expect(quote).not.toHaveBeenCalled();
  });

  it("rejects JSON mutations without the required content type", async () => {
    const service = fakeService();
    const app = buildOrderingApp({ service, authenticate: async () => customer }); openApps.push(app);
    const response = await app.inject({ method: "POST", url: "/v1/pilot/quote", headers: { "content-type": "text/plain" }, payload: "{}" });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
    expect(response.statusCode).toBeLessThan(500);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
  });

  it("blocks mutations rejected by origin authorization", async () => {
    const service = fakeService();
    const app = buildOrderingApp({ service, authenticate: async () => customer, authorizeProxy: () => false }); openApps.push(app);
    const response = await app.inject({ method: "PATCH", url: "/v1/pilot/orders/order-1/notes", headers: { origin: "https://foreign.example", "content-type": "application/json" }, payload: { notes: "Spoof" } });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: "forbidden", message: expect.any(String) });
  });

  it("passes original webhook bytes and signature to verification", async () => {
    const service = fakeService();
    const webhook = vi.fn(async (body: Buffer, signature: string) => { void body; void signature; });
    const app = buildOrderingApp({ service, authenticate: async () => null, webhook }); openApps.push(app);
    const raw = '{ "id" : "evt_1", "data": {"value":1} }\n';
    const response = await app.inject({ method: "POST", url: "/v1/stripe/webhook", headers: { "content-type": "application/json", "stripe-signature": "t=123,v1=signed" }, payload: raw });
    expect(response.statusCode).toBeGreaterThanOrEqual(200);
    expect(response.statusCode).toBeLessThan(300);
    expect(webhook).toHaveBeenCalledOnce();
    const args = webhook.mock.calls[0];
    expect(Buffer.isBuffer(args?.[0])).toBe(true);
    expect(args?.[0].toString("utf8")).toBe(raw);
    expect(args?.[1]).toBe("t=123,v1=signed");
  });

  it("maps signature verification failures to a public client error", async () => {
    const service = fakeService();
    const app = buildOrderingApp({ service, authenticate: async () => null, webhook: async () => { throw Object.assign(new Error("Firma webhook non valida."), { code: "invalid_input", statusCode: 400 }); } }); openApps.push(app);
    const response = await app.inject({ method: "POST", url: "/v1/stripe/webhook", headers: { "content-type": "application/json", "stripe-signature": "bad" }, payload: "{}" });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input", message: expect.any(String) });
  });
});

describe("quote del confine HTTP", () => {
  it("separa accesso, letture, MCP e webhook prima dei gestori", async () => {
    const app = buildOrderingApp({
      service: fakeService(), authenticate: async () => null,
      requestLimits: requestLimits({ PIZZAOS_RATE_LIMIT_ACCESS: "1", PIZZAOS_RATE_LIMIT_ORDINARY: "1",
        PIZZAOS_RATE_LIMIT_INTEGRATION: "1", PIZZAOS_RATE_LIMIT_WEBHOOK: "1" }),
      mcpPublicRoutes: new Set(["/mcp"]), authHandler: async () => new Response("ok")
    });
    openApps.push(app);
    app.get("/mcp", async () => "ok");
    await app.ready();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const concurrent = await Promise.all([app.inject("/health"), app.inject("/health")]);
      expect(concurrent.map(r => r.statusCode).sort()).toEqual([200, 429]);
      const rejected = concurrent.find(r => r.statusCode === 429)!;
      expect(rejected.headers["retry-after"]).toBe("60");
      expect(rejected.headers["x-request-id"]).toBeTruthy();
      expect(rejected.json()).toMatchObject({ code: "rate_limited", requestId: rejected.headers["x-request-id"] });
      expect((await app.inject("/mcp")).statusCode).toBe(200);
      expect((await app.inject("/mcp")).statusCode).toBe(429);
      expect((await app.inject("/api/pilot/auth/demo")).statusCode).toBe(200);
      expect((await app.inject("/api/pilot/auth/demo")).statusCode).toBe(429);
      const hook = () => app.inject({ method: "POST", url: "/v1/stripe/webhook" });
      expect((await hook()).statusCode).toBe(400);
      expect((await hook()).statusCode).toBe(429);
      clock.mockReturnValue(now + 60_000);
      expect((await app.inject("/health")).statusCode).toBe(200);
    } finally { clock.mockRestore(); }
  });

  it("le letture della sessione non consumano i tentativi di accesso", async () => {
    const app = buildOrderingApp({ service: fakeService(), authenticate: async () => null,
      authHandler: async () => new Response("ok"),
      requestLimits: requestLimits({ PIZZAOS_RATE_LIMIT_ACCESS: "1", PIZZAOS_RATE_LIMIT_ORDINARY: "2" }) });
    openApps.push(app);
    expect((await app.inject("/api/pilot/auth/mode")).statusCode).toBe(200);
    expect((await app.inject("/api/pilot/auth/session?check=1")).statusCode).toBe(200);
    expect((await app.inject("/api/pilot/auth/mode")).statusCode).toBe(429);
    const login = () => app.inject({ method: "POST", url: "/api/pilot/auth/demo" });
    expect((await login()).statusCode).toBe(200);
    expect((await login()).statusCode).toBe(429);
  });

  it("ignora le reti dichiarate dai chiamanti non autorizzati", async () => {
    const app = buildOrderingApp({ service: fakeService(), authenticate: async () => null,
      authorizeProxy: req => req.headers["x-pizzaos-proxy-secret"] === "test",
      requestLimits: requestLimits({ PIZZAOS_RATE_LIMIT_ORDINARY: "1" }) });
    openApps.push(app);
    const get = (key: string, secret = "") => app.inject({ url: "/health", headers: {
      "x-forwarded-for": key, "x-pizzaos-client-network": key.repeat(64), "x-pizzaos-proxy-secret": secret
    } });
    expect((await get("a")).statusCode).toBe(200);
    expect((await get("b")).statusCode).toBe(429);
    expect((await get("a", "test")).statusCode).toBe(200);
    expect((await get("b", "test")).statusCode).toBe(200);
    expect((await get("a", "test")).statusCode).toBe(429);
  });

  it("rifiuta quote non intere o disabilitate", () => {
    for (const value of ["", "0", "1.5", "-1", "Infinity"]) {
      expect(() => requestLimits({ PIZZAOS_RATE_LIMIT_ACCESS: value })).toThrow("PIZZAOS_RATE_LIMIT_ACCESS");
    }
  });

  it("distingue gli indirizzi della piattaforma soltanto su Vercel", async () => {
    for (const vercel of ["0", "1"]) {
      const app = buildOrderingApp({ service: fakeService(), authenticate: async () => null,
        requestLimits: requestLimits({ VERCEL: vercel, PIZZAOS_RATE_LIMIT_ORDINARY: "1" }) });
      openApps.push(app);
      const get = (ip: string) => app.inject({ url: "/health", headers: { "x-vercel-forwarded-for": ip } });
      expect((await get("192.0.2.1")).statusCode).toBe(200);
      expect((await get("192.0.2.2")).statusCode).toBe(vercel === "1" ? 200 : 429);
      expect((await get("192.0.2.1")).statusCode).toBe(429);
    }
  });
});
