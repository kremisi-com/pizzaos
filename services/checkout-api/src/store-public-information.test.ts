// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { IndividualActor, IndividualStore } from "@pizzaos/domain";
import { buildOrderingApp } from "./http-app";
import { createOrderingService } from "./ordering-service";
import type { OrderingRepository, OrderingState } from "./ordering-contract";

const owner: IndividualActor = { id: "owner", name: "Titolare", email: "owner@example.test" };
const operator: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const customer: IndividualActor = { id: "customer", name: "Cliente", email: "customer@example.test" };
const information = { notice: "Ingresso dal cortile", websiteUrl: "https://example.test/menu", facebookUrl: "https://facebook.com/example",
  instagramUrl: "https://instagram.com/example", allergenNotice: "Chiedere per il glutine", services: "Terrazza", paymentMethods: "Carte e contanti" };
const store: IndividualStore = { id: "roma", name: "Roma", address: "Via Roma 12", latitude: 41.9, longitude: 12.5,
  acceptingOrders: false, ingredients: [{ id: "dough", name: "Impasto", stock: 17 }], products: [], slots: [], deliveryBands: [],
  orderSchedule: { revision: 5, days: [1, 2, 3, 4, 5, 6, 7].map(weekday => ({ weekday,
    windows: weekday === 1 ? [{ startMinute: 1140, endMinute: 1380, capacity: 15 }] : [] })) } };
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

function fixture() {
  let state: OrderingState = { stores: { roma: structuredClone(store), napoli: { ...structuredClone(store), id: "napoli" } },
    memberships: [{ storeId: "roma", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  let queue: Promise<unknown> = Promise.resolve();
  const repository: OrderingRepository = { transact(work) {
    const result = queue.then(async () => { const draft = structuredClone(state); const output = await work(draft); state = draft; return structuredClone(output); });
    queue = result.catch(() => undefined); return result;
  } };
  const unavailable = async (): Promise<never> => { throw new Error("Unexpected payment call"); };
  function open() {
    const service = createOrderingService({ repository, superadminEmails: [owner.email],
      now: () => new Date("2026-11-30T18:00:00Z"),
      payments: { create: unavailable, read: unavailable, cancel: unavailable, refund: unavailable, readRefund: unavailable } });
    const app = buildOrderingApp({ service, authenticate: async request => [owner, operator, customer].find(actor => actor.id === request.headers["x-test-actor"]) ?? null });
    apps.push(app); return { app, service };
  }
  const { app, service } = open();
  const read = (actor: IndividualActor | null = null, target = app, id = "roma") => target.inject({ method: "GET", url: `/v1/pilot/stores/${id}`, headers: actor ? { "x-test-actor": actor.id } : {} });
  const put = (payload: Record<string, unknown>, actor: IndividualActor | null = operator, id = "roma") => app.inject({ method: "PUT", url: `/v1/pilot/stores/${id}`, headers: actor ? { "x-test-actor": actor.id } : {}, payload });
  async function current() { const response = await read(operator); expect(response.statusCode).toBe(200); return response.json<IndividualStore>(); }
  return { app, service, open, read, put, current };
}

describe("informazioni pubbliche della sede: contratto HTTP e servizio", () => {
  it("salva e conserva tutte le informazioni dopo un riavvio sullo stesso repository", async () => {
    const f = fixture();
    const saved = await f.put({ ...await f.current(), publicInformation: information });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toMatchObject({ publicInformation: information });
    const restarted = f.open();
    for (const actor of [null, customer, operator]) {
      expect((await f.read(actor, restarted.app)).json()).toMatchObject({ address: store.address, publicInformation: information });
      expect(await restarted.service.catalog("roma", actor)).toMatchObject({ publicInformation: information });
    }
    expect((await restarted.service.stores())[0]).toMatchObject({ publicInformation: information });
  });

  it("distingue configurazione omessa da oggetto vuoto", async () => {
    const f = fixture();
    expect((await f.put({ ...await f.current(), publicInformation: information })).statusCode).toBe(200);
    const { publicInformation: omitted, ...rest } = await f.current();
    expect(omitted).toEqual(information);
    expect((await f.put({ ...rest, name: "Roma aggiornata" })).statusCode).toBe(200);
    expect((await f.read()).json()).toMatchObject({ publicInformation: information });
    expect((await f.put({ ...await f.current(), publicInformation: {} })).statusCode).toBe(200);
    expect(Object.keys((await f.read()).json<IndividualStore>().publicInformation ?? {})).toHaveLength(0);
  });

  it("proietta gli orari senza capacità o revisione e mantiene private le scorte", async () => {
    const f = fixture();
    for (const actor of [null, customer]) {
      const publicStore = (await f.read(actor)).json<IndividualStore>();
      expect(publicStore.address).toBe(store.address);
      expect(publicStore.openingHours).toEqual(store.orderSchedule!.days.map(day => ({ weekday: day.weekday,
        windows: day.windows.map(({ startMinute, endMinute }) => ({ startMinute, endMinute })) })));
      expect(publicStore).not.toHaveProperty("orderSchedule");
      expect(publicStore).not.toHaveProperty("configurationRevision");
      for (const ingredient of publicStore.ingredients) expect(ingredient).not.toHaveProperty("stock");
    }
    const saved = await f.put({ ...await f.current(), openingHours: [{ weekday: 1, windows: [{ startMinute: 0, endMinute: 1 }] }] });
    expect(saved.statusCode).toBe(200);
    expect((await f.read()).json<IndividualStore>().openingHours?.[0].windows).toEqual([{ startMinute: 1140, endMinute: 1380 }]);
  });

  it.each([
    { websiteUrl: "javascript:alert(1)" }, { websiteUrl: "data:text/html,hello" }, { websiteUrl: "ftp://example.test" },
    { facebookUrl: "https://name:password@example.test" }, { instagramUrl: "https://example.test/" + "a".repeat(2048) },
    { notice: "a".repeat(2001) }, { allergenNotice: "a".repeat(2001) }, { services: "a".repeat(2001) },
    { paymentMethods: "a".repeat(2001) }, { unknown: "non ammesso" },
  ])("rifiuta atomicamente dati invalidi %j", async invalid => {
    const f = fixture();
    const previous = await f.current();
    const response = await f.put({ ...previous, name: "Non salvare", publicInformation: { ...information, ...invalid } });
    expect(response.statusCode).toBe(400);
    expect(await f.current()).toEqual(previous);
  });

  it("accetta limiti massimi e testo semplice senza interpretare HTML", async () => {
    const f = fixture();
    const websiteUrl = "https://example.test/".padEnd(2048, "a");
    const value = { ...information, notice: "a".repeat(2000), websiteUrl, allergenNotice: "<b>Chiedere al personale</b>" };
    expect((await f.put({ ...await f.current(), publicInformation: value })).statusCode).toBe(200);
    expect((await f.read()).json()).toMatchObject({ publicInformation: value });
  });

  it("blocca ospiti, clienti, operatori di altre sedi e revisioni obsolete", async () => {
    const f = fixture();
    const previous = await f.current();
    const payload = { ...previous, publicInformation: information };
    expect((await f.put(payload, null)).statusCode).toBe(401);
    expect((await f.put(payload, customer)).statusCode).toBe(403);
    expect((await f.put({ ...payload, id: "napoli" }, operator, "napoli")).statusCode).toBe(403);
    expect(await f.current()).toEqual(previous);
    expect((await f.put(payload)).statusCode).toBe(200);
    expect((await f.put({ ...payload, publicInformation: {} })).statusCode).toBe(409);
    expect((await f.read()).json()).toMatchObject({ publicInformation: information });
  });
});
