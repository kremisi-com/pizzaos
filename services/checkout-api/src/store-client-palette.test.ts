// @vitest-environment node
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { IndividualActor, IndividualStore } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { deriveRealtimeProjection } from "./realtime/projection";

const accounts = {
  owner: { id: "owner", name: "Titolare", email: "owner@example.test" },
  operator: { id: "operator", name: "Operatore Roma", email: "roma@example.test" },
  outsider: { id: "outsider", name: "Operatore Milano", email: "milano@example.test" },
  customer: { id: "customer", name: "Cliente", email: "cliente@example.test" },
} satisfies Record<string, IndividualActor>;
type Account = keyof typeof accounts;
const path = "/v1/pilot/stores/roma";
const palette = { primary: "#112233", secondary: "#abcdef" };
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
function store(id: string): IndividualStore {
  return { id, name: id, latitude: 41.9, longitude: 12.5, acceptingOrders: true, deliveryBands: [], products: [], ingredients: [], slots: [] };
}
function fixture() {
  const diagnostics = createDiagnostics({ level: "silent" });
  let state: OrderingState = {
    stores: { roma: { ...store("roma"), orderingSubdomain: "roma" }, milano: store("milano") },
    memberships: [{ storeId: "roma", email: accounts.operator.email }, { storeId: "milano", email: accounts.outsider.email }],
    orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  let tail = Promise.resolve();
  const repository: OrderingRepository = {
    transact(work) {
      const result = tail.then(async () => {
        const draft = structuredClone(state);
        const value = await work(draft);
        state = draft;
        return structuredClone(value);
      });
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
  };
  const service = createOrderingService({ repository, superadminEmails: [accounts.owner.email], diagnostics,
    now: () => new Date("2030-01-01T12:00:00Z"),
    payments: {
      create: async ({ orderId }) => ({ id: orderId, status: "paid" }),
      read: async id => ({ id, status: "paid" }), cancel: async id => ({ id, status: "cancelled" }),
      refund: async ({ intentId }) => ({ id: intentId, status: "succeeded" }), readRefund: async id => ({ id, status: "succeeded" }),
    },
  });
  const app = buildOrderingApp({ service, diagnostics,
    orderingSites: { domain: "pizzaos.example", origins: ["https://client.pizzaos.example"], repository },
    authenticate: async request => Object.values(accounts).find(account => account.id === request.headers["x-test-account"]) ?? null });
  apps.push(app);
  const request = (method: "GET" | "PUT", url: string, account?: Account, payload?: Record<string, unknown>) =>
    app.inject({ method, url, payload, headers: account ? { "x-test-account": accounts[account].id } : {} });
  const read = async () => {
    const response = await request("GET", path, "owner");
    expect(response.statusCode, response.body).toBe(200);
    return response.json<IndividualStore>();
  };
  const save = async (change: Record<string, unknown>, account: Account = "operator") => request("PUT", path, account, { ...await read(), ...change });
  return { app, request, read, save, projection: () => deriveRealtimeProjection({ ...state }) };
}

describe("palette client: contratto HTTP e isolamento sede", () => {
  it.each([palette, { primary: "#FFFFFF", secondary: "#000000" }, { primary: "#FFFF00", secondary: "#a0b1c2" }])("salva una palette completa valida (%j)", async clientPalette => {
    const f = fixture();
    const response = await f.save({ clientPalette });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ clientPalette });
    expect(await f.read()).toMatchObject({ clientPalette });
  });

  it.each([
    {}, { primary: "#112233" }, { secondary: "#112233" },
    { ...palette, extra: true }, { primary: null, secondary: "#112233" },
    { primary: 123456, secondary: "#112233" }, { primary: [], secondary: "#112233" },
    { primary: "#fff", secondary: "#112233" }, { primary: "#112233", secondary: "#fffffff" },
    { primary: "#12345g", secondary: "#112233" }, { primary: " #112233", secondary: "#112233" },
    { primary: "#112233", secondary: "#112233 " }, { primary: "white", secondary: "#112233" },
    "#112233", [], 1, true,
  ])("rifiuta atomicamente una palette non esatta (%j)", async clientPalette => {
    const f = fixture();
    expect((await f.save({ clientPalette: palette })).statusCode).toBe(200);
    const before = await f.read();
    const projection = f.projection();
    const response = await f.save({ name: "Non salvata", clientPalette });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(await f.read()).toEqual(before);
    expect(f.projection()).toEqual(projection);
  });

  it("conserva la palette omessa e ripristina esplicitamente con null", async () => {
    const f = fixture();
    expect((await f.save({ clientPalette: palette })).statusCode).toBe(200);
    const saved = await f.read();
    const omitted: Record<string, unknown> = { ...saved, contactPhone: "0612345" };
    delete omitted.clientPalette;
    const retained = await f.request("PUT", path, "operator", omitted);
    expect(retained.statusCode, retained.body).toBe(200);
    expect(retained.json()).toMatchObject({ clientPalette: palette, contactPhone: "0612345" });
    const reset = await f.save({ clientPalette: null });
    expect(reset.statusCode, reset.body).toBe(200);
    expect(reset.json()).toMatchObject({ clientPalette: null, contactPhone: "0612345" });
    expect((await f.request("GET", path)).json()).toMatchObject({ clientPalette: null });
    const identity = await f.app.inject({ url: "/v1/pilot/ordering-site", headers: { "x-pizzaos-origin": "https://roma.pizzaos.example" } });
    expect(identity.statusCode, identity.body).toBe(200);
    expect(identity.json()).toMatchObject({ storeId: "roma", clientPalette: null });
  });

  it.each([[undefined, 401], ["customer", 403], ["outsider", 403]] as const)("nega la modifica a %s con HTTP %s", async (account, status) => {
    const f = fixture();
    const before = await f.read();
    const response = await f.request("PUT", path, account, { ...before, clientPalette: palette });
    expect(response.statusCode, response.body).toBe(status);
    expect(await f.read()).toEqual(before);
  });

  it("consente il superadmin e non sovrascrive una revisione più recente", async () => {
    const f = fixture();
    const stale = await f.read();
    const saved = await f.save({ clientPalette: palette }, "owner");
    expect(saved.statusCode, saved.body).toBe(200);
    for (const configurationRevision of [stale.configurationRevision, undefined]) {
      const response = await f.request("PUT", path, "operator", { ...stale, configurationRevision, clientPalette: null });
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json()).toMatchObject({ code: "revision_conflict" });
      expect(await f.read()).toEqual(saved.json());
    }
  });

  it("proietta la palette solo nel catalogo e nell'identità della sede corretta", async () => {
    const f = fixture();
    expect((await f.save({ clientPalette: palette })).statusCode).toBe(200);
    expect((await f.request("GET", path)).json()).toMatchObject({ clientPalette: palette });
    const site = await f.app.inject({ url: "/v1/pilot/ordering-site", headers: { "x-pizzaos-origin": "https://roma.pizzaos.example" } });
    expect(site.statusCode, site.body).toBe(200);
    expect(site.json()).toMatchObject({ storeId: "roma", clientPalette: palette });
    expect((await f.request("GET", "/v1/pilot/stores/milano")).json().clientPalette == null).toBe(true);
  });

  it("invalida il catalogo realtime pubblico soltanto della sede modificata anche al reset", async () => {
    const f = fixture();
    const before = f.projection();
    expect((await f.save({ clientPalette: palette })).statusCode).toBe(200);
    const saved = f.projection();
    expect((await f.save({ clientPalette: null })).statusCode).toBe(200);
    const reset = f.projection();
    const catalog = (projection: ReturnType<typeof f.projection>) => projection.revisions.find(revision => revision.scopeKind === "public-store" && revision.scopeId === "roma" && revision.topic === "catalog");
    expect(catalog(before)).toBeDefined();
    expect(catalog(saved)?.value).not.toBe(catalog(before)?.value);
    expect(catalog(reset)?.value).not.toBe(catalog(saved)?.value);
    expect(saved.revisions.filter(revision => revision.scopeId === "milano")).toEqual(before.revisions.filter(revision => revision.scopeId === "milano"));
  });
});
