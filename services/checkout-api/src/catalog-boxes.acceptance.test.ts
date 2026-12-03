// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { GroupQuote, GroupSnapshot, IndividualAdditionQuote, IndividualCart, IndividualOrder, IndividualProduct, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { planOrderingWrite } from "./entity-ordering-storage/write-plan";
import { createGroupOrderingService } from "./group/group-service";
import { registerGroupOrderingRoutes } from "./group/group-http";

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const actor = { id: "operator", email: "operator@example.test", name: "Operatore" };
const customer = { id: "customer", email: "customer@example.test", name: "Cliente" };
const origin = "https://ordering.example.test";
const base = "/v1/pilot";
const menuPath = `${base}/stores/roma/menu-admin`;
function product(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", available: true, ingredients: {}, allergens: [], options: [], priceCents: 500, productType: "product", ...changes };
}
function menuDraft(): MenuDraft {
  const products = [
    product("chiara", { priceCents: 9900, ingredients: { chiara: 1 } }),
    product("ambrata", { priceCents: 1, ingredients: { ambrata: 1 } }),
    product("apribottiglie", { ingredients: { apribottiglie: 1 } }),
    product("box", { productType: "box", priceCents: 1000, meal: { included: [{ productId: "apribottiglie" }], steps: [
      { id: "birre", name: "Birre", min: 3, max: 3, allowRepeat: true, alternatives: [{ productId: "chiara", priceCents: 50 }, { productId: "ambrata", priceCents: 0 }] }
    ] } })
  ];
  return { id: "bozza", name: "Menu", products, sections: [{ id: "prodotti", name: "Prodotti", productIds: products.map(item => item.id) }] };
}
function fixture() {
  let serial = 0;
  let state: OrderingState = { stores: { roma: {
    id: "roma", name: "Roma", acceptingOrders: true, latitude: 41.9, longitude: 12.5, deliveryBands: [], products: [],
    slots: [{ id: "pranzo", startsAt: "2030-01-01T13:00:00Z", capacity: 30 }],
    ingredients: ["chiara", "ambrata", "apribottiglie"].map(id => ({ id, name: id, stock: 10 }))
  } }, orders: {}, memberships: [{ storeId: "roma", email: actor.email }], idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = { async transact(work) {
    const next = structuredClone(state);
    const result = await work(next);
    planOrderingWrite(state, next);
    state = next;
    return structuredClone(result);
  } };
  const diagnostics = createDiagnostics({ level: "silent" });
  const service = createOrderingService({ repository, superadminEmails: [], diagnostics, now: () => new Date("2030-01-01T12:00:00Z"), id: () => `types-${++serial}`,
    payments: {
      async create() { return { id: "intent", status: "requires_action", clientSecret: "test" }; },
      async read() { return { id: "intent", status: "paid" }; },
      async cancel(id) { return { id, status: "cancelled" }; },
      async refund() { return { id: "refund", status: "succeeded" }; },
      async readRefund(id) { return { id, status: "succeeded" }; }
    }
  });
  const app = buildOrderingApp({ service, diagnostics, authenticate: async request => request.headers["x-actor"] === "operator" ? actor : customer });
  const groups = createGroupOrderingService({ repository, ordering: service, now: () => new Date("2030-01-01T12:00:00Z"), id: () => `group-${++serial}` });
  registerGroupOrderingRoutes(app, { groups, authenticate: async () => customer });
  apps.push(app);
  const request = (method: "GET" | "PUT" | "POST", url: string, payload?: object, operator = false) => app.inject({ method, url, payload,
    headers: { origin, "x-pizzaos-origin": origin, "x-actor": operator ? "operator" : "customer" } });
  async function save(draft: MenuDraft, revision = 0) {
    const response = await request("PUT", `${menuPath}/drafts`, { revision, draft }, true);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<MenuWorkspace>();
  }
  async function deploy(draft = menuDraft()) {
    const saved = await save(draft);
    const response = await request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: draft.id }, true);
    expect(response.statusCode, response.body).toBe(200);
  }
  return { request, save, deploy, state: () => structuredClone(state), service };
}
function cart(): IndividualCart {
  return { storeId: "roma", mode: "pickup", slotId: "pranzo", notes: "", lines: [{ productId: "box", quantity: 2, optionIds: [], notes: "Per cena", mealSelections: [
    { stepId: "birre", productId: "chiara", quantity: 2, removedIngredientIds: [], notes: "Fresca" },
    { stepId: "birre", productId: "ambrata", quantity: 1, removedIngredientIds: [], notes: "" }
  ] }] };
}

describe("Box da catalogo: confini HTTP", () => {
  it.each(["distinte", "ripetute", "gruppi", "inclusi"] as const)("non offre una Box impossibile per scorte condivise tra %s", async scenario => {
    const f = fixture(); const draft = menuDraft(); const parent = draft.products.find(item => item.id === "box")!;
    const a = draft.products.find(item => item.id === "chiara")!; const b = draft.products.find(item => item.id === "ambrata")!;
    a.ingredients = { chiara: 1 }; b.ingredients = { chiara: 1 };
    const alternatives = [{ productId: a.id, priceCents: 0 }, { productId: b.id, priceCents: 0 }];
    parent.meal = { steps: [{ id: "birre", name: "Birre", min: scenario === "ripetute" ? 3 : 2, max: scenario === "ripetute" ? 3 : 2,
      allowRepeat: scenario === "ripetute", alternatives }] };
    if (scenario === "gruppi") parent.meal.steps = ["primo", "secondo"].map(id => ({ id, name: id, alternatives: [{ productId: a.id, priceCents: 0 }] }));
    if (scenario === "inclusi") {
      draft.products.find(item => item.id === "apribottiglie")!.ingredients = { chiara: 1 };
      parent.meal.included = [{ productId: "apribottiglie" }];
    }
    await f.deploy(draft);
    const operatorStore = (await f.request("GET", `${base}/stores/roma`, undefined, true)).json<IndividualStore>();
    operatorStore.ingredients.find(item => item.id === "chiara")!.stock = ["ripetute", "inclusi"].includes(scenario) ? 2 : 1;
    const changed = await f.request("PUT", `${base}/stores/roma`, operatorStore, true); expect(changed.statusCode, changed.body).toBe(200);
    const catalog = (await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    expect(catalog.products.find(item => item.id === parent.id)).toMatchObject({ available: false, soldOut: true });
  });
  it("cerca una composizione fattibile anziché consumare la sola risorsa necessaria al gruppo successivo", async () => {
    const f = fixture(); const draft = menuDraft(); const parent = draft.products.find(item => item.id === "box")!;
    parent.meal = { steps: [
      { id: "primo", name: "Primo", alternatives: [{ productId: "chiara", priceCents: 0 }, { productId: "ambrata", priceCents: 0 }] },
      { id: "secondo", name: "Secondo", alternatives: [{ productId: "chiara", priceCents: 0 }] }
    ] };
    await f.deploy(draft);
    const operatorStore = (await f.request("GET", `${base}/stores/roma`, undefined, true)).json<IndividualStore>();
    operatorStore.ingredients.find(item => item.id === "chiara")!.stock = 1;
    operatorStore.ingredients.find(item => item.id === "ambrata")!.stock = 1;
    const changed = await f.request("PUT", `${base}/stores/roma`, operatorStore, true); expect(changed.statusCode, changed.body).toBe(200);
    expect((await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>().products.find(item => item.id === parent.id)?.available).toBe(true);
    const value = cart(); value.lines[0].quantity = 1; value.lines[0].mealSelections = [
      { stepId: "primo", productId: "ambrata", quantity: 1, removedIngredientIds: [], notes: "" },
      { stepId: "secondo", productId: "chiara", quantity: 1, removedIngredientIds: [], notes: "" }
    ];
    const quoted = await f.request("POST", `${base}/quote`, { cart: value }); expect(quoted.statusCode, quoted.body).toBe(200);
  });
  it("trova due alternative compatibili nello stesso gruppo anche se la prima consuma entrambe le scorte", async () => {
    const f = fixture(); const draft = menuDraft(); const parent = draft.products.find(item => item.id === "box")!;
    draft.products.find(item => item.id === "chiara")!.ingredients = { chiara: 1, ambrata: 1 };
    draft.products.find(item => item.id === "ambrata")!.ingredients = { chiara: 1 };
    draft.products.find(item => item.id === "apribottiglie")!.ingredients = { ambrata: 1 };
    parent.meal = { steps: [{ id: "birre", name: "Birre", min: 2, max: 2, allowRepeat: false,
      alternatives: ["chiara", "ambrata", "apribottiglie"].map(productId => ({ productId, priceCents: 0 })) }] };
    await f.deploy(draft);
    const operatorStore = (await f.request("GET", `${base}/stores/roma`, undefined, true)).json<IndividualStore>();
    operatorStore.ingredients.find(item => item.id === "chiara")!.stock = 1;
    operatorStore.ingredients.find(item => item.id === "ambrata")!.stock = 1;
    const changed = await f.request("PUT", `${base}/stores/roma`, operatorStore, true); expect(changed.statusCode, changed.body).toBe(200);
    expect((await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>().products.find(item => item.id === parent.id)?.available).toBe(true);
    const value = cart(); value.lines[0].quantity = 1; value.lines[0].mealSelections = ["ambrata", "apribottiglie"].map(productId => ({ stepId: "birre", productId, quantity: 1, removedIngredientIds: [], notes: "" }));
    const quoted = await f.request("POST", `${base}/quote`, { cart: value }); expect(quoted.statusCode, quoted.body).toBe(200);
  });
  it("pubblica e quota esattamente grandi variazioni che si compensano", async () => {
    const f = fixture(); const draft = menuDraft(); const parent = draft.products.find(item => item.id === "box")!;
    parent.priceCents = 9007199254740990; parent.meal = { steps: [
      { id: "plus", name: "Plus", alternatives: [{ productId: "chiara", priceCents: 3 }] },
      { id: "minus", name: "Minus", alternatives: [{ productId: "chiara", priceCents: -3 }] }
    ] };
    await f.deploy(draft); const value = cart(); value.lines[0].quantity = 1;
    value.lines[0].mealSelections = ["plus", "minus"].map(stepId => ({ stepId, productId: "chiara", quantity: 1, removedIngredientIds: [], notes: "" }));
    const response = await f.request("POST", `${base}/quote`, { cart: value }); expect(response.statusCode, response.body).toBe(200);
    expect(response.json<IndividualQuote>().lines[0].unitCents).toBe(9007199254740990);
    expect(response.json<IndividualQuote>().totalCents).toBe(9007199254740990);
  });
  it("pubblica, quota e prenota le quantità dei prodotti figli per ogni Box", async () => {
    const f = fixture(); await f.deploy(); const value = cart();
    const response = await f.request("POST", `${base}/quote`, { cart: value });
    expect(response.statusCode, response.body).toBe(200); const quote = response.json<IndividualQuote>();
    expect(quote.totalCents).toBe(2200);
    expect(quote.lines[0].composition?.mealSteps).toEqual(expect.arrayContaining([expect.objectContaining({ productId: "chiara", quantity: 2, priceCents: 50 })]));
    const checkout = await f.request("POST", `${base}/checkouts`, { cart: value, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "box-order" });
    expect(checkout.statusCode, checkout.body).toBe(200);
    expect(checkout.json<{ order: IndividualOrder }>().order.cart.lines[0].mealSelections).toEqual(expect.arrayContaining(value.lines[0].mealSelections!));
    const orderId = checkout.json<{ order: IndividualOrder }>().order.id;
    for (const action of ["accept", "prepare", "ready", "complete"]) {
      const result = await f.request("POST", `${base}/orders/${orderId}/actions`, { action }, true);
      expect(result.statusCode, result.body).toBe(200);
    }
    const stock = f.state().stores.roma.ingredients;
    expect(stock.find(item => item.id === "chiara")!.stock).toBe(6);
    expect(stock.find(item => item.id === "ambrata")!.stock).toBe(8);
    expect(stock.find(item => item.id === "apribottiglie")!.stock).toBe(8);
  });
  it.each([0, -1, 1.5, 101])("rifiuta quantità %s nei tre ingressi individuale, gruppo, aggiunte", async quantity => {
    const f = fixture(); await f.deploy(); const invalid = cart(); invalid.lines[0].mealSelections![0].quantity = quantity;
    expect((await f.request("POST", `${base}/quote`, { cart: invalid })).statusCode).toBe(400);
    const created = await f.request("POST", `${base}/groups`, { storeId: "roma", lines: [], idempotencyKey: "invalid-box-group" });
    expect(created.statusCode, created.body).toBe(200); const group = created.json<GroupSnapshot>();
    expect((await f.request("PUT", `${base}/groups/${group.id}/lines`, { participantId: group.participantId, revision: group.revision, lines: invalid.lines })).statusCode).toBe(400);
    const initial = cart(); initial.lines = [{ productId: "ambrata", quantity: 1, optionIds: [], notes: "" }];
    const staleIndividual = await f.request("POST", `${base}/quote`, { cart: initial });
    expect(staleIndividual.statusCode).toBe(409);
    expect(staleIndividual.json()).toMatchObject({ code: "group_conflict" });
    const cancelled = await f.request("POST", `${base}/groups/${group.id}/cancel`, { revision: group.revision, idempotencyKey: "cancel-invalid-box-group" });
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    const quote = (await f.request("POST", `${base}/quote`, { cart: initial })).json<IndividualQuote>();
    const checkout = await f.request("POST", `${base}/checkouts`, { cart: initial, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "before-addition" });
    expect(checkout.statusCode, checkout.body).toBe(200); const order = checkout.json<{ order: IndividualOrder }>().order;
    expect((await f.request("POST", `${base}/orders/${order.id}/additions/quote`, { lines: invalid.lines })).statusCode).toBe(400);
  });
  it.each(["empty", "legacy", "nested", "missing-included", "optional-negative", "repeat-negative", "overflow"] as const)("conserva bozze incomplete ma blocca pubblicazione: %s", async scenario => {
    const f = fixture(); const draft = menuDraft(); const box = draft.products.find(item => item.id === "box")!;
    if (scenario === "empty") box.meal = { steps: [], included: [] };
    if (scenario === "legacy") { delete box.meal; box.options = [{ id: "chiara", name: "Chiara", priceCents: 0, ingredients: { chiara: 1 } }]; box.groups = [{ id: "vecchio", name: "Birre", kind: "selection", min: 1, max: 1, optionIds: ["chiara"] }]; }
    if (scenario === "nested") box.meal!.steps[0].alternatives[0].productId = "box";
    if (scenario === "missing-included") box.meal!.included = [{ productId: "assente" }];
    if (scenario === "optional-negative") { box.priceCents = 100; box.meal!.steps[0] = { ...box.meal!.steps[0], min: 0, max: 3, alternatives: [{ productId: "chiara", priceCents: -50 }] }; }
    if (scenario === "repeat-negative") { box.priceCents = 100; box.meal!.steps[0].alternatives = [{ productId: "chiara", priceCents: -50 }]; }
    if (scenario === "overflow") box.meal!.steps[0].alternatives[0].priceCents = Number.MAX_SAFE_INTEGER;
    const saved = await f.save(draft);
    expect((await f.request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: draft.id }, true)).statusCode).toBe(400);
  });
  it("impedisce di cancellare un prodotto incluso finché il riferimento resta nella Box", async () => {
    const f = fixture(); const saved = await f.save(menuDraft()); const draft = structuredClone(saved.drafts[0]);
    draft.products = draft.products.filter(item => item.id !== "apribottiglie");
    draft.sections[0].productIds = draft.sections[0].productIds.filter(id => id !== "apribottiglie");
    expect((await f.request("PUT", `${menuPath}/drafts`, { revision: saved.revision, draft }, true)).statusCode).toBe(400);
  });
  it("mantiene le quantità in preventivo e checkout di gruppo", async () => {
    const f = fixture(); await f.deploy();
    let response = await f.request("POST", `${base}/groups`, { storeId: "roma", lines: [], idempotencyKey: "catalog-box-group" });
    expect(response.statusCode, response.body).toBe(200); let group = response.json<GroupSnapshot>();
    response = await f.request("PUT", `${base}/groups/${group.id}/lines`, { participantId: group.participantId, revision: group.revision, lines: cart().lines });
    expect(response.statusCode, response.body).toBe(200); group = response.json<GroupSnapshot>();
    response = await f.request("POST", `${base}/groups/${group.id}/close`, { revision: group.revision });
    expect(response.statusCode, response.body).toBe(200); group = response.json<GroupSnapshot>();
    const fulfillment = { mode: "pickup", slotId: "pranzo", notes: "" };
    response = await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: group.revision, fulfillment });
    expect(response.statusCode, response.body).toBe(200); const quoted = response.json<GroupQuote>(); expect(quoted.quote.totalCents).toBe(2200);
    response = await f.request("POST", `${base}/groups/${group.id}/checkout`, { revision: quoted.revision, fingerprint: quoted.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: "group-box-checkout" });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<{ order: IndividualOrder }>().order.cart.lines[0].mealSelections).toEqual(expect.arrayContaining(cart().lines[0].mealSelections!));
  });
  it("conferma aggiunte con delta prezzo e quantità intatte", async () => {
    const f = fixture(); await f.deploy(); const initial = cart(); initial.lines = [{ productId: "ambrata", quantity: 1, optionIds: [], notes: "" }];
    const quote = (await f.request("POST", `${base}/quote`, { cart: initial })).json<IndividualQuote>();
    const checkout = await f.request("POST", `${base}/checkouts`, { cart: initial, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "before-box" });
    expect(checkout.statusCode, checkout.body).toBe(200); const order = checkout.json<{ order: IndividualOrder }>().order;
    const response = await f.request("POST", `${base}/orders/${order.id}/additions/quote`, { lines: cart().lines });
    expect(response.statusCode, response.body).toBe(200); const addition = response.json<IndividualAdditionQuote>(); expect(addition.deltaCents).toBe(2200);
    const added = await f.request("POST", `${base}/orders/${order.id}/additions`, { lines: cart().lines, fingerprint: addition.fingerprint, idempotencyKey: "box-addition" });
    expect(added.statusCode, added.body).toBe(200);
    expect(added.json<{ order: IndividualOrder }>().order.cart.lines[1].mealSelections).toEqual(expect.arrayContaining(cart().lines[0].mealSelections!));
  });
});
