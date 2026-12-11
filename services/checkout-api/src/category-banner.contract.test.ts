// @vitest-environment node
// Test indipendenti dai requisiti e dal contratto pubblico del banner.
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { MenuDraft } from "@pizzaos/domain";
import { buildOrderingApp } from "./http-app";
import { cart, customer, fixture, operator, outsider } from "./promotions/promotions.test-fixture";
import { createStorePromotionsService } from "./store-promotions";
import { registerStorePromotionRoutes } from "./store-promotions/http";

const applications: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(applications.splice(0).map(app => app.close())); });

async function setup() {
  const f = await fixture();
  const menu = f.service.menu!;
  const offers = createStorePromotionsService(f.options);
  const workspace = await menu.workspace(operator, "store-a");
  const source: MenuDraft = {
    ...workspace.published,
    id: "menu-banner",
    sections: [
      { id: "pizze", name: "Pizze", productIds: ["a"] },
      { id: "altro", name: "Altro", productIds: ["b"] },
      { id: "riservata", name: "Riservata", hidden: true, productIds: ["cent"] },
      { id: "vuota", name: "Vuota", productIds: [] },
    ],
  };
  async function saveMenu(draft: MenuDraft) {
    const current = await menu.workspace(operator, "store-a");
    return menu.saveDraft(operator, "store-a", current.revision, draft);
  }
  const saved = await saveMenu(source);
  await menu.publish(operator, "store-a", saved.revision, source.id);

  const authenticate = async () => null;
  const app = buildOrderingApp({ service: f.service, authenticate, authorizeProxy: () => true });
  registerStorePromotionRoutes(app, { offers, authenticate });
  applications.push(app);
  await app.ready();

  async function createBanner(categoryId: string | null = "pizze", endsAt: string | null = null) {
    const created = await offers.create(operator, "store-a", { requestId: "banner", kind: "category" });
    expect(created.draft).toMatchObject({ kind: "category", categoryId: null, productId: "", offer: null });
    return offers.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: "Scopri le pizze" },
      caption: { expected: created.draft.caption, value: "Sfoglia la categoria" },
      categoryId: { expected: null, value: categoryId },
      endsAt: { expected: created.draft.endsAt, value: endsAt },
      inHome: { expected: created.draft.inHome, value: false },
    } });
  }
  const destination = (id: string, storeId = "store-a") =>
    app.inject({ method: "GET", url: `/v1/pilot/stores/${storeId}/offers/${id}/destination` });

  return { ...f, menu, offers, source, saveMenu, createBanner, destination };
}

describe("banner di categoria", () => {
  it("espone una destinazione anonima anche senza carosello, conserva gli acquisti ordinari e rifiuta il configuratore offerta", async () => {
    const f = await setup();
    const banner = await f.createBanner();
    const unpublished = await f.destination(banner.id);
    expect(unpublished.statusCode, unpublished.body).toBe(404);
    expect(unpublished.json()).toMatchObject({ code: "not_found" });

    await f.offers.publish(operator, "store-a", banner.id, { revision: banner.revision });
    const destination = await f.destination(banner.id);
    expect(destination.statusCode, destination.body).toBe(200);
    expect(destination.json()).toEqual({ kind: "category", categoryId: "pizze" });
    expect((await f.destination(banner.id, "store-b")).statusCode).toBe(404);
    expect((await f.offers.list("store-a")).filter(item => item.inHome)).toEqual([]);
    await expect(f.offers.context("store-a", banner.id)).rejects.toBeTruthy();

    const ordinary = await f.service.quote(cart(), customer);
    expect(ordinary.subtotalCents).toBe(2000);
    expect(ordinary.lines[0]?.promotion).toBeUndefined();
  });

  it("usa la destinazione offerta per una promozione attivabile e conserva il prezzo promozionale", async () => {
    const f = await setup();
    const created = await f.offers.create(operator, "store-a", { requestId: "offerta-prodotto" });
    const saved = await f.offers.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: "Prezzo promozionale" },
      caption: { expected: created.draft.caption, value: "Offerta sulla pizza" },
      description: { expected: created.draft.description, value: "Descrizione dell’offerta" },
      productId: { expected: created.draft.productId, value: "a" },
      offer: { expected: created.draft.offer, value: { kind: "price", value: 800 } },
    } });
    await f.offers.publish(operator, "store-a", saved.id, { revision: saved.revision });
    const destination = await f.destination(saved.id);
    expect(destination.statusCode, destination.body).toBe(200);
    expect(destination.json()).toEqual({ kind: "offer" });
    const context = await f.offers.context("store-a", saved.id);
    expect(context.promotion).not.toHaveProperty("kind");
    const activation = await f.offers.activate({ actor: customer }, "store-a", saved.id, {
      requestId: "attiva-offerta",
      expectedRevision: context.promotion.revision,
      expectedCatalogRevision: context.catalogRevision,
      line: { productId: "a", quantity: 1, optionIds: [], notes: "" },
    });
    const quote = await f.service.quote(cart({ lines: [activation.line] }), customer);
    expect(quote.subtotalCents).toBe(800);
  });

  it.each([null, "inesistente", "riservata", "vuota"])("mantiene la bozza quando la categoria %j non può essere pubblicata", async categoryId => {
    const f = await setup();
    const banner = await f.createBanner(categoryId);
    await expect(f.offers.publish(operator, "store-a", banner.id, { revision: banner.revision })).rejects.toMatchObject({ code: "invalid_input" });
    expect((await f.offers.adminList(operator, "store-a")).items.find(item => item.id === banner.id)).toMatchObject({
      revision: banner.revision,
      draft: { categoryId },
      published: null,
    });
  });

  it("conserva il tipo quando duplica e applica expected/value senza sovrascrivere una modifica alla categoria", async () => {
    const f = await setup();
    const banner = await f.createBanner();
    await Promise.all([
      f.offers.save(operator, "store-a", banner.id, { changes: { categoryId: { expected: "pizze", value: "altro" } } }),
      f.offers.save(operator, "store-a", banner.id, { changes: { caption: { expected: banner.draft.caption, value: "Novità in menu" } } }),
    ]);
    await expect(f.offers.save(operator, "store-a", banner.id, {
      changes: { categoryId: { expected: "pizze", value: null } },
    })).rejects.toMatchObject({ code: "revision_conflict" });
    const current = (await f.offers.adminList(operator, "store-a")).items.find(item => item.id === banner.id);
    expect(current?.draft).toMatchObject({ categoryId: "altro", caption: "Novità in menu" });
    await expect(f.offers.publish(operator, "store-a", banner.id, { revision: banner.revision })).rejects.toMatchObject({ code: "revision_conflict" });
    await expect(f.offers.save(outsider, "store-a", banner.id, {
      changes: { categoryId: { expected: "altro", value: null } },
    })).rejects.toMatchObject({ code: "forbidden" });

    const duplicate = await f.offers.create(operator, "store-a", { requestId: "duplica-banner", duplicateId: banner.id });
    expect(duplicate.id).not.toBe(banner.id);
    expect(duplicate.draft).toMatchObject({ kind: "category", categoryId: "altro", productId: "", offer: null });
  });

  it("conserva una categoria rinominata e sospende il banner nel commit che la nasconde", async () => {
    const f = await setup();
    const banner = await f.createBanner();
    await f.offers.publish(operator, "store-a", banner.id, { revision: banner.revision });
    const renamed: MenuDraft = { ...f.source, id: "menu-rinominato",
      sections: f.source.sections.map(section => section.id === "pizze" ? { ...section, name: "Pizze della casa" } : section),
    };
    const renamedMenu = await f.saveMenu(renamed);
    const renameImpact = await f.menu.previewPublication(operator, "store-a", renamedMenu.revision, renamed.id);
    expect(renameImpact.promotions).toEqual([]);
    await f.menu.publish(operator, "store-a", renamedMenu.revision, renamed.id);
    expect((await f.destination(banner.id)).json()).toEqual({ kind: "category", categoryId: "pizze" });

    const hidden: MenuDraft = { ...renamed, id: "menu-nascosto",
      sections: renamed.sections.map(section => section.id === "pizze" ? { ...section, hidden: true } : section),
    };
    const hiddenMenu = await f.saveMenu(hidden);
    const impact = await f.menu.previewPublication(operator, "store-a", hiddenMenu.revision, hidden.id);
    expect(impact.promotions).toEqual([{ id: banner.id, title: banner.draft.title }]);
    await expect(f.menu.publish(operator, "store-a", hiddenMenu.revision, hidden.id)).rejects.toMatchObject({ code: "revision_conflict" });
    expect((await f.destination(banner.id)).statusCode).toBe(200);
    await f.menu.publish(operator, "store-a", hiddenMenu.revision, hidden.id, impact.promotionRevision);

    const destination = await f.destination(banner.id);
    expect(destination.statusCode, destination.body).toBe(404);
    expect(destination.json()).toMatchObject({ code: "not_found" });
    expect((await f.offers.adminList(operator, "store-a")).items.find(item => item.id === banner.id)?.suspended).toBe(true);
    expect((await f.menu.workspace(operator, "store-a")).published.sections.find(section => section.id === "pizze")?.hidden).toBe(true);
  });

  it("rifiuta un aggiornamento diretto che nasconderebbe la categoria senza salvare il resto del batch", async () => {
    const f = await setup();
    const banner = await f.createBanner();
    await f.offers.publish(operator, "store-a", banner.id, { revision: banner.revision });
    const before = await f.menu.workspace(operator, "store-a");
    await expect(f.menu.updatePublished!(operator, "store-a", {
      menuId: before.published.id,
      changes: [
        { path: ["sections", "pizze", "hidden"], value: true },
        { path: ["products", "a", "priceCents"], expected: 2000, value: 2200 },
      ],
    })).rejects.toMatchObject({ code: "invalid_input", message: expect.stringContaining(banner.draft.title) });
    expect(await f.menu.workspace(operator, "store-a")).toEqual(before);
    expect((await f.destination(banner.id)).json()).toEqual({ kind: "category", categoryId: "pizze" });
  });

  it("alla scadenza risponde not_found senza esporre la destinazione del banner", async () => {
    const f = await setup();
    const banner = await f.createBanner("pizze", "2030-01-01T12:05:00Z");
    await f.offers.publish(operator, "store-a", banner.id, { revision: banner.revision });
    expect((await f.destination(banner.id)).statusCode).toBe(200);
    f.advance(6 * 60 * 1000);
    const destination = await f.destination(banner.id);
    expect(destination.statusCode, destination.body).toBe(404);
    expect(destination.json()).toMatchObject({ code: "not_found" });
  });
});
