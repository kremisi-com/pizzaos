// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { GroupQuote, GroupSnapshot, IndividualAdditionQuote, IndividualCart, IndividualOrder, IndividualProduct, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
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
function draft(hidden = true): MenuDraft {
  return { id: "bozza", name: "Menu", products: [
    product("componente", { priceCents: 9900, ingredients: { componente: 1 } }),
    product("incluso", { ingredients: { incluso: 1 } }),
    product("condiviso"), product("bibita"),
    product("box", { productType: "box", priceCents: 1000, meal: { included: [{ productId: "incluso" }], steps: [
      { id: "portata", name: "Portata", min: 2, max: 2, allowRepeat: true, alternatives: [{ productId: "componente", priceCents: 50 }] }
    ] } }),
    product("menu", { productType: "meal", priceCents: 1200, meal: { steps: [
      { id: "portata", name: "Portata", alternatives: [{ productId: "componente", priceCents: 100 }] }
    ] } })
  ], sections: [
    { id: "componenti", name: "Componenti", description: "Descrizione privata", hidden, productIds: ["componente", "incluso", "condiviso"] },
    { id: "pubblica", name: "Offerta", productIds: ["condiviso", "bibita", "box", "menu"] }
  ] };
}
function cart(productId = "componente"): IndividualCart {
  return { storeId: "roma", mode: "pickup", slotId: "pranzo", notes: "Nota ordine", lines: [{ productId, quantity: 2, optionIds: [], notes: "Nota riga",
    ...(productId === "box" ? { mealSelections: [{ stepId: "portata", productId: "componente", quantity: 2, removedIngredientIds: [], notes: "Nota componente" }] }
      : productId === "menu" ? { mealSelections: [{ stepId: "portata", productId: "componente", removedIngredientIds: [], notes: "Nota componente" }] } : {}) }] };
}
function fixture() {
  let serial = 0;
  let state: OrderingState = { stores: { roma: {
    id: "roma", name: "Roma", acceptingOrders: true, latitude: 41.9, longitude: 12.5, deliveryBands: [], products: [product("componente")],
    slots: [{ id: "pranzo", startsAt: "2030-01-01T13:00:00Z", capacity: 30 }],
    ingredients: [{ id: "componente", name: "Componente", stock: 30, food: { contains: ["Latte"], mayContain: [] } }, { id: "incluso", name: "Incluso", stock: 30 }]
  } }, orders: {}, memberships: [{ storeId: "roma", email: actor.email }], idempotency: {}, events: [], cursor: 0 };
  const repository: OrderingRepository = { async transact(work) { const next = structuredClone(state); const result = await work(next); state = next; return structuredClone(result); } };
  const diagnostics = createDiagnostics({ level: "silent" });
  const service = createOrderingService({ repository, superadminEmails: [], diagnostics, now: () => new Date("2030-01-01T12:00:00Z"), id: () => `hidden-${++serial}`,
    payments: {
      async create() { return { id: "intent", status: "requires_action", clientSecret: "test" }; },
      async read() { return { id: "intent", status: "paid" }; }, async cancel(id) { return { id, status: "cancelled" }; },
      async refund() { return { id: "refund", status: "succeeded" }; }, async readRefund(id) { return { id, status: "succeeded" }; }
    } });
  const app = buildOrderingApp({ service, diagnostics, authenticate: async request => request.headers["x-actor"] === "operator" ? actor : customer });
  const groups = createGroupOrderingService({ repository, ordering: service, now: () => new Date("2030-01-01T12:00:00Z"), id: () => `group-${++serial}` });
  registerGroupOrderingRoutes(app, { groups, authenticate: async () => customer }); apps.push(app);
  const request = (method: "GET" | "PUT" | "POST", url: string, payload?: object, operator = false) => app.inject({ method, url, payload,
    headers: { origin, "x-pizzaos-origin": origin, "x-actor": operator ? "operator" : "customer" } });
  async function workspace() { const response = await request("GET", menuPath, undefined, true); expect(response.statusCode, response.body).toBe(200); return response.json<MenuWorkspace>(); }
  async function save(value: MenuDraft) {
    const before = await workspace(); const response = await request("PUT", `${menuPath}/drafts`, { revision: before.revision, draft: value }, true);
    expect(response.statusCode, response.body).toBe(200); return response.json<MenuWorkspace>();
  }
  async function deploy(value = draft()) {
    const before = await workspace();
    const candidate = before.published.id === value.id ? { ...value, id: `${value.id}-${before.revision}` } : value;
    const saved = await save(candidate); const response = await request("POST", `${menuPath}/publish`, { revision: saved.revision, draftId: candidate.id }, true);
    expect(response.statusCode, response.body).toBe(200); return response.json<MenuWorkspace>();
  }
  async function quote(value: IndividualCart) { const response = await request("POST", `${base}/quote`, { cart: value }); expect(response.statusCode, response.body).toBe(200); return response.json<IndividualQuote>(); }
  async function checkout(value: IndividualCart, key = "order") {
    const quoted = await quote(value); const response = await request("POST", `${base}/checkouts`, { cart: value, fingerprint: quoted.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: key });
    expect(response.statusCode, response.body).toBe(200); return response.json<{ order: IndividualOrder }>().order;
  }
  async function group(value: IndividualCart) {
    const response = await request("POST", `${base}/groups`, { storeId: "roma", lines: value.lines, idempotencyKey: "group" });
    expect(response.statusCode, response.body).toBe(200); return response.json<GroupSnapshot>();
  }
  return { request, workspace, save, deploy, quote, checkout, group, state: () => structuredClone(state) };
}
type Fixture = ReturnType<typeof fixture>;
async function unavailable(response: Awaited<ReturnType<Fixture["request"]>>) {
  expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
  expect(response.json()).toMatchObject({ code: "product_unavailable" });
}

describe("categorie nascoste: contratti HTTP", () => {
  it("salva e rilegge hidden in bozza, cambiando il catalogo solo alla pubblicazione", async () => {
    const f = fixture(); await f.deploy({ ...draft(false), id: "iniziale" }); const value = draft(true); const original = structuredClone(value);
    const saved = await f.save(value); expect(saved.drafts.find(item => item.id === value.id)).toEqual(value);
    expect((await f.workspace()).drafts.find(item => item.id === value.id)).toEqual(value);
    expect((await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>().menu!.sections.map(section => section.id)).toContain("componenti");
    await f.quote(cart());
    await f.deploy(value);
    const catalog = (await f.request("GET", `${base}/stores/roma`)).json<IndividualStore>();
    expect(catalog.menu!.sections.map(section => section.id)).toEqual(["pubblica"]);
    expect(catalog.products.find(item => item.id === "componente")).toMatchObject({ available: true, standaloneAvailable: false, ingredients: {} });
    expect(catalog.products.find(item => item.id === "incluso")).toMatchObject({ available: true, standaloneAvailable: false });
    expect(catalog.products.find(item => item.id === "condiviso")!.standaloneAvailable).not.toBe(false);
    expect(JSON.stringify(catalog.menu)).not.toContain("Descrizione privata"); expect(value).toEqual(original);
  });

  it.each(["true", "false", null, 0, 1, {}, []])("rifiuta hidden non booleano %j", async hidden => {
    const f = fixture(); const before = await f.workspace(); const value = draft();
    const invalid = { ...value, sections: [{ ...value.sections[0], hidden }, value.sections[1]] };
    const response = await f.request("PUT", `${menuPath}/drafts`, { revision: before.revision, draft: invalid }, true);
    expect(response.statusCode, response.body).toBe(400);
  });

  it("rifiuta campi categoria sconosciuti e standaloneAvailable come configurazione sorgente", async () => {
    const f = fixture(); const before = await f.workspace(); const value = draft();
    for (const invalid of [
      { ...value, sections: [{ ...value.sections[0], sconosciuto: true }, value.sections[1]] },
      { ...value, products: value.products.map((item, index) => index ? item : { ...item, standaloneAvailable: true }) },
      { ...value, products: value.products.map((item, index) => index ? item : { ...item, standaloneAvailable: false }) }
    ]) expect((await f.request("PUT", `${menuPath}/drafts`, { revision: before.revision, draft: invalid }, true)).statusCode).toBe(400);
  });

  it("mantiene la vendita singola senza menu gestito e con categorie storiche prive del campo", async () => {
    const f = fixture(); await f.quote(cart()); const value = draft(); delete value.sections[0].hidden;
    await f.deploy(value); await f.quote(cart());
  });

  it("permette il prodotto condiviso e ripristina la vendita singola rendendo visibile la categoria", async () => {
    const f = fixture(); await f.deploy(); await f.quote(cart("condiviso"));
    await unavailable(await f.request("POST", `${base}/quote`, { cart: cart() }));
    await f.deploy(draft(false)); await f.quote(cart());
  });

  it.each(["box", "menu"])("quota e conferma %s con componenti nascosti conservando prezzi, ricette e riserve", async id => {
    const f = fixture(); await f.deploy(); const value = cart(id); const quoted = await f.quote(value);
    expect(quoted.totalCents).toBe(id === "box" ? 2200 : 2600);
    expect(quoted.lines[0].composition?.mealSteps).toEqual(expect.arrayContaining([expect.objectContaining({ productId: "componente" })]));
    const order = await f.checkout(value); expect(order.cart.lines).toEqual(value.lines);
    for (const action of ["accept", "prepare", "ready", "complete"]) {
      const response = await f.request("POST", `${base}/orders/${order.id}/actions`, { action }, true); expect(response.statusCode, response.body).toBe(200);
    }
    expect(f.state().stores.roma.ingredients.find(item => item.id === "componente")!.stock).toBe(id === "box" ? 26 : 28);
    expect(f.state().stores.roma.ingredients.find(item => item.id === "incluso")!.stock).toBe(id === "box" ? 28 : 30);
  });

  it("rifiuta quote e checkout singoli costruiti a mano dopo il cambio di pubblicazione", async () => {
    const f = fixture(); await f.deploy(draft(false)); const value = cart(); const before = structuredClone(value); const old = await f.quote(value);
    await f.deploy();
    await unavailable(await f.request("POST", `${base}/quote`, { cart: value }));
    await unavailable(await f.request("POST", `${base}/checkouts`, { cart: value, fingerprint: old.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "stale" }));
    expect(Object.keys(f.state().orders)).toHaveLength(0); expect(value).toEqual(before);
  });

  it("rifiuta il preventivo di nuove righe singole di gruppo esclusivamente nascoste", async () => {
    const f = fixture(); await f.deploy(); const group = await f.group({ ...cart(), lines: [] });
    const saved = await f.request("PUT", `${base}/groups/${group.id}/lines`, { participantId: group.participantId, revision: group.revision, lines: cart().lines });
    expect(saved.statusCode, saved.body).toBe(200); const current = saved.json<GroupSnapshot>();
    const closed = await f.request("POST", `${base}/groups/${group.id}/close`, { revision: current.revision });
    expect(closed.statusCode, closed.body).toBe(200);
    await unavailable(await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: closed.json<GroupSnapshot>().revision, fulfillment: { mode: "pickup", slotId: "pranzo", notes: "" } }));
  });

  it.each(["quote", "checkout"])("rifiuta il gruppo già compilato quando la nuova pubblicazione precede %s", async stage => {
    const f = fixture(); await f.deploy(draft(false)); let group = await f.group(cart());
    const closed = await f.request("POST", `${base}/groups/${group.id}/close`, { revision: group.revision }); expect(closed.statusCode, closed.body).toBe(200); group = closed.json<GroupSnapshot>();
    const fulfillment = { mode: "pickup", slotId: "pranzo", notes: "" };
    if (stage === "quote") {
      await f.deploy(); await unavailable(await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: group.revision, fulfillment }));
    } else {
      const response = await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: group.revision, fulfillment }); expect(response.statusCode, response.body).toBe(200); const quote = response.json<GroupQuote>();
      await f.deploy(); await unavailable(await f.request("POST", `${base}/groups/${group.id}/checkout`, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: "stale-group" }));
    }
  });

  it("il gruppo acquista una Box con componenti nascosti", async () => {
    const f = fixture(); await f.deploy(); let group = await f.group(cart("box"));
    const closed = await f.request("POST", `${base}/groups/${group.id}/close`, { revision: group.revision }); expect(closed.statusCode, closed.body).toBe(200); group = closed.json<GroupSnapshot>();
    const fulfillment = { mode: "pickup", slotId: "pranzo", notes: "" };
    const response = await f.request("POST", `${base}/groups/${group.id}/quote`, { revision: group.revision, fulfillment }); expect(response.statusCode, response.body).toBe(200); const quote = response.json<GroupQuote>(); expect(quote.quote.totalCents).toBe(2200);
    const checkout = await f.request("POST", `${base}/groups/${group.id}/checkout`, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash", idempotencyKey: "hidden-box-group" }); expect(checkout.statusCode, checkout.body).toBe(200);
  });

  it("le aggiunte rifiutano componenti singoli e confermano una Box visibile", async () => {
    const f = fixture(); await f.deploy(); const order = await f.checkout(cart("bibita"));
    await unavailable(await f.request("POST", `${base}/orders/${order.id}/additions/quote`, { lines: cart().lines }));
    const response = await f.request("POST", `${base}/orders/${order.id}/additions/quote`, { lines: cart("box").lines }); expect(response.statusCode, response.body).toBe(200); const quote = response.json<IndividualAdditionQuote>(); expect(quote.deltaCents).toBe(2200);
    const added = await f.request("POST", `${base}/orders/${order.id}/additions`, { lines: cart("box").lines, fingerprint: quote.fingerprint, idempotencyKey: "hidden-box-addition" }); expect(added.statusCode, added.body).toBe(200);
    expect(added.json<{ order: IndividualOrder }>().order.cart.lines[1].mealSelections).toEqual(cart("box").lines[0].mealSelections);
  });

  it("rivalida un preventivo aggiunte precedente, conservando lo snapshot dell'ordine confermato", async () => {
    const f = fixture(); await f.deploy(draft(false)); const order = await f.checkout(cart()); const snapshot = structuredClone(order);
    const response = await f.request("POST", `${base}/orders/${order.id}/additions/quote`, { lines: cart().lines }); expect(response.statusCode, response.body).toBe(200); const quote = response.json<IndividualAdditionQuote>();
    await f.deploy();
    await unavailable(await f.request("POST", `${base}/orders/${order.id}/additions`, { lines: cart().lines, fingerprint: quote.fingerprint, idempotencyKey: "stale-addition" }));
    expect(f.state().orders[order.id].cart).toEqual(snapshot.cart); expect(f.state().orders[order.id].quote).toEqual(snapshot.quote);
  });
});
