// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { GroupQuote, GroupSnapshot, IndividualCart, IndividualOrder, IndividualProduct, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { createGroupOrderingService } from "./group/group-service";
import { registerGroupOrderingRoutes } from "./group/group-http";

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const base = "/v1/pilot";
const menuPath = `${base}/stores/roma/menu-admin`;
function product(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", priceCents: 800, available: true, productType: "sandwich", ingredients: { ripieno: 2 }, allergens: [], options: [], ...changes };
}
function draft(price = 250): MenuDraft {
  const products = [product("panino"), product("menu", { productType: "meal", ingredients: {}, priceCents: 1000,
    meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: "panino", priceCents: 50 }] }] } })];
  return { id: "bozza", name: "Menu", products, sections: [{ id: "prodotti", name: "Prodotti", productIds: products.map(item => item.id) }],
    sandwichBreadCatalog: { mode: "dedicated", standardBreadId: "classico", breads: [
      { id: "classico", name: "Classico", description: "", priceCents: 100, available: true, inventoryIngredientId: "pane" },
      { id: "speciale", name: "Speciale", description: "", priceCents: price, available: true, inventoryIngredientId: "sesamo" }
    ] } };
}
function fixture(standardStock = 10, behavior: "disable" | "hide" = "disable") {
  let serial = 0;
  let state: OrderingState = { stores: { roma: { id: "roma", name: "Roma", acceptingOrders: true, latitude: 0, longitude: 0, deliveryBands: [], products: [], outOfStockBehavior: behavior,
    slots: [{ id: "pranzo", startsAt: "2030-01-01T13:00:00Z", capacity: 30 }], ingredients: [
      { id: "pane", name: "Pane", stock: standardStock, food: { contains: ["Glutine"], mayContain: [] } },
      { id: "sesamo", name: "Sesamo", stock: 10, food: { contains: ["Sesamo"], mayContain: [] } },
      { id: "ripieno", name: "Ripieno", stock: 10, food: { contains: [], mayContain: [] } }
    ] } }, memberships: [{ storeId: "roma", email: "operator@example.test" }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = { async transact(work) { const next = structuredClone(state); const result = await work(next); state = next; return structuredClone(result); } };
  const diagnostics = createDiagnostics({ level: "silent" });
  const service = createOrderingService({ repository, diagnostics, superadminEmails: [], now: () => new Date("2030-01-01T12:00:00Z"), id: () => `bread-${++serial}`,
    payments: { create: async () => ({ id: "intent", status: "paid" }), read: async id => ({ id, status: "paid" }), cancel: async id => ({ id, status: "cancelled" }), refund: async () => ({ id: "refund", status: "succeeded" }), readRefund: async id => ({ id, status: "succeeded" }) } });
  const app = buildOrderingApp({ service, diagnostics, authenticate: async request => request.headers["x-actor"] === "operator"
    ? { id: "operator", name: "Operatore", email: "operator@example.test" } : { id: "customer", name: "Cliente", email: "customer@example.test" } });
  registerGroupOrderingRoutes(app, { groups: createGroupOrderingService({ repository, ordering: service,
    now: () => new Date("2030-01-01T12:00:00Z"), id: () => `bread-group-${++serial}` }),
    authenticate: async () => ({ id: "customer", name: "Cliente", email: "customer@example.test" }) });
  apps.push(app);
  const request = (method: "GET" | "PUT" | "POST", url: string, payload?: object, operator = false) => app.inject({ method, url, payload,
    headers: { origin: "https://ordering.example.test", "x-pizzaos-origin": "https://ordering.example.test", "x-actor": operator ? "operator" : "customer" } });
  async function save(value = draft()) {
    const response = await request("PUT", `${menuPath}/drafts`, { revision: 0, draft: value }, true);
    expect(response.statusCode, response.body).toBe(200); return response.json<MenuWorkspace>();
  }
  async function deploy(value = draft()) {
    const saved = await save(value); const response = await request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: value.id }, true);
    expect(response.statusCode, response.body).toBe(200);
    const store = (await request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    const panino = store.products.find(item => item.id === "panino")!;
    const alternative = panino.options.find(item => item.sandwich?.sourceId === "speciale");
    expect(alternative).toBeDefined(); return { store, panino, alternative: alternative!.id };
  }
  return { request, save, deploy, state: () => structuredClone(state) };
}
function cart(id: string, meal = false): IndividualCart {
  return { storeId: "roma", mode: "pickup", slotId: "pranzo", notes: "", lines: [{ productId: meal ? "menu" : "panino", quantity: 1, notes: "", optionIds: meal ? [] : [id],
    ...(meal ? { mealSelections: [{ stepId: "portata", productId: "panino", removedIngredientIds: [], notes: "Ben caldo", doughOptionId: id }] } : {}) }] };
}

describe("pane panini: HTTP autorevole indipendente", () => {
  it.each([[250, 950, 1200], [0, 700, 1050]] as const)("persistenza e prezzi alternativo %s", async (price, single, meal) => {
    const f = fixture(); const value = draft(price); const { store, alternative } = await f.deploy(value);
    expect(store.menu?.sandwichBreadCatalog).toBeUndefined();
    expect(store.ingredients.every(item => !("stock" in item))).toBe(true);
    const operator = await f.request("GET", `${base}/stores/roma`, undefined, true);
    expect(operator.json<IndividualStore>().menu?.sandwichBreadCatalog).toEqual(value.sandwichBreadCatalog);
    for (const [bundle, total] of [[false, single], [true, meal]] as const) {
      const response = await f.request("POST", `${base}/quote`, { cart: cart(alternative, bundle) });
      expect(response.statusCode, response.body).toBe(200); expect(response.json<IndividualQuote>().totalCents).toBe(total);
      expect(response.json<IndividualQuote>().lines[0].composition?.contains).toContain("Sesamo");
    }
  });
  it("snapshot e scarico consumano solo il pane scelto una volta", async () => {
    const f = fixture(); const { alternative } = await f.deploy(); const value = cart(alternative);
    const quote = (await f.request("POST", `${base}/quote`, { cart: value })).json<IndividualQuote>();
    const response = await f.request("POST", `${base}/checkouts`, { cart: value, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "bread-checkout" });
    expect(response.statusCode, response.body).toBe(200); const order = response.json<{ order: IndividualOrder }>().order;
    expect(order.cart.lines[0].optionIds).toContain(alternative); expect(order.quote.totalCents).toBe(950);
    for (const action of ["accept", "prepare", "ready", "complete"]) expect((await f.request("POST", `${base}/orders/${order.id}/actions`, { action }, true)).statusCode).toBe(200);
    expect(f.state().stores.roma.ingredients.map(item => item.stock)).toEqual([10, 9, 8]);
    const reordered = await f.request("POST", `${base}/quote`, { cart: order.cart }); expect(reordered.statusCode, reordered.body).toBe(200);
  });
  it("hide conserva riferimento economico e Menu disponibile senza scegliere un fallback", async () => {
    const f = fixture(0, "hide"); const { store, panino, alternative } = await f.deploy();
    expect(panino.options.some(item => item.sandwich?.sourceId === "classico")).toBe(false);
    expect(panino.sandwich?.mealIncludedDough).toMatchObject({ priceCents: 0 });
    expect(store.products.find(item => item.id === "menu")?.available).toBe(true);
    const missing = cart(alternative, true); delete missing.lines[0].mealSelections![0].doughOptionId;
    expect((await f.request("POST", `${base}/quote`, { cart: missing })).statusCode).toBeGreaterThanOrEqual(400);
    const explicit = await f.request("POST", `${base}/quote`, { cart: cart(alternative, true) });
    expect(explicit.statusCode, explicit.body).toBe(200); expect(explicit.json<IndividualQuote>().totalCents).toBe(1200);
  });
  it("il gruppo conserva pane e supplemento nel contributo e nella conferma autorevole", async () => {
    const f = fixture(); const { alternative } = await f.deploy();
    let response = await f.request("POST", `${base}/groups`, { storeId: "roma", lines: [], idempotencyKey: "bread-group" });
    expect(response.statusCode, response.body).toBe(200); let group = response.json<GroupSnapshot>();
    response = await f.request("PUT", `${base}/groups/${group.id}/lines`, { participantId: group.participantId, revision: group.revision, lines: cart(alternative, true).lines });
    expect(response.statusCode, response.body).toBe(200); group = response.json<GroupSnapshot>();
    response = await f.request("POST", `${base}/groups/${group.id}/close`, { revision: group.revision });
    expect(response.statusCode, response.body).toBe(200); group = response.json<GroupSnapshot>();
    const fulfillment = { mode: "pickup", slotId: "pranzo", notes: "" };
    response = await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: group.revision, fulfillment });
    expect(response.statusCode, response.body).toBe(200); const quoted = response.json<GroupQuote>();
    expect(quoted.quote.totalCents).toBe(1200);
    response = await f.request("POST", `${base}/groups/${group.id}/checkout`, { revision: quoted.revision, fulfillment,
      fingerprint: quoted.quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "bread-group-checkout" });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<{ order: IndividualOrder }>().order.cart.lines[0].mealSelections?.[0].doughOptionId).toBe(alternative);
  });
  it("blocca duplicazione della ricetta senza cancellarla automaticamente", async () => {
    const f = fixture(); const value = draft(); value.products[0]!.ingredients.pane = 1;
    const response = await f.request("PUT", `${menuPath}/drafts`, { revision: 0, draft: value }, true);
    if (response.statusCode === 200) {
      const saved = response.json<MenuWorkspace>(); expect(saved.drafts[0].products[0].ingredients.pane).toBe(1);
      const publish = await f.request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: value.id }, true);
      expect(publish.statusCode, publish.body).toBe(400);
    } else { expect(response.statusCode).toBe(400); }
    expect(value.products[0]!.ingredients.pane).toBe(1);
  });
  it.each([
    { mode: "unknown", breads: [] }, { mode: "dedicated", breads: [], unknown: true },
    { mode: "dedicated", standardBreadId: "classico", breads: [{ id: "classico", name: "Pane", description: "", priceCents: -1, available: true, inventoryIngredientId: "pane" }] },
    { mode: "dedicated", standardBreadId: "classico", breads: [{ id: "classico", name: "Pane", description: "", priceCents: 100, available: true, inventoryIngredientId: "missing" }] }
  ])("rifiuta configurazione malformata %j", async config => {
    const f = fixture(); const response = await f.request("PUT", `${menuPath}/drafts`, { revision: 0, draft: { ...draft(), sandwichBreadCatalog: config } }, true);
    expect(response.statusCode, response.body).toBe(400);
  });
});
