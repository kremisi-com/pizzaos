// @vitest-environment node
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { createCustomerEngagementService, createMemoryEngagementRepository, registerCustomerEngagementRoutes } from "./customer-engagement";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { OrderingError } from "./ordering-service";
import { customer, operator, root } from "./promotions/promotions.test-fixture";

const configuration = "/v1/pilot/stores/store-a/marketing-automations/customer-of-month";
const results = `${configuration}/results`;
const apps: FastifyInstance[] = [];

afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

async function fixture() {
  const app = Fastify();
  apps.push(app);
  app.setErrorHandler((error, _request, reply) => error instanceof OrderingError
    ? reply.code(error.statusCode).send({ code: error.code }) : reply.send(error));
  const engagement = createCustomerEngagementService({
    repository: createMemoryEngagementRepository(),
    profiles: createCustomerProfileService({ repository: createMemoryCustomerProfiles() }),
    directory: {
      async authorize(actor, storeId) {
        if (actor.id !== root.id && (actor.id !== operator.id || storeId !== "store-a")) throw new OrderingError("forbidden", "Non autorizzato");
      },
      async customers() { return [customer]; },
      async customer() { return customer; },
      async store() { return { timeZone: "Europe/Rome" }; }
    },
    coupons: { async list() { return []; }, async assign() {} },
    sender: { async available() { return false; }, async send() { return "rejected"; }, async reconcile() { return "uncertain"; } },
    async admit() {}
  });
  registerCustomerEngagementRoutes(app, { engagement, async authenticate(request) {
    switch (request.headers["x-test-user"]) {
      case "guest": return null;
      case "customer": return customer;
      case "superadmin": return root;
      default: return operator;
    }
  } });
  await app.ready();
  return app;
}

describe("Cliente del mese: contratto HTTP amministratore", () => {
  it.each([["GET", configuration], ["PATCH", configuration], ["GET", results]] as const)(
    "%s %s richiede sessione e permessi per la sede", async (method, url) => {
      const app = await fixture();
      const payload = method === "PATCH" ? { payload: { validityDays: { expected: 14, value: 21 } } } : {};
      for (const [user, status] of [["guest", 401], ["customer", 403]] as const) {
        expect((await app.inject({ method, url, headers: { "x-test-user": user }, ...payload })).statusCode).toBe(status);
      }
      const otherStore = url.replace("store-a", "store-b");
      expect((await app.inject({ method, url: otherStore, ...payload })).statusCode).toBe(403);
      expect((await app.inject({ method, url: otherStore, headers: { "x-test-user": "superadmin" }, ...payload })).statusCode).toBe(200);
    }
  );

  it("restituisce le impostazioni iniziali e uno storico vuoto", async () => {
    const app = await fixture();
    const initial = await app.inject({ url: configuration });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toMatchObject({ enabled: false, reward: null, validityDays: 14, sendTime: "10:00" });
    const history = await app.inject({ url: results });
    expect(history.statusCode).toBe(200);
    expect(history.json()).toEqual([]);
  });

  it("preserva aggiornamenti concorrenti indipendenti, accetta il replay e rifiuta l'intera patch in conflitto", async () => {
    const app = await fixture();
    const duration = { validityDays: { expected: 14, value: 21 } };
    const schedule = { sendTime: { expected: "10:00", value: "08:15" } };
    const patch = (payload: object) => app.inject({ method: "PATCH", url: configuration, payload });
    for (const response of await Promise.all([patch(duration), patch(schedule)])) expect(response.statusCode).toBe(200);
    const replay = await patch(schedule);
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toMatchObject({ validityDays: 21, sendTime: "08:15" });
    const conflict = await patch({ validityDays: { expected: 21, value: 30 }, sendTime: { expected: "10:00", value: "11:00" } });
    expect(conflict.statusCode).toBe(409);
    expect((await app.inject({ url: configuration })).json()).toMatchObject({ validityDays: 21, sendTime: "08:15" });
  });

  it("richiede un modello, un titolo e un testo per abilitare l'automazione", async () => {
    const app = await fixture();
    const { title, body } = (await app.inject({ url: configuration })).json<{ title: string; body: string }>();
    const enable = { expected: false, value: true };
    const reward = { expected: null, value: { kind: "coupon", templateId: "monthly-coupon" } };
    const titleChange = { expected: title, value: "Complimenti!" };
    const bodyChange = { expected: body, value: "Hai vinto un premio." };
    const patch = (payload: object) => app.inject({ method: "PATCH", url: configuration, payload });

    for (const incomplete of [
      { enabled: enable, title: titleChange, body: bodyChange },
      { enabled: enable, reward, body: bodyChange },
      { enabled: enable, reward, title: titleChange }
    ]) expect((await patch(incomplete)).statusCode).toBe(400);

    expect((await patch({ enabled: enable, reward, title: titleChange, body: bodyChange })).statusCode).toBe(200);
    expect((await patch({ reward: { expected: null, value: { templateId: reward.value.templateId, kind: reward.value.kind } } })).statusCode).toBe(200);
    const removal = { reward: { expected: reward.value, value: null } };
    expect((await patch(removal)).statusCode).toBe(400);
    const disabled = await patch({ enabled: { expected: true, value: false }, ...removal });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json()).toMatchObject({ enabled: false, reward: null, title: titleChange.value, body: bodyChange.value });
  });

  it.each([
    { sendTime: { expected: "10:00", value: "8:00" } },
    { sendTime: { expected: "10:00", value: "24:00" } },
    { validityDays: { expected: 14, value: 0 } },
    { validityDays: { expected: 14, value: 1.5 } },
    { validityDays: { expected: 14, value: "21" } },
    { validityDays: { value: 21 } }
  ])("rifiuta un payload non valido senza applicare aggiornamenti %#", async payload => {
    const app = await fixture();
    const before = (await app.inject({ url: configuration })).json();
    const rejected = await app.inject({ method: "PATCH", url: configuration, payload });
    expect(rejected.statusCode).toBe(400);
    expect((await app.inject({ url: configuration })).json()).toEqual(before);
  });
});
