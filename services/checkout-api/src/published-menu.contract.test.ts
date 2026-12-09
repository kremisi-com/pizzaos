// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { buildOrderingApp } from "./http-app";
import { createStorePromotionsService } from "./store-promotions";
import { customer, fixture, operator, outsider } from "./promotions/promotions.test-fixture";

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

const storePath = "/v1/pilot/stores/store-a";
type Change = { path: string[]; expected?: unknown; value?: unknown };
const pizzaPrice = (value: number): Change => ({ path: ["products", "b", "priceCents"], expected: 800, value });

async function setup() {
  const f = await fixture();
  const menu = f.service.menu!;
  const initial = await menu.workspace(operator, "store-a");
  const catalog = await f.service.catalog("store-a", operator);
  const draft: MenuDraft = {
    id: "menu-servizio",
    name: "Menu",
    products: catalog.products,
    sections: [{ id: "menu", name: "Menu", productIds: ["a", "b", "cent"] }],
  };
  const saved = await menu.saveDraft(operator, "store-a", initial.revision, draft);
  const published = await menu.publish(operator, "store-a", saved.revision, draft.id);
  const before = await menu.saveDraft(operator, "store-a", published.revision, {
    ...draft, id: "menu-bozza", name: "Bozza",
  });
  const app = buildOrderingApp({
    service: f.service,
    authenticate: async request => [operator, outsider, customer].find(actor => actor.id === request.headers["x-test-account"]) ?? null,
  });
  apps.push(app);
  const update = (changes: Change[], actor = operator.id, menuId = draft.id) => app.inject({
    method: "PATCH", url: `${storePath}/menu-admin/published`, payload: { menuId, changes },
    headers: { "x-test-account": actor },
  });
  const workspace = () => menu.workspace(operator, "store-a");
  const publicCatalog = async () => {
    const response = await app.inject({ method: "GET", url: storePath });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<IndividualStore>();
  };
  return { ...f, before, update, workspace, publicCatalog };
}

describe("modifiche al menu pubblicato", () => {
  it("applica insieme modifiche concorrenti indipendenti e aggiorna subito il listino pubblico", async () => {
    const f = await setup();
    const results = await Promise.all([
      f.update([pizzaPrice(1000)]),
      f.update([{ path: ["products", "a", "options", "extra", "priceCents"], expected: 100, value: 150 }]),
    ]);
    for (const result of results) {
      expect(result.statusCode, result.body).toBe(200);
      expect(result.json<MenuWorkspace>().published?.id).toBe(f.before.published?.id);
    }
    const current = await f.workspace();
    expect(current.published?.id).toBe(f.before.published?.id);
    expect(current.drafts).toEqual(f.before.drafts);
    const publicProducts = (await f.publicCatalog()).products;
    expect(publicProducts.find(product => product.id === "b")?.priceCents).toBe(1000);
    expect(publicProducts.find(product => product.id === "a")?.options[0]?.priceCents).toBe(150);
  });

  it("accetta un solo cambio sullo stesso campo e respinge per intero un batch obsoleto", async () => {
    const f = await setup();
    const race = await Promise.all([f.update([pizzaPrice(1000)]), f.update([pizzaPrice(1100)])]);
    expect(race.map(response => response.statusCode).sort()).toEqual([200, 409]);
    expect(race.find(response => response.statusCode === 409)?.json()).toMatchObject({ code: "revision_conflict" });
    const winner = await f.workspace();
    const stale = await f.update([
      { path: ["products", "a", "description"], expected: "", value: "Descrizione nuova" },
      pizzaPrice(1200),
    ]);
    expect(stale.statusCode, stale.body).toBe(409);
    expect(await f.workspace()).toEqual(winner);
  });

  it("rilegge una risposta persa, ignora l'ordine delle chiavi e verifica l'ordine degli array", async () => {
    const f = await setup();
    const option = f.before.published?.products.find(product => product.id === "a")?.options[0];
    if (!option) throw new Error("Supplemento assente nella fixture");
    const expected = Object.fromEntries(Object.entries(option).reverse());
    await f.update([{
      path: ["products", "a", "options", option.id],
      expected,
      value: { ...option, priceCents: 150 },
    }]);
    const reread = await f.workspace();
    expect(reread.published?.products.find(product => product.id === "a")?.options[0]?.priceCents).toBe(150);
    expect(await f.workspace()).toEqual(reread);
    const staleOrder = await f.update([{
      path: ["sections", "menu", "productIds"], expected: ["b", "a", "cent"], value: ["cent", "a", "b"],
    }]);
    expect(staleOrder.statusCode, staleOrder.body).toBe(409);
    expect(await f.workspace()).toEqual(reread);
  });

  it("rifiuta un menu diverso da quello attivo e gli attori senza accesso alla sede", async () => {
    const f = await setup();
    const wrongMenu = await f.update([pizzaPrice(1000)], operator.id, "menu-bozza");
    expect(wrongMenu.statusCode, wrongMenu.body).toBe(409);
    for (const actor of [customer, outsider]) {
      const forbidden = await f.update([pizzaPrice(1000)], actor.id);
      expect(forbidden.statusCode, forbidden.body).toBe(403);
    }
    expect(await f.workspace()).toEqual(f.before);
  });

  it("indica le promozioni incompatibili e non salva il resto del batch", async () => {
    const f = await setup();
    const offers = createStorePromotionsService(f.options);
    const created = await offers.create(operator, "store-a", { requestId: "promozione-pubblicata" });
    const title = "Offerta sulla Pizza B";
    const configured = await offers.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: title },
      caption: { expected: created.draft.caption, value: "Sconto attivo" },
      description: { expected: created.draft.description, value: "Offerta della sede" },
      productId: { expected: created.draft.productId, value: "b" },
      offer: { expected: created.draft.offer, value: { kind: "price", value: 700 } },
      inHome: { expected: created.draft.inHome, value: true },
    } });
    await offers.publish(operator, "store-a", configured.id, { revision: configured.revision });
    const before = await f.workspace();
    const product = before.published?.products.find(item => item.id === "b");
    if (!product) throw new Error("Prodotto assente nella fixture");
    const rejected = await f.update([
      { path: ["products", "b"], expected: product },
      { path: ["sections", "menu", "productIds"], expected: ["a", "b", "cent"], value: ["a", "cent"] },
      { path: ["products", "a", "priceCents"], expected: 2000, value: 2200 },
    ]);
    expect(rejected.statusCode, rejected.body).toBe(400);
    expect(rejected.json()).toMatchObject({ code: "invalid_input", message: expect.stringContaining(title) });
    expect(await f.workspace()).toEqual(before);
    expect((await offers.context("store-a", configured.id)).promotion.title).toBe(title);
  });
});
