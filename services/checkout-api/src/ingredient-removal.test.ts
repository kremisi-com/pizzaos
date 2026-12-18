// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { IndividualActor, IndividualCart, IndividualProduct, MenuDraft } from "@pizzaos/domain";
import { createOrderingService } from "./ordering-service";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { buildOrderingApp } from "./http-app";
import { createDiagnostics } from "./diagnostics";
import { planOrderingWrite } from "./entity-ordering-storage/write-plan";

const operator: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const customer: IndividualActor = { id: "customer", name: "Cliente", email: "customer@example.test" };
const owner: IndividualActor = { id: "owner", name: "Titolare", email: "owner@example.test" };
function product(id = "panino"): IndividualProduct {
  return { id, productType: "product", name: id, description: "Ricetta", priceCents: 800, available: true, allergens: [],
    ingredients: { pomodoro: 2, zucchine: 3, sale: null },
    options: [{ id: "extra", name: "Extra", priceCents: 100, available: true, ingredients: { pomodoro: null, sale: 1 } }] };
}
function fixture() {
  let state: OrderingState = {
    stores: { roma: { id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
      products: [product()], ingredients: [{ id: "pomodoro", name: "Pomodoro", stock: 50 }, { id: "zucchine", name: "Zucchine", stock: 30 }, { id: "sale", name: "Sale", stock: null }],
      slots: [{ id: "slot", startsAt: "2030-01-01T19:00:00Z", capacity: 30 }], deliveryBands: [] } },
    memberships: [{ storeId: "roma", email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  const repository: OrderingRepository = { async transact(work) {
    const draft = structuredClone(state); const result = await work(draft); state = draft; return structuredClone(result);
  } };
  let serial = 0;
  const service = createOrderingService({ repository, superadminEmails: [owner.email], now: () => new Date("2030-01-01T12:00:00Z"), id: () => `removal-${++serial}`,
    payments: { create: async () => ({ id: "intent", status: "paid" }), read: async id => ({ id, status: "paid" }), cancel: async id => ({ id, status: "cancelled" }), refund: async () => ({ id: "refund", status: "succeeded" }), readRefund: async id => ({ id, status: "succeeded" }) } });
  const ingredients = service.ingredients;
  if (!ingredients) throw new Error("Il servizio reale deve fornire la capability ingredients");
  const preview = (actor: IndividualActor | null = operator) => ingredients.preview(actor, "roma", "pomodoro");
  const remove = async (replacementId: string | null) => {
    const plan = await preview();
    return ingredients.remove(operator, "roma", "pomodoro", { revision: plan.revision, choices: plan.targets.map(target => ({ targetId: target.id, replacementId })) });
  };
  return { service, ingredients, preview, remove, snapshot: () => structuredClone(state), mutate: (work: (value: OrderingState) => void) => work(state) };
}

describe("eliminazione ingrediente: contratto pubblico del servizio", () => {
  it("il piano non scrive, raggruppa ricetta e opzioni e omette l'ingrediente dai sostituti", async () => {
    const f = fixture(); const before = f.snapshot(); const plan = await f.preview();
    expect(f.snapshot()).toEqual(before);
    expect(plan.ingredient.id).toBe("pomodoro"); expect(plan.revision).toEqual(expect.any(String));
    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0]).toMatchObject({ name: "panino", published: true, replacementOnly: false });
    expect(plan.replacements.map(item => item.id).sort()).toEqual(["sale", "zucchine"]);
  });
  it.each([null, customer])("nega piano e conferma a chi non opera nella sede (%j)", async actor => {
    const f = fixture(); const before = f.snapshot();
    await expect(f.preview(actor)).rejects.toMatchObject({ code: actor ? "forbidden" : "unauthorized" });
    const plan = await f.preview();
    await expect(f.ingredients.remove(actor, "roma", "pomodoro", { revision: plan.revision, choices: plan.targets.map(target => ({ targetId: target.id, replacementId: null })) })).rejects.toMatchObject({ code: actor ? "forbidden" : "unauthorized" });
    expect(f.snapshot()).toEqual(before);
  });
  it("ammette il superadmin anche senza appartenenza", async () => {
    const f = fixture(); expect((await f.preview(owner)).targets).toHaveLength(1);
  });
  it.each([null, "zucchine"])("applica %s a ricetta e opzioni preservando quantità preesistenti, null, nomi e prezzi", async replacement => {
    const f = fixture(); await f.remove(replacement);
    const saved = f.snapshot().stores.roma;
    expect(saved.ingredients.map(item => item.id)).toEqual(["zucchine", "sale"]);
    expect(saved.products[0]).toMatchObject({ name: "panino", priceCents: 800, description: "Ricetta", ingredients: { zucchine: 3, sale: null } });
    expect(saved.products[0].ingredients).not.toHaveProperty("pomodoro");
    expect(saved.products[0].options[0]).toMatchObject({ name: "Extra", priceCents: 100, ingredients: replacement ? { zucchine: null, sale: 1 } : { sale: 1 } });
    expect(saved.products[0].options[0].ingredients).not.toHaveProperty("pomodoro");
  });
  it("sostituisce in kg anche una vecchia dose in grammi non convertibile", async () => {
    const f = fixture();
    f.mutate(state => {
      Object.assign(state.stores.roma.ingredients[0], { unit: "g" });
      Object.assign(state.stores.roma.ingredients[1], { unit: "kg", productDose: 0.1 });
      state.stores.roma.products[0].ingredients = { pomodoro: 0.5 };
    });
    await f.remove("zucchine");
    expect(f.snapshot().stores.roma.products[0].ingredients).toEqual({ zucchine: 0.1 });
  });
  it("fissa la dose del sostituto prima di trasferire i riferimenti", async () => {
    const f = fixture();
    f.mutate(state => {
      for (const id of ["uno", "due"]) state.stores.roma.products.push({
        ...product(id), ingredients: { pomodoro: 10 }, options: []
      });
    });
    await f.remove("zucchine");
    expect(f.snapshot().stores.roma.ingredients.find(item => item.id === "zucchine")?.productDose).toBe(3);
  });
  it("rimuove da pubblicato e tutte le bozze salvate, comprese quelle non attive", async () => {
    const f = fixture();
    for (const id of ["pranzo", "sera"]) {
      const workspace = await f.service.menu.workspace(operator, "roma");
      const draft: MenuDraft = { id, name: id, products: [product(id)], sections: [] };
      await f.service.menu.saveDraft(operator, "roma", workspace.revision, draft);
    }
    const plan = await f.preview();
    expect(plan.targets.filter(target => !target.published).map(target => target.menuName).sort()).toEqual(["pranzo", "sera"]);
    await f.remove(null);
    const workspace = await f.service.menu.workspace(operator, "roma");
    expect(workspace.drafts).toHaveLength(2);
    for (const draft of [workspace.published, ...workspace.drafts]) for (const item of draft.products) {
      expect(item.ingredients).not.toHaveProperty("pomodoro");
      for (const option of item.options) expect(option.ingredients).not.toHaveProperty("pomodoro");
    }
  });
  it.each(["missing", "duplicate", "foreign", "same", "absent"])("rifiuta scelte %s senza scritture", async kind => {
    const f = fixture(); const plan = await f.preview(); const before = f.snapshot();
    const choice = { targetId: plan.targets[0].id, replacementId: null as string | null };
    const choices = kind === "missing" ? [] : kind === "duplicate" ? [choice, choice] : kind === "foreign" ? [choice, { ...choice, targetId: "foreign" }] : [{ ...choice, replacementId: kind === "same" ? "pomodoro" : "absent" }];
    await expect(f.ingredients.remove(operator, "roma", "pomodoro", { revision: plan.revision, choices })).rejects.toMatchObject({ code: "invalid_input" });
    expect(f.snapshot()).toEqual(before);
  });
  it.each(["inventory", "published", "draft"])("rifiuta piano superato dopo una modifica %s", async area => {
    const f = fixture(); const plan = await f.preview();
    f.mutate(state => {
      if (area === "inventory") state.stores.roma.ingredients[1].stock = 29;
      if (area === "published") state.stores.roma.products[0].priceCents = 900;
      if (area === "draft") state.menuDrafts = { roma: { revision: 1, drafts: [{ id: "nuovo", name: "Nuovo", sections: [], products: [product()] }] } };
    });
    const before = f.snapshot();
    await expect(f.ingredients.remove(operator, "roma", "pomodoro", { revision: plan.revision, choices: plan.targets.map(target => ({ targetId: target.id, replacementId: null })) })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(f.snapshot()).toEqual(before);
  });
  it("elimina anche un ingrediente inutilizzato con zero scelte", async () => {
    const f = fixture(); f.mutate(state => { state.stores.roma.products = []; });
    expect((await f.preview()).targets).toEqual([]); await f.remove(null);
    expect(f.snapshot().stores.roma.ingredients.some(item => item.id === "pomodoro")).toBe(false);
  });
  it.each(["individual", "group"])("blocca la rimozione durante prenotazioni %s senza cambiare ordini o dati", async kind => {
    const f = fixture();
    if (kind === "group") f.mutate(state => { state.groupReservations = { group: { storeId: "roma", recipe: { pomodoro: 2 } } }; });
    else {
      const cart: IndividualCart = { storeId: "roma", lines: [{ productId: "panino", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: "slot", notes: "" };
      const quote = await f.service.quote(cart, customer);
      await f.service.checkout(customer, { cart, fingerprint: quote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: "reserved" });
    }
    const before = f.snapshot(); await expect(f.remove("zucchine")).rejects.toThrow(); expect(f.snapshot()).toEqual(before);
  });
  it("raggruppa basi condivise e conserva le sorgenti pizza dopo la sostituzione", async () => {
    const f = fixture();
    const component = (id: string) => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients: {} });
    const draft: MenuDraft = { id: "pizza", name: "Pizze", products: [], sections: [{ id: "pizze", name: "Pizze", productIds: ["margherita", "marinara"] }],
      pizzaCatalog: { doughs: [component("classico")], formats: [component("tonda")], bases: [{ ...component("rossa"), ingredients: { pomodoro: 2, zucchine: 3 } }], toppings: [], formulas: [],
        tastes: ["margherita", "marinara"].map(id => ({ id, name: id, description: "", priceCents: 700, available: true,
          standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda", doughIds: ["classico"], baseIds: ["rossa"], formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] })) } };
    const workspace = await f.service.menu.workspace(operator, "roma");
    const saved = await f.service.menu.saveDraft(operator, "roma", workspace.revision, draft);
    await f.service.menu.publish(operator, "roma", saved.revision, draft.id);
    const plan = await f.preview();
    const shared = plan.targets.filter(target => target.name === "rossa");
    expect(shared.length).toBeGreaterThan(0);
    expect(shared.every(target => target.productNames.includes("margherita") && target.productNames.includes("marinara"))).toBe(true);
    expect(shared.filter(target => target.published)).toHaveLength(1);
    await f.remove("zucchine");
    const after = await f.service.menu.workspace(operator, "roma");
    for (const menu of [after.published, ...after.drafts].filter(menu => menu.id === draft.id)) {
      expect(menu.pizzaCatalog?.bases[0].ingredients).toEqual({ zucchine: 3 });
      for (const item of menu.products) for (const option of item.options) expect(option.ingredients).not.toHaveProperty("pomodoro");
    }
  });
  it("un collegamento impasto dough-format richiede sostituzione", async () => {
    const f = fixture();
    const component = (id: string) => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients: {} });
    const workspace = await f.service.menu.workspace(operator, "roma");
    await f.service.menu.saveDraft(operator, "roma", workspace.revision, { id: "pizza", name: "Pizze", products: [], sections: [],
      pizzaCatalog: { inventoryMode: "dough-format", doughs: [{ ...component("classico"), inventoryIngredientId: "pomodoro" }], bases: [], formats: [{ ...component("tonda"), doughQuantity: 2 }], toppings: [], tastes: [], formulas: [] } });
    const plan = await f.preview(); const linked = plan.targets.find(target => target.name === "classico");
    expect(linked?.replacementOnly).toBe(true); const before = f.snapshot();
    await expect(f.ingredients.remove(operator, "roma", "pomodoro", { revision: plan.revision, choices: plan.targets.map(target => ({ targetId: target.id, replacementId: null })) })).rejects.toMatchObject({ code: "invalid_input" });
    expect(f.snapshot()).toEqual(before);
    await f.remove("zucchine");
    const after = await f.service.menu.workspace(operator, "roma");
    expect(after.drafts[0].pizzaCatalog?.doughs[0].inventoryIngredientId).toBe("zucchine");
    expect(after.drafts[0].pizzaCatalog?.formats[0].doughQuantity).toBe(2);
  });
  it.each([false, true])("conserva la dose totale del sostituto già presente con ricetta residua: %s", async residual => {
    const f = fixture();
    const component = (id: string, ingredients: Record<string, number | null> = {}) => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients });
    const draft: MenuDraft = { id: "collision", name: "Pizze", products: [], sections: [{ id: "pizze", name: "Pizze", productIds: ["mista", "semplice"] }],
      pizzaCatalog: { doughs: [component("classico")], bases: [component("bianca")], formats: [component("tonda")], formulas: [],
        toppings: [{ ...component("rosso", { pomodoro: 2, ...(residual ? { sale: 1 } : {}) }), category: "Ingredienti" }, { ...component("verde", { zucchine: 3 }), category: "Ingredienti" }],
        tastes: ["mista", "semplice"].map(id => ({ id, name: id, description: "", priceCents: 700, available: true,
          standardDoughId: "classico", standardBaseId: "bianca", standardFormatId: "tonda", doughIds: ["classico"], baseIds: ["bianca"], formatIds: ["tonda"],
          toppingIds: ["rosso", "verde"], includedToppingIds: id === "mista" ? ["rosso", "verde"] : ["rosso"] })) } };
    const workspace = await f.service.menu.workspace(operator, "roma");
    const saved = await f.service.menu.saveDraft(operator, "roma", workspace.revision, draft);
    await f.service.menu.publish(operator, "roma", saved.revision, draft.id);
    await f.remove("zucchine");
    const after = await f.service.menu.workspace(operator, "roma");
    for (const menu of [after.published, ...after.drafts].filter(menu => menu.id === draft.id)) {
      expect(menu.products.find(item => item.id === "mista")?.ingredients).toEqual({ zucchine: 3, ...(residual ? { sale: 1 } : {}) });
      expect(menu.products.find(item => item.id === "semplice")?.ingredients).toEqual({ zucchine: 3, ...(residual ? { sale: 1 } : {}) });
      expect(menu.pizzaCatalog?.toppings.find(item => item.id === "rosso")?.ingredients).toEqual({ zucchine: 3, ...(residual ? { sale: 1 } : {}) });
    }
    const snapshot = f.snapshot();
    expect(() => planOrderingWrite(snapshot, snapshot)).not.toThrow();
  });
  it("espone GET e POST autorizzati e nega l'origine vetrina", async () => {
    const f = fixture(); f.mutate(state => { state.stores.roma.orderingSubdomain = "roma"; });
    const app = buildOrderingApp({ service: f.service, diagnostics: createDiagnostics({ level: "silent" }), authenticate: async request => request.headers["x-test-account"] === "operator" ? operator : null,
      orderingSites: { domain: "pizzaos.example", origins: ["https://client.pizzaos.example"], repository: { transact: async work => { const state = f.snapshot(); return work(state); } } } });
    try {
      const url = "/v1/pilot/stores/roma/ingredients/pomodoro/removal";
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
      const response = await app.inject({ method: "GET", url, headers: { "x-test-account": "operator" } });
      expect(response.statusCode, response.body).toBe(200);
      const plan: Awaited<ReturnType<typeof f.preview>> = response.json();
      const payload = { revision: plan.revision, choices: plan.targets.map(target => ({ targetId: target.id, replacementId: null })) };
      const denied = await app.inject({ method: "GET", url, headers: { "x-test-account": "operator", "x-pizzaos-origin": "https://roma.pizzaos.example" } });
      expect([403, 404]).toContain(denied.statusCode);
      const removed = await app.inject({ method: "POST", url, headers: { "x-test-account": "operator" }, payload });
      expect(removed.statusCode, removed.body).toBe(200);
      expect(removed.json().ingredients.map((item: { id: string }) => item.id)).not.toContain("pomodoro");
    } finally { await app.close(); }
  });
  it.each([false, true])("elimina l'offerta automatica senza scelte superflue e conserva le ricette incluse (%s)", async included => {
    const f = fixture();
    f.mutate(state => {
      state.stores.roma.products = [];
      for (const ingredient of state.stores.roma.ingredients.filter(item => item.id !== "sale")) ingredient.extra = { enabled: true, priceCents: 150, dose: 2 };
    });
    const component = (id: string) => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients: {} });
    let draft: MenuDraft = { id: "warehouse-extras", name: "Extra", products: [], sections: [{ id: "pizze", name: "Pizze", productIds: ["semplice"] }],
      pizzaCatalog: { doughs: [component("classico")], bases: [component("bianca")], formats: [component("tonda")], toppings: [], formulas: [],
        tastes: [{ id: "semplice", name: "Semplice", description: "", priceCents: 700, available: true,
          standardDoughId: "classico", standardBaseId: "bianca", standardFormatId: "tonda", doughIds: ["classico"], baseIds: ["bianca"], formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] }] } };
    let workspace = await f.service.menu.workspace(operator, "roma");
    workspace = await f.service.menu.saveDraft(operator, "roma", workspace.revision, draft);
    draft = workspace.drafts.find(menu => menu.id === draft.id)!;
    const tomatoTopping = draft.pizzaCatalog!.toppings.find(item => item.inventoryIngredientId === "pomodoro")!;
    expect(tomatoTopping).toBeDefined();
    if (included) {
      draft.pizzaCatalog!.tastes[0].includedToppingIds = [tomatoTopping.id];
      workspace = await f.service.menu.saveDraft(operator, "roma", workspace.revision, draft);
    }
    await f.service.menu.publish(operator, "roma", workspace.revision, draft.id);
    workspace = await f.service.menu.workspace(operator, "roma");
    await f.service.menu.saveDraft(operator, "roma", workspace.revision, { ...workspace.published, id: `${draft.id}-saved`, name: "Extra bozza" });
    const before = await f.service.menu.workspace(operator, "roma");
    expect(before.published.products[0].options.some(option => option.pizza?.kind === "topping" && option.ingredients.pomodoro === 2)).toBe(true);
    const plan = await f.preview();
    const affectedMenus = [before.published, ...before.drafts].filter(menu => menu.id.startsWith(draft.id));
    expect(affectedMenus).toHaveLength(2);
    expect(plan.targets.filter(target => target.menuId.startsWith(draft.id)).length).toBe(included ? affectedMenus.length : 0);
    await f.remove(included ? "zucchine" : null);
    const after = await f.service.menu.workspace(operator, "roma");
    for (const menu of [after.published, ...after.drafts].filter(menu => menu.id.startsWith(draft.id))) {
      const pizza = menu.products[0];
      expect(pizza.ingredients).toEqual(included ? { zucchine: 2 } : {});
      expect(pizza.options.some(option => option.pizza?.kind === "topping" && option.pizza.sourceId === tomatoTopping.id)).toBe(false);
      expect(pizza.options.some(option => option.pizza?.kind === "topping" && option.ingredients.zucchine === 2)).toBe(true);
      expect(menu.pizzaCatalog?.toppings.some(item => item.inventoryIngredientId === "pomodoro")).toBe(false);
      expect(JSON.stringify(menu)).not.toContain('"pomodoro"');
    }
  });
});
