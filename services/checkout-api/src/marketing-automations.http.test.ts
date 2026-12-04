// @vitest-environment node
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { IndividualActor } from "@pizzaos/domain";
import { createCustomerEngagementService, createMemoryEngagementRepository, registerCustomerEngagementRoutes } from "./customer-engagement";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { OrderingError } from "./ordering-service";

const operator: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const customer: IndividualActor = { id: "customer", name: "Cliente", email: "customer@example.test" };
const path = "/v1/pilot/stores/store-a/marketing-automations";
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
async function fixture() {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => error instanceof OrderingError
    ? reply.code(error.statusCode).send({ code: error.code }) : reply.send(error));
  const engagement = createCustomerEngagementService({
    repository: createMemoryEngagementRepository(),
    profiles: createCustomerProfileService({ repository: createMemoryCustomerProfiles() }),
    directory: {
      async authorize(actor, storeId) {
        if (actor.id !== operator.id || storeId !== "store-a") throw new OrderingError("forbidden", "Non autorizzato");
      },
      async customers() { return [customer]; }, async customer() { return customer; },
      async store() { return { timeZone: "Europe/Rome" }; }
    },
    coupons: { async list() { return []; }, async assign() {} },
    sender: { async available() { return false; }, async send() { return "rejected"; }, async reconcile() { return "uncertain"; } },
    async admit() {}
  });
  registerCustomerEngagementRoutes(app, { engagement, async authenticate(request) {
    return request.headers["x-test-user"] === "guest" ? null : request.headers["x-test-user"] === "customer" ? customer : operator;
  } });
  apps.push(app); await app.ready(); return app;
}

describe("automazioni marketing: contratto HTTP", () => {
  it.each(["GET", "PATCH", "deliveries"] as const)("%s richiede sessione e ruolo per la sede", async operation => {
    const app = await fixture();
    const method = operation === "PATCH" ? "PATCH" : "GET";
    const url = operation === "deliveries" ? `${path}/deliveries` : path;
    for (const [user, status] of [["guest", 401], ["customer", 403]] as const) {
      const response = await app.inject({ method, url, headers: { "x-test-user": user },
        ...(method === "PATCH" ? { payload: { reviewSendTime: { expected: "10:00", value: "11:30" } } } : {}) });
      expect(response.statusCode).toBe(status);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
    expect((await app.inject({ method, url: url.replace("store-a", "store-b"),
      ...(method === "PATCH" ? { payload: { reviewSendTime: { expected: "10:00", value: "11:30" } } } : {}) })).statusCode).toBe(403);
  });

  it("salva e rilegge orari indipendenti; un conflitto rifiuta l'intera patch", async () => {
    const app = await fixture();
    const input = { reviewSendTime: { expected: "10:00", value: "12:15" }, birthdaySendTime: { expected: "10:00", value: "09:30" } };
    for (let attempt = 0; attempt < 2; attempt++) {
      const saved = await app.inject({ method: "PATCH", url: path, payload: input });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({ reviewSendTime: "12:15", birthdaySendTime: "09:30", inactivityEnabled: false });
    }
    const conflict = await app.inject({ method: "PATCH", url: path, payload: {
      inactivityDays: { expected: 30, value: 60 }, reviewSendTime: { expected: "10:00", value: "16:00" }
    } });
    expect(conflict.statusCode).toBe(409);
    expect((await app.inject({ url: path })).json()).toMatchObject({ inactivityDays: 30, reviewSendTime: "12:15" });
    expect((await app.inject({ url: `${path}/deliveries` })).json()).toEqual([]);
  });

  it.each([
    {}, null, [], { customerId: "forged" },
    { inactivityEnabled: true },
    { reviewSendTime: { expected: "10:00", value: "25:00" } },
    { inactivityDays: { expected: 30, value: 31 } },
    { reviewValidityDays: { expected: 14, value: 0 } },
    { birthdaySendTime: { expected: "10:00", value: "09:00", extra: true } }
  ])("rifiuta payload fuori contratto %# senza effetti", async payload => {
    const app = await fixture();
    const before = (await app.inject({ url: path })).json();
    const response = await app.inject({ method: "PATCH", url: path, payload: JSON.stringify(payload), headers: { "content-type": "application/json" } });
    expect(response.statusCode).toBe(400);
    expect((await app.inject({ url: path })).json()).toEqual(before);
  });

  it.each([path, `${path}/deliveries`])("rifiuta query su %s", async url => {
    const app = await fixture();
    expect((await app.inject({ url: `${url}?storeId=store-b` })).statusCode).toBe(400);
  });
});
