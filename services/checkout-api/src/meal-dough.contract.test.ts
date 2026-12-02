// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { IndividualCart, IndividualCheckoutResult, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace, PizzaCatalog, PizzaComponent } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
const component = (id: string, priceCents = 0): PizzaComponent => ({ id, name: id, description: "", priceCents, available: true, ingredients: {} });
function catalog(): PizzaCatalog {
  return {
    inventoryMode: "dough-format", bases: [],
    doughs: ["classico", "integrale", "speciale"].map((id, index) => ({ ...component(id, [0, 100, 250][index]), inventoryIngredientId: id })),
    formats: [{ ...component("tonda"), doughQuantity: 2 }],
    toppings: [{ ...component("pomodoro"), category: "Ingredienti", ingredients: { pomodoro: 1 } }],
    tastes: [{ id: "pizza", name: "Pizza", description: "", priceCents: 9900, available: true,
      standardDoughId: "classico", recommendedDoughId: "integrale", standardBaseId: "", standardFormatId: "tonda",
      doughIds: ["classico", "integrale", "speciale"], baseIds: [], formatIds: ["tonda"], toppingIds: [], includedToppingIds: ["pomodoro"] }],
    formulas: [], defaults: { doughId: "classico", baseId: "", formatId: "tonda" }
  };
}
async function fixture(includedStock = 10) {
  let state: OrderingState = { stores: { roma: {
    id: "roma", name: "Roma", acceptingOrders: true, latitude: 41.9, longitude: 12.5, deliveryBands: [], products: [],
    slots: [{ id: "pranzo", startsAt: "2030-01-01T13:00:00Z", capacity: 30 }],
    ingredients: ["classico", "integrale", "speciale", "pomodoro"].map(id => ({ id, name: id, stock: id === "integrale" ? includedStock : 10,
      food: { contains: id === "speciale" ? ["Soia"] : [], mayContain: [] } }))
  } }, memberships: [{ storeId: "roma", email: "operator@example.test" }], orders: {}, idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = { async transact(work) {
    const snapshot = structuredClone(state); const result = await work(snapshot); state = snapshot; return structuredClone(result);
  } };
  let serial = 0;
  const diagnostics = createDiagnostics({ level: "silent" });
  const service = createOrderingService({ repository, diagnostics, superadminEmails: [], now: () => new Date("2030-01-01T12:00:00Z"), id: () => `meal-dough-${++serial}`,
    payments: {
      async create() { return { id: "intent", status: "requires_action", clientSecret: "test" }; },
      async read() { return { id: "intent", status: "paid" }; },
      async cancel(id) { return { id, status: "cancelled" }; },
      async refund() { return { id: "refund", status: "succeeded" }; },
      async readRefund(id) { return { id, status: "succeeded" }; }
    }
  });
  const app = buildOrderingApp({ service, diagnostics, authenticate: async request => {
    const id = request.headers["x-test-account"] === "operator" ? "operator" : "customer";
    return { id, name: id, email: `${id}@example.test` };
  } }); apps.push(app);
  const request = (method: "GET" | "PUT" | "POST", url: string, payload?: object, account = "customer") => app.inject({ method, url, payload,
    headers: { origin: "https://ordering.example.test", "x-pizzaos-origin": "https://ordering.example.test", "x-test-account": account } });
  const ordinary = { id: "acqua", name: "Acqua", description: "", available: true, priceCents: 200, ingredients: {}, allergens: [], options: [], productType: "product" as const };
  const draft: MenuDraft = { id: "bozza", name: "Menu", pizzaCatalog: catalog(), products: [ordinary, {
    ...ordinary, id: "menu", name: "Menu", productType: "meal", priceCents: 1000, meal: { steps: [
      { id: "portata", name: "Portata", alternatives: [{ productId: "pizza", priceCents: 50 }, { productId: "acqua", priceCents: 0 }] }
    ] }
  }], sections: [{ id: "prodotti", name: "Prodotti", productIds: ["pizza", "menu", "acqua"] }] };
  const path = "/v1/pilot/stores/roma/menu-admin";
  const workspace = (await request("GET", path, undefined, "operator")).json<MenuWorkspace>();
  const saved = await request("PUT", `${path}/drafts`, { revision: workspace.revision, draft }, "operator");
  expect(saved.statusCode, saved.body).toBe(200);
  const publication = await request("POST", `${path}/publish`, { revision: saved.json<MenuWorkspace>().revision, draftId: draft.id }, "operator");
  expect(publication.statusCode, publication.body).toBe(200);
  const publicStore = (await request("GET", "/v1/pilot/stores/roma")).json<IndividualStore>();
  const pizza = publicStore.products.find(product => product.id === "pizza")!;
  const doughId = (sourceId: string) => pizza.options.find(option => option.pizza?.kind === "dough" && option.pizza.sourceId === sourceId)!.id;
  function cart(sourceId?: string): IndividualCart {
    return { storeId: "roma", mode: "pickup", slotId: "pranzo", notes: "", lines: [{ productId: "menu", quantity: 1, optionIds: [], notes: "", mealSelections: [
      { stepId: "portata", productId: "pizza", removedIngredientIds: [], notes: "Ben cotta", ...(sourceId ? { doughOptionId: doughId(sourceId) } : {}) }
    ] }] };
  }
  return { request, cart, publicStore, state: () => structuredClone(state) };
}

describe("Impasti Menu: contratto HTTP indipendente", () => {
  it("ricalcola il supplemento, conserva la scelta e scarica soltanto l'impasto acquistato", async () => {
    const f = await fixture(); const cart = f.cart("speciale"); cart.lines[0]!.quantity = 2;
    const quoted = await f.request("POST", "/v1/pilot/quote", { cart }); expect(quoted.statusCode, quoted.body).toBe(200);
    const quote = quoted.json<IndividualQuote>(); expect(quote.totalCents).toBe(2400);
    expect(quote.lines[0]!.composition?.contains).toContain("Soia");
    const checkout = await f.request("POST", "/v1/pilot/checkouts", { cart, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "meal-dough" });
    expect(checkout.statusCode, checkout.body).toBe(200); const order = checkout.json<IndividualCheckoutResult>().order;
    expect(order.cart.lines[0]!.mealSelections).toEqual(cart.lines[0]!.mealSelections);
    expect(order.quote.lines[0]!.composition?.mealSteps?.[0]).toMatchObject({ priceCents: 200, notes: "Ben cotta" });
    for (const action of ["accept", "prepare", "ready", "complete"]) {
      const response = await f.request("POST", `/v1/pilot/orders/${order.id}/actions`, { action }, "operator"); expect(response.statusCode, response.body).toBe(200);
    }
    const stocks = Object.fromEntries(f.state().stores.roma!.ingredients.map(ingredient => [ingredient.id, ingredient.stock]));
    expect(stocks).toMatchObject({ speciale: 6, classico: 10, integrale: 10, pomodoro: 8 });
  });
  it("mantiene ordinabile il Menu con incluso esaurito ma pretende la scelta esplicita", async () => {
    const f = await fixture(0);
    expect(f.publicStore.products.find(product => product.id === "menu")?.available).toBe(true);
    expect((await f.request("POST", "/v1/pilot/quote", { cart: f.cart() })).statusCode).toBe(409);
    const selected = await f.request("POST", "/v1/pilot/quote", { cart: f.cart("speciale") });
    expect(selected.statusCode, selected.body).toBe(200); expect(selected.json<IndividualQuote>().totalCents).toBe(1200);
  });
  it.each([null, 42, {}, [], "", "impasto-estraneo"])("rifiuta il riferimento impasto malformato o estraneo %j", async doughOptionId => {
    const f = await fixture(); const cart = f.cart();
    const response = await f.request("POST", "/v1/pilot/quote", { cart: { ...cart, lines: [{ ...cart.lines[0], mealSelections: [
      { ...cart.lines[0]!.mealSelections![0], doughOptionId }
    ] }] } }); expect(response.statusCode).toBe(doughOptionId === "impasto-estraneo" ? 409 : 400);
  });
  it("rifiuta prezzi browser e impasti sui prodotti ordinari", async () => {
    const f = await fixture(); const cart = f.cart("speciale"); const selection = cart.lines[0]!.mealSelections![0]!;
    for (const changed of [{ ...selection, priceCents: 0 }, { ...selection, productId: "acqua" }]) {
      const response = await f.request("POST", "/v1/pilot/quote", { cart: { ...cart, lines: [{ ...cart.lines[0], mealSelections: [changed] }] } });
      expect(response.statusCode).toBe("priceCents" in changed ? 400 : 409);
    }
  });
});
