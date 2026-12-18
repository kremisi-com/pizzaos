// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { IngredientRemovalPlan, IndividualCart, IndividualOrder, IndividualProduct, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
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
      { id: "pane", name: "Pane", productDose: 1, stock: standardStock, food: { contains: ["Glutine"], mayContain: [] } },
      { id: "sesamo", name: "Sesamo", productDose: 1, stock: 10, food: { contains: ["Sesamo"], mayContain: [] } },
      { id: "ripieno", name: "Ripieno", productDose: 2, stock: 10, food: { contains: [], mayContain: [] } }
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

describe("pane panini: scorte, sorgenti e riferimenti", () => {
  it.each([1000, 1001])("descrizione pane dedicato lunga %s rispetta contratto opzioni", async length => {
    const f = fixture(); const value = draft(); value.sandwichBreadCatalog!.breads[0].description = "a".repeat(length);
    const response = await f.request("PUT", `${menuPath}/drafts`, { revision: 0, draft: value }, true);
    expect(response.statusCode, response.body).toBe(length === 1000 ? 200 : 400);
  });

  it.each([{ ingredients: null }, { options: null }])("rifiuta prodotto panino malformato senza errore interno: %j", async fields => {
    const f = fixture(); const value = draft();
    const response = await f.request("PUT", `${menuPath}/drafts`, { revision: 0, draft: { ...value,
      products: value.products.map(item => item.id === "panino" ? { ...item, ...fields } : item) } }, true);
    expect(response.statusCode, response.body).toBe(400);
  });

  it("conserva pani inattivi e impedisce di cancellarne i riferimenti tramite configurazione sede", async () => {
    const f = fixture(); const value = draft(); value.sandwichBreadCatalog!.mode = "none";
    const saved = await f.save(value);
    expect((await f.request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: value.id }, true)).statusCode).toBe(200);
    const store = (await f.request("GET", `${base}/stores/roma`, undefined, true)).json<IndividualStore>();
    expect(store.products.find(item => item.id === "panino")?.sandwich).toBeUndefined();
    expect(store.menu?.sandwichBreadCatalog).toEqual(value.sandwichBreadCatalog);
    store.ingredients = store.ingredients.filter(item => item.id !== "pane");
    const removed = await f.request("PUT", `${base}/stores/roma`, store, true);
    expect(removed.statusCode, removed.body).toBe(400);
    expect(f.state().stores.roma.ingredients.some(item => item.id === "pane")).toBe(true);
  });

  it("nasconde panino e Menu se tutti i pani sono indisponibili", async () => {
    const f = fixture(10, "hide"); const value = draft();
    for (const bread of value.sandwichBreadCatalog!.breads) bread.available = false;
    const saved = await f.save(value);
    const published = await f.request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: value.id }, true);
    expect(published.statusCode, published.body).toBe(200);
    const store = (await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    expect(store.products).toEqual([]);
    expect(store.menu?.sections).toEqual([]);
  });

  it.each(["product", "box"] as const)("rifiuta metadati pane su tipo %s", async productType => {
    const f = fixture(); const value = draft();
    value.products[0] = product("panino", { productType, ingredients: {},
      sandwich: { defaultSelections: [{ optionId: "falso", quantity: 1 }] },
      options: [{ id: "falso", name: "Pane falso", ingredients: {}, priceCents: -700, sandwich: { sourceId: "speciale" } }] });
    const response = await f.request("PUT", `${menuPath}/drafts`, { revision: 0, draft: value }, true);
    expect(response.statusCode, response.body).toBe(400);
  });

  it("riserva il pane selezionato al checkout e impedisce il secondo consumo concorrente", async () => {
    const f = fixture(); const { alternative } = await f.deploy(); const value = cart(alternative);
    value.lines[0]!.quantity = 5;
    const quoteResponse = await f.request("POST", `${base}/quote`, { cart: value });
    expect(quoteResponse.statusCode, quoteResponse.body).toBe(200);
    const quote = quoteResponse.json<IndividualQuote>();
    const payload = { cart: value, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "bread-reservation" };
    const checkout = await f.request("POST", `${base}/checkouts`, payload);
    expect(checkout.statusCode, checkout.body).toBe(200);
    const order = checkout.json<{ order: IndividualOrder }>().order;
    expect(f.state()).toMatchObject({ reservations: { [order.id]: { ingredients: { sesamo: 5, ripieno: 10 } } } });
    expect((await f.request("POST", `${base}/checkouts`, payload)).statusCode).toBe(200);
    const concurrent = await f.request("POST", `${base}/quote`, { cart: cart(alternative) });
    expect(concurrent.statusCode, concurrent.body).toBe(409);
    expect(f.state().stores.roma.ingredients.map(item => item.stock)).toEqual([10, 10, 10]);
  });

  it("eliminazione guidata include i pani dedicati pubblicati e impone sostituzione", async () => {
    const f = fixture(); await f.deploy();
    const path = `${base}/stores/roma/ingredients/pane/removal`;
    const response = await f.request("GET", path, undefined, true);
    expect(response.statusCode, response.body).toBe(200);
    const plan = response.json<IngredientRemovalPlan>();
    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0]).toMatchObject({ name: "Classico", replacementOnly: true, published: true, productNames: ["panino"] });
    const refused = await f.request("POST", path, { revision: plan.revision, choices: [{ targetId: plan.targets[0].id, replacementId: null }] }, true);
    expect(refused.statusCode, refused.body).toBe(400);
    const removed = await f.request("POST", path, { revision: plan.revision, choices: [{ targetId: plan.targets[0].id, replacementId: "sesamo" }] }, true);
    expect(removed.statusCode, removed.body).toBe(200);
    const store = removed.json<IndividualStore>();
    expect(store.ingredients.some(item => item.id === "pane")).toBe(false);
    expect(store.menu?.sandwichBreadCatalog?.breads[0].inventoryIngredientId).toBe("sesamo");
    expect(JSON.stringify(store.products.map(item => item.options))).not.toContain('"pane":');
  });

  it.each([null, [], { mode: [], breads: [] }, { mode: "dedicated", breads: [null] },
    { mode: "dedicated", breads: [], standardBreadId: "__proto__" }])("configurazione malformata restituisce 400: %j", async config => {
    const f = fixture(); const response = await f.request("PUT", `${menuPath}/drafts`, { revision: 0, draft: { ...draft(), sandwichBreadCatalog: config } }, true);
    expect(response.statusCode, response.body).toBe(400);
  });

  it("non si fida di prezzo, dose o default delle proiezioni ricevute", async () => {
    const f = fixture(); const value = draft();
    value.products[0]!.sandwich = { defaultSelections: [{ optionId: "falso", quantity: 1 }] };
    value.products[0]!.options = [{ id: "falso", name: "Speciale", priceCents: -700, ingredients: {}, sandwich: { sourceId: "speciale" } }];
    const { alternative } = await f.deploy(value);
    expect(alternative).not.toBe("falso");
    const quote = await f.request("POST", `${base}/quote`, { cart: cart(alternative) });
    expect(quote.statusCode, quote.body).toBe(200); expect(quote.json<IndividualQuote>().totalCents).toBe(950);
  });

  it("pubblica soli panini con impasti pizza e segue la quantità del formato standard", async () => {
    const f = fixture(); const value = draft(); value.sandwichBreadCatalog = { mode: "pizza", breads: [] };
    value.pizzaCatalog = { inventoryMode: "dough-format", defaults: { doughId: "classico", baseId: "", formatId: "tonda" },
      doughs: [{ id: "classico", name: "Classico", description: "", priceCents: 100, available: true, ingredients: {}, inventoryIngredientId: "pane" },
        { id: "speciale", name: "Speciale", description: "", priceCents: 250, available: true, ingredients: {}, inventoryIngredientId: "sesamo" }],
      formats: [{ id: "tonda", name: "Tonda", description: "", priceCents: 0, available: true, ingredients: {}, doughQuantity: 3 }], bases: [], toppings: [], tastes: [], formulas: [] };
    const { alternative, panino } = await f.deploy(value);
    expect(panino.pizza).toBeUndefined(); expect(panino.groups?.some(group => group.kind === "format")).toBe(false);
    expect(panino.options.every(option => Object.keys(option.ingredients).length === 0)).toBe(true);
    const quote = (await f.request("POST", `${base}/quote`, { cart: cart(alternative) })).json<IndividualQuote>();
    const checkout = await f.request("POST", `${base}/checkouts`, { cart: cart(alternative), fingerprint: quote.fingerprint,
      phone: "+393331234567", method: "cash", idempotencyKey: "bread-pizza-dose" });
    expect(checkout.statusCode, checkout.body).toBe(200);
    const order = checkout.json<{ order: IndividualOrder }>().order;
    expect(f.state()).toMatchObject({ reservations: { [order.id]: { ingredients: { sesamo: 3, ripieno: 2 } } } });
  });
});
