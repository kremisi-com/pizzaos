// @vitest-environment node
// Test indipendenti dai soli REQUIREMENTS.md e CONTRACT_DESIGN.md dell'anteprima.
import { describe, expect, it, vi } from "vitest";
import type { IndividualIngredient, MenuDraft } from "@pizzaos/domain";
import { createStorePromotionsService } from "./store-promotions";
import { customer, fixture, memoryRepository, operator, outsider } from "./promotions/promotions.test-fixture";

function pizzaDraft(): MenuDraft {
  const component = (id: string, ingredients: Record<string, number | null> = {}) => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients });
  return { id: "preview-pizza", name: "Menu pizza", products: [], sections: [{ id: "pizze", name: "Pizze", productIds: ["formula"] }], pizzaCatalog: {
    inventoryExtras: true, defaults: { doughId: "classico", baseId: "rossa", formatId: "tonda" },
    doughs: [component("classico", { dough: 1 })], bases: [component("rossa")], formats: [component("tonda")], toppings: [], tastes: [],
    formulas: [{ id: "formula", name: "Pizza libera", description: "", priceCents: 800, available: true, standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda",
      doughIds: ["classico"], baseIds: ["rossa"], formatIds: ["tonda"], toppingIds: [], extraOffer: { quota: 0, percent: 0 } }],
  } };
}
async function setup() {
  const repository = memoryRepository(); const f = await fixture(repository); const menu = f.service.menu!;
  const current = await f.service.catalog("store-a", operator);
  await f.service.saveStore(operator, { ...current, ingredients: [...current.ingredients,
    { id: "olive", name: "Olive", stock: 10, extra: { enabled: true, priceCents: 100, dose: 1 }, food: { contains: [], mayContain: [] } },
  ] });
  const workspace = await menu.workspace(operator, "store-a"); const candidate = pizzaDraft();
  const saved = await menu.saveDraft(operator, "store-a", workspace.revision, candidate);
  const persisted = saved.drafts.find(draft => draft.id === candidate.id)!;
  expect(persisted.pizzaCatalog?.toppings.find(topping => topping.inventoryIngredientId === "olive")?.priceCents).toBe(100);
  const snapshot = () => repository.transact(state => structuredClone(state));
  async function changeExtra(priceCents: number | null, dose: number | null = null) {
    const store = await f.service.catalog("store-a", operator);
    const ingredients: IndividualIngredient[] = store.ingredients.map(ingredient => ingredient.id === "olive" ? { ...ingredient,
      extra: { enabled: true, priceCents, dose }, food: { contains: ["Latte"], mayContain: [] } } : ingredient);
    await f.service.saveStore(operator, { ...store, ingredients });
  }
  return { ...f, menu, repository, candidate, saved, persisted, snapshot, changeExtra };
}

describe("anteprima pubblicazione menu come lettura autorevole senza salvataggio", () => {
  it("valuta extra correnti a 150/dose null/Latte, restituisce l'impatto e non scrive neppure ripetendo l'anteprima", async () => {
    const f = await setup(); const offers = createStorePromotionsService(f.options);
    const created = await offers.create(operator, "store-a", { requestId: "preview-offer" });
    const configured = await offers.save(operator, "store-a", created.id, { changes: {
      title: { expected: created.draft.title, value: "Offerta da controllare" }, caption: { expected: created.draft.caption, value: "Pizza in offerta" },
      description: { expected: created.draft.description, value: "Descrizione offerta" }, productId: { expected: created.draft.productId, value: "a" },
      offer: { expected: created.draft.offer, value: { kind: "price", value: 800 } }, inHome: { expected: created.draft.inHome, value: true },
    } });
    await offers.publish(operator, "store-a", configured.id, { revision: configured.revision });
    await f.changeExtra(150); const current = await f.menu.workspace(operator, "store-a");
    const before = await f.snapshot(); const save = vi.spyOn(f.menu, "saveDraft"); const publish = vi.spyOn(f.menu, "publish");
    const impact = await f.menu.previewPublication(operator, "store-a", current.revision, f.candidate.id);
    expect(impact.promotions).toEqual([{ id: configured.id, title: configured.draft.title }]); expect(impact.promotionRevision).toEqual(expect.any(String));
    expect(await f.menu.previewPublication(operator, "store-a", current.revision, f.candidate.id)).toEqual(impact);
    expect(await f.snapshot()).toEqual(before); expect(save).not.toHaveBeenCalled(); expect(publish).not.toHaveBeenCalled();
    expect(await f.menu.workspace(operator, "store-a")).toEqual(current);
    // L'anteprima non sana la firma salvata e non rende pubblicabile la bozza vecchia.
    await expect(f.menu.publish(operator, "store-a", current.revision, f.candidate.id, impact.promotionRevision)).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.snapshot()).toEqual(before); expect(save).not.toHaveBeenCalled();
  });

  it.each([0, 150])("ammette prezzo extra %s con dose null senza modificare la bozza salvata", async priceCents => {
    const f = await setup(); await f.changeExtra(priceCents); const current = await f.menu.workspace(operator, "store-a"); const before = await f.snapshot();
    await expect(f.menu.previewPublication(operator, "store-a", current.revision, f.candidate.id)).resolves.toMatchObject({ promotions: [], promotionRevision: expect.any(String) });
    expect(await f.snapshot()).toEqual(before); expect(await f.menu.workspace(operator, "store-a")).toEqual(current);
  });

  it("rifiuta il prezzo mancante anche nell'anteprima e conserva ogni risorsa", async () => {
    const f = await setup(); await f.changeExtra(null); const current = await f.menu.workspace(operator, "store-a");
    // Firma esplicitamente riallineata nel setup: il rifiuto non può dipendere dalla firma vecchia.
    const aligned = await f.menu.saveDraft(operator, "store-a", current.revision, f.candidate); const before = await f.snapshot();
    await expect(f.menu.previewPublication(operator, "store-a", aligned.revision, f.candidate.id)).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.snapshot()).toEqual(before);
  });

  it("la pubblicazione diretta resta rifiutata con firma vecchia e non esegue un autosave", async () => {
    const f = await setup(); await f.changeExtra(150); const current = await f.menu.workspace(operator, "store-a"); const before = await f.snapshot();
    const save = vi.spyOn(f.menu, "saveDraft");
    await expect(f.menu.publish(operator, "store-a", current.revision, f.candidate.id)).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.snapshot()).toEqual(before); expect(save).not.toHaveBeenCalled();
  });

  it.each([customer, outsider, null])("verifica i permessi dell'attore %j prima dell'anteprima senza scritture", async actor => {
    const f = await setup(); await f.changeExtra(150); const current = await f.menu.workspace(operator, "store-a"); const before = await f.snapshot();
    await expect(f.menu.previewPublication(actor, "store-a", current.revision, f.candidate.id)).rejects.toMatchObject({ code: actor ? "forbidden" : "unauthorized" });
    expect(await f.snapshot()).toEqual(before);
  });

  it("rifiuta la revisione superata senza autosave o altre mutazioni", async () => {
    const f = await setup(); await f.changeExtra(150); const current = await f.menu.workspace(operator, "store-a"); const before = await f.snapshot();
    await expect(f.menu.previewPublication(operator, "store-a", current.revision - 1, f.candidate.id)).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await f.snapshot()).toEqual(before);
  });

  it("rifiuta una sede non autorizzata e una bozza inesistente senza crearla", async () => {
    const f = await setup(); const current = await f.menu.workspace(operator, "store-a"); const before = await f.snapshot();
    await expect(f.menu.previewPublication(operator, "store-b", current.revision, f.candidate.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.menu.previewPublication(operator, "store-a", current.revision, "draft-inesistente")).rejects.toThrow();
    expect(await f.snapshot()).toEqual(before);
  });
});
