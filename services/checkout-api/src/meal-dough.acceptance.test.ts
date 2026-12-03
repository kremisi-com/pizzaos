// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { materializePizzaMenu, type GroupQuote, type GroupSnapshot, type IndividualCart, type IndividualOrder, type IndividualProduct, type IndividualQuote, type IndividualStore, type MenuDraft } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { registerGroupOrderingRoutes } from "./group/group-http";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { planOrderingWrite } from "./entity-ordering-storage/write-plan";

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const actor = { id: "customer", email: "customer@example.test", name: "Cliente" };
const operator = { id: "operator", email: "operator@example.test", name: "Operatore" };
const base = "/v1/pilot";
function bundle(id: string, type: "box" | "meal", min = 1, repeat = false): IndividualProduct {
  return { id, productType: type, name: id, description: "", priceCents: 1000, available: true, ingredients: {}, allergens: [], options: [],
    meal: { steps: [{ id: "pizza", name: "Pizza", ...(type === "box" ? { min, max: min, allowRepeat: repeat } : {}),
      alternatives: [{ productId: "margherita", priceCents: 50 }] }] } };
}
function setup(stock: Partial<Record<string, number>> = {}, changes?: (products: IndividualProduct[]) => void, behavior: "disable" | "hide" = "disable", published = false) {
  const draft: MenuDraft = { id: "pubblicato", name: "Catalogo", products: [bundle("menu", "meal"), bundle("box", "box", 2, true)], sections: [],
    pizzaCatalog: { inventoryMode: "dough-format", bases: [], toppings: [], formulas: [],
      defaults: { doughId: "classico", baseId: "", formatId: "tonda" },
      doughs: ["classico", "integrale", "speciale"].map((id, index) => ({ id, name: id, description: "", priceCents: [0, 100, 250][index]!,
        available: true, ingredients: {}, inventoryIngredientId: id })),
      formats: [{ id: "tonda", name: "Tonda", description: "", priceCents: 0, available: true, ingredients: {}, doughQuantity: 1 }],
      tastes: [{ id: "margherita", name: "Margherita", description: "", available: true, priceCents: 900,
        standardDoughId: "classico", recommendedDoughId: "integrale", standardBaseId: "", standardFormatId: "tonda",
        doughIds: ["classico", "integrale", "speciale"], baseIds: [], formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] }] } };
  const products = materializePizzaMenu(draft).products;
  changes?.(products);
  let state: OrderingState = { stores: { roma: { id: "roma", name: "Roma", acceptingOrders: true, latitude: 41.9, longitude: 12.5,
    deliveryBands: [], outOfStockBehavior: behavior, products,
    ...(published ? { menu: { id: draft.id, name: draft.name, pizzaCatalog: draft.pizzaCatalog,
      sections: [{ id: "prodotti", name: "Prodotti", productIds: products.map(item => item.id) }] } } : {}),
    slots: [{ id: "pranzo", startsAt: "2030-01-01T13:00:00Z", capacity: 30 }],
    ingredients: ["classico", "integrale", "speciale"].map(id => ({ id, name: id, stock: stock[id] ?? 10,
      food: { contains: id === "speciale" ? ["Sesamo"] : ["Glutine"], mayContain: [] } })) } },
    memberships: [{ storeId: "roma", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = { async transact(work) {
    const next = structuredClone(state); const result = await work(next); planOrderingWrite(state, next); state = next; return structuredClone(result);
  } };
  let serial = 0;
  const diagnostics = createDiagnostics({ level: "silent" });
  const service = createOrderingService({ repository, diagnostics, superadminEmails: [], now: () => new Date("2030-01-01T12:00:00Z"), id: () => `meal-dough-${++serial}`,
    payments: { create: async () => ({ id: "intent", status: "paid" }), read: async id => ({ id, status: "paid" }),
      cancel: async id => ({ id, status: "cancelled" }), refund: async () => ({ id: "refund", status: "succeeded" }), readRefund: async id => ({ id, status: "succeeded" }) } });
  const authenticate = async (request: { headers: Record<string, unknown> }) => request.headers["x-actor"] === "operator" ? operator : actor;
  const app = buildOrderingApp({ service, diagnostics, authenticate });
  registerGroupOrderingRoutes(app, { authenticate, groups: createGroupOrderingService({ repository, ordering: service,
    now: () => new Date("2030-01-01T12:00:00Z"), id: () => `meal-dough-group-${++serial}` }) });
  apps.push(app);
  const request = (method: "GET" | "PUT" | "POST", url: string, payload?: object, operatorView = false) => app.inject({ method, url, payload,
    headers: { origin: "https://ordering.example.test", "x-pizzaos-origin": "https://ordering.example.test", "x-actor": operatorView ? "operator" : "customer" } });
  return { request, state: () => structuredClone(state) };
}
function cart(doughOptionId: string | undefined = "dough:speciale", box = false): IndividualCart {
  return { storeId: "roma", mode: "pickup", slotId: "pranzo", notes: "", lines: [{ productId: box ? "box" : "menu", quantity: 1,
    optionIds: [], notes: "", mealSelections: [{ stepId: "pizza", productId: "margherita", removedIngredientIds: [], notes: "Ben cotta",
      ...(box ? { quantity: 2 } : {}), ...(doughOptionId === undefined ? {} : { doughOptionId }) }] }] };
}

describe("impasti nei Menu/Box: contratto HTTP e scorte autorevoli", () => {
  it("calcola il supplemento e conserva impasto, prezzo e allergeni nello snapshot, riservando e scaricando la ricetta scelta", async () => {
    const f = setup(); const value = cart();
    const response = await f.request("POST", `${base}/quote`, { cart: value });
    expect(response.statusCode, response.body).toBe(200); const quote = response.json<IndividualQuote>();
    expect(quote.totalCents).toBe(1200);
    expect(quote.lines[0].composition?.contains).toEqual(["Sesamo"]);
    expect(quote.lines[0].composition?.mealSteps?.[0]).toMatchObject({ priceCents: 200, composition: { choices: expect.arrayContaining([
      expect.objectContaining({ optionId: "dough:speciale", subtotalCents: 150 }) ]) } });
    const placed = await f.request("POST", `${base}/checkouts`, { cart: value, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "dough-checkout" });
    expect(placed.statusCode, placed.body).toBe(200); const order = placed.json<{ order: IndividualOrder }>().order;
    expect(order.cart.lines[0].mealSelections?.[0].doughOptionId).toBe("dough:speciale");
    expect(order.quote.totalCents).toBe(1200);
    for (const action of ["accept", "prepare", "ready", "complete"]) expect((await f.request("POST", `${base}/orders/${order.id}/actions`, { action }, true)).statusCode).toBe(200);
    expect(f.state().stores.roma.ingredients.map(item => item.stock)).toEqual([10, 10, 9]);
  });
  it("non sconta gli impasti più economici e moltiplica il supplemento per le unità ripetute Box", async () => {
    const f = setup();
    const cheaper = await f.request("POST", `${base}/quote`, { cart: cart("dough:classico") });
    expect(cheaper.statusCode, cheaper.body).toBe(200); expect(cheaper.json<IndividualQuote>().totalCents).toBe(1050);
    const repeated = await f.request("POST", `${base}/quote`, { cart: cart("dough:speciale", true) });
    expect(repeated.statusCode, repeated.body).toBe(200); expect(repeated.json<IndividualQuote>().totalCents).toBe(1400);
  });
  it.each([null, "", 42, "dough:estraneo"])("respinge impasto non valido %s", async doughOptionId => {
    const f = setup(); const value = cart();
    const response = await f.request("POST", `${base}/quote`, { cart: { ...value, lines: [{ ...value.lines[0], mealSelections: [{ ...value.lines[0].mealSelections![0], doughOptionId }] }] } });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
  });
  it("richiede scelta esplicita con incluso esaurito, conserva la disponibilità Menu e il riferimento prezzo quando hide nasconde l'opzione", async () => {
    const f = setup({ integrale: 0 }, undefined, "hide");
    const response = await f.request("GET", `${base}/stores/roma`); expect(response.statusCode).toBe(200);
    const store = response.json<IndividualStore>();
    expect(store.products.find(item => item.id === "menu")?.available).toBe(true);
    const pizza = store.products.find(item => item.id === "margherita")!;
    expect(pizza.options.some(item => item.id === "dough:integrale")).toBe(false);
    expect(pizza.pizza?.mealIncludedDough).toEqual({ optionId: "dough:integrale", priceCents: 100 });
    const missing = cart(); delete missing.lines[0].mealSelections![0].doughOptionId;
    expect((await f.request("POST", `${base}/quote`, { cart: missing })).statusCode).toBeGreaterThanOrEqual(400);
    const chosen = await f.request("POST", `${base}/quote`, { cart: cart() });
    expect(chosen.statusCode, chosen.body).toBe(200); expect(chosen.json<IndividualQuote>().totalCents).toBe(1200);
  });
  it("non conta più impasti come prodotti distinti né miscela impasti fra ripetizioni della stessa pizza", async () => {
    const f = setup({ classico: 1, integrale: 1, speciale: 0 }, products => {
      products.find(item => item.id === "box")!.meal!.steps[0].allowRepeat = false;
    });
    const store = (await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    expect(store.products.find(item => item.id === "box")?.available).toBe(false);
    const repeat = setup({ classico: 1, integrale: 1, speciale: 0 });
    const repeated = (await repeat.request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    expect(repeated.products.find(item => item.id === "box")?.available).toBe(false);
  });
  it("mantiene modificabile la configurazione operatore quando hide nasconde l'impasto incluso al cliente", async () => {
    const f = setup({ integrale: 0 }, undefined, "hide", true);
    const response = await f.request("GET", `${base}/stores/roma`, undefined, true);
    expect(response.statusCode).toBe(200); const store = response.json<IndividualStore>();
    const pizza = store.products.find(item => item.id === "margherita")!;
    expect(pizza.pizza?.mealIncludedDough).toBeUndefined();
    const saved = await f.request("PUT", `${base}/stores/roma`, store, true);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<IndividualStore>().products.find(item => item.id === "margherita")!.pizza?.mealIncludedDough).toBeUndefined();
  });
  it("esplora impasti diversi fra fasi che competono per le scorte", async () => {
    const f = setup({ classico: 1, integrale: 1, speciale: 0 }, products => {
      const menu = products.find(item => item.id === "menu")!;
      menu.meal!.steps.push({ ...structuredClone(menu.meal!.steps[0]), id: "seconda" });
    });
    const store = (await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    expect(store.products.find(item => item.id === "menu")?.available).toBe(true);
  });
  it("mantiene scelta e supplemento nel contributo e nel checkout di gruppo", async () => {
    const f = setup();
    let response = await f.request("POST", `${base}/groups`, { storeId: "roma", lines: [], idempotencyKey: "meal-dough-group" });
    expect(response.statusCode, response.body).toBe(200); let group = response.json<GroupSnapshot>();
    response = await f.request("PUT", `${base}/groups/${group.id}/lines`, { participantId: group.participantId, revision: group.revision, lines: cart().lines });
    expect(response.statusCode, response.body).toBe(200); group = response.json<GroupSnapshot>();
    response = await f.request("POST", `${base}/groups/${group.id}/close`, { revision: group.revision });
    expect(response.statusCode, response.body).toBe(200); group = response.json<GroupSnapshot>();
    const fulfillment = { mode: "pickup", slotId: "pranzo", notes: "" };
    response = await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: group.revision, fulfillment });
    expect(response.statusCode, response.body).toBe(200); const quoted = response.json<GroupQuote>(); expect(quoted.quote.totalCents).toBe(1200);
    response = await f.request("POST", `${base}/groups/${group.id}/checkout`, { revision: quoted.revision, fingerprint: quoted.quote.fingerprint,
      fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: "meal-dough-group-checkout" });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<{ order: IndividualOrder }>().order.cart.lines[0].mealSelections?.[0].doughOptionId).toBe("dough:speciale");
  });
  it("lega fingerprint e idempotenza all'impasto esplicito e conserva la scelta nello storico riutilizzabile", async () => {
    const f = setup(); const value = cart();
    const quoted = await f.request("POST", `${base}/quote`, { cart: value });
    expect(quoted.statusCode, quoted.body).toBe(200); const quote = quoted.json<IndividualQuote>();
    const changed = cart("dough:classico");
    const different = await f.request("POST", `${base}/quote`, { cart: changed });
    expect(different.statusCode, different.body).toBe(200);
    expect(different.json<IndividualQuote>().fingerprint).not.toBe(quote.fingerprint);
    const input = { cart: value, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "explicit-dough" };
    const checkout = await f.request("POST", `${base}/checkouts`, input);
    expect(checkout.statusCode, checkout.body).toBe(200); const order = checkout.json<{ order: IndividualOrder }>().order;
    const replay = await f.request("POST", `${base}/checkouts`, input);
    expect(replay.statusCode, replay.body).toBe(200); expect(replay.json<{ order: IndividualOrder }>().order.id).toBe(order.id);
    const mismatched = await f.request("POST", `${base}/checkouts`, { ...input, cart: changed, fingerprint: different.json<IndividualQuote>().fingerprint });
    expect(mismatched.statusCode).toBe(409);
    const history = await f.request("GET", `${base}/orders`);
    expect(history.statusCode, history.body).toBe(200);
    const saved = history.json<IndividualOrder[]>()[0];
    expect(saved.cart.lines[0].mealSelections?.[0].doughOptionId).toBe("dough:speciale");
    const reordered = await f.request("POST", `${base}/quote`, { cart: saved.cart });
    expect(reordered.statusCode, reordered.body).toBe(200); expect(reordered.json<IndividualQuote>().totalCents).toBe(1200);
  });
});
