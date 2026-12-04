// @vitest-environment node
// Independent HTTP acceptance tests: approved requirements/public contracts only.
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { IndividualActor } from "@pizzaos/domain";
import { createCustomerEngagementService, createMemoryEngagementRepository, registerCustomerEngagementRoutes } from "./customer-engagement";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { OrderingError } from "./ordering-service";

const operator: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const customer: IndividualActor = { id: "customer", name: "Cliente", email: "customer@example.test" };
const path = "/v1/pilot/stores/store-a/review-request";
const googleReviewUrl = "https://g.page/r/store-a/review";
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
async function fixture() {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof OrderingError) return reply.code(error.statusCode).send({ code: error.code });
    return reply.send(error);
  });
  const engagement = createCustomerEngagementService({
    repository: createMemoryEngagementRepository(),
    profiles: createCustomerProfileService({ repository: createMemoryCustomerProfiles() }),
    directory: {
      async authorize(actor, storeId) { if (actor.id !== operator.id || storeId !== "store-a") throw new OrderingError("forbidden", "Non autorizzato"); },
      async customers() { return [customer]; }, async customer() { return customer; }, async store() { return { timeZone: "Europe/Rome" }; }
    },
    coupons: { async list() { return []; }, async assign() {} },
    sender: { async available() { return false; }, async send() { return "rejected"; }, async reconcile() { return "uncertain"; } },
    async admit() {}
  });
  registerCustomerEngagementRoutes(app, { engagement, async authenticate(request) { return request.headers["x-test-user"] === "guest" ? null : request.headers["x-test-user"] === "customer" ? customer : operator; } });
  apps.push(app); await app.ready();
  return app;
}
const enable = { enabled: { expected: false, value: true }, googleReviewUrl: { expected: null, value: googleReviewUrl } };

describe("richieste recensione: contratto HTTP indipendente", () => {
  it.each(["GET", "PATCH"] as const)("%s richiede autenticazione e permessi sede", async method => {
    const app = await fixture();
    for (const [user, statusCode] of [["guest", 401], ["customer", 403]] as const) {
      const response = await app.inject({ method, url: path, headers: { "x-test-user": user }, ...(method === "PATCH" ? { payload: enable } : {}) });
      expect(response.statusCode).toBe(statusCode);
    }
    const denied = await app.inject({ method, url: path.replace("store-a", "store-b"), ...(method === "PATCH" ? { payload: enable } : {}) });
    expect(denied.statusCode).toBe(403);
  });

  it("GET restituisce default e PATCH restituisce configurazione canonica e retry innocuo", async () => {
    const app = await fixture();
    const defaults = await app.inject({ url: path });
    expect(defaults.statusCode).toBe(200); expect(defaults.json()).toEqual({ enabled: false, googleReviewUrl: null });
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await app.inject({ method: "PATCH", url: path, payload: enable });
      expect(response.statusCode).toBe(200); expect(response.json()).toEqual({ enabled: true, googleReviewUrl });
    }
    expect((await app.inject({ url: path })).json()).toEqual({ enabled: true, googleReviewUrl });
  });

  it.each(["GET", "PATCH"] as const)("%s rifiuta qualsiasi query", async method => {
    const app = await fixture();
    const response = await app.inject({ method, url: `${path}?unknown=true`, ...(method === "PATCH" ? { payload: enable } : {}) });
    expect(response.statusCode).toBe(400);
    expect((await app.inject({ url: path })).json()).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it.each([
    { ...enable, customerId: "forged" },
    { enabled: true },
    { enabled: { expected: false, value: true, extra: true }, googleReviewUrl: enable.googleReviewUrl },
    { enabled: { value: true }, googleReviewUrl: enable.googleReviewUrl },
    { enabled: { expected: false, value: "true" }, googleReviewUrl: enable.googleReviewUrl },
    { enabled: { expected: false, value: true }, googleReviewUrl: { expected: null, value: 123 } },
    { enabled: { expected: false, value: true }, googleReviewUrl: { expected: null, value: "https://example.test/review", extra: true } },
    null,
    []
  ])("rifiuta body fuori contratto %# senza applicare campi", async payload => {
    const app = await fixture();
    const response = await app.inject({ method: "PATCH", url: path, payload: JSON.stringify(payload), headers: { "content-type": "application/json" } });
    expect(response.statusCode).toBe(400);
    expect((await app.inject({ url: path })).json()).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it.each(["http://example.test/review", "https://user:password@example.test/review", "javascript:alert(1)", ""])("rifiuta link %s", async value => {
    const app = await fixture();
    const response = await app.inject({ method: "PATCH", url: path, payload: { enabled: enable.enabled, googleReviewUrl: { expected: null, value } } });
    expect(response.statusCode).toBe(400);
    expect((await app.inject({ url: path })).json()).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it("attivazione richiede URL; omissione preserva e null richiede disattivazione atomica", async () => {
    const app = await fixture();
    expect((await app.inject({ method: "PATCH", url: path, payload: { enabled: enable.enabled } })).statusCode).toBe(400);
    expect((await app.inject({ method: "PATCH", url: path, payload: enable })).statusCode).toBe(200);
    const invalid = await app.inject({ method: "PATCH", url: path, payload: { googleReviewUrl: { expected: googleReviewUrl, value: null } } });
    expect(invalid.statusCode).toBe(400);
    expect((await app.inject({ url: path })).json()).toEqual({ enabled: true, googleReviewUrl });
    const disabled = await app.inject({ method: "PATCH", url: path, payload: { enabled: { expected: true, value: false } } });
    expect(disabled.statusCode).toBe(200); expect(disabled.json()).toEqual({ enabled: false, googleReviewUrl });
    await app.inject({ method: "PATCH", url: path, payload: { enabled: { expected: false, value: true } } });
    const cleared = await app.inject({ method: "PATCH", url: path, payload: { enabled: { expected: true, value: false }, googleReviewUrl: { expected: googleReviewUrl, value: null } } });
    expect(cleared.statusCode).toBe(200); expect(cleared.json()).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it("conflitto restituisce 409 e non applica disattivazione parziale", async () => {
    const app = await fixture(); await app.inject({ method: "PATCH", url: path, payload: enable });
    const response = await app.inject({ method: "PATCH", url: path, payload: { enabled: { expected: true, value: false }, googleReviewUrl: { expected: null, value: "https://example.test/review" } } });
    expect(response.statusCode).toBe(409); expect(response.json()).toMatchObject({ code: "revision_conflict" });
    expect((await app.inject({ url: path })).json()).toEqual({ enabled: true, googleReviewUrl });
  });
});
