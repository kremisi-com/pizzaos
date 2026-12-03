import { describe, expect, it } from "vitest";
import {
  materializeSandwich, mealDefaultSelections, mealDoughOptions, mealIncludedDoughOptionId, mealRemovableIngredientIds,
  resolveMenuComposition, resolveMealComposition,
  type IndividualIngredient, type IndividualProduct, type PizzaCatalog, type SandwichBreadCatalog
} from "@pizzaos/domain";

const inventory: IndividualIngredient[] = [
  { id: "pane", name: "Pane", stock: 10, food: { contains: ["Glutine"], mayContain: [] } },
  { id: "sesamo", name: "Pane sesamo", stock: 10, food: { contains: ["Sesamo"], mayContain: ["Latte"] } },
  { id: "ripieno", name: "Ripieno", stock: 10, food: { contains: [], mayContain: [] } }
];
function source(): IndividualProduct {
  return { id: "panino", productType: "sandwich", name: "Panino", description: "", priceCents: 800, available: true,
    allergens: [], ingredients: { ripieno: 2 }, options: [] };
}
function catalog(alternative = 250): SandwichBreadCatalog {
  return { mode: "dedicated", standardBreadId: "classico", breads: [
    { id: "classico", name: "Classico", description: "", priceCents: 100, available: true, inventoryIngredientId: "pane" },
    { id: "speciale", name: "Speciale", description: "", priceCents: alternative, available: true, inventoryIngredientId: "sesamo" }
  ] };
}
function option(product: IndividualProduct, sourceId: string): string {
  const selected = product.options.find(candidate => candidate.sandwich?.sourceId === sourceId);
  expect(selected, sourceId).toBeDefined(); return selected!.id;
}
function parent(box = false): IndividualProduct {
  return { ...source(), id: "bundle", productType: box ? "box" : "meal", ingredients: {}, priceCents: 1000,
    meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: "panino", priceCents: 50 }],
      ...(box ? { min: 2, max: 2, allowRepeat: true } : {}) }] } };
}

describe("pane panini: contratto pubblico indipendente", () => {
  it("conserva il comportamento senza sorgente o con modalità none", () => {
    const input = source();
    expect(materializeSandwich(input, inventory)).toEqual(materializeSandwich(input, inventory, { ...catalog(), mode: "none" }));
    expect(materializeSandwich(input, inventory).sandwich).toBeUndefined();
  });
  it("genera un solo gruppo pane richiesto senza identità pizza, rimozioni del pane o mutazioni", () => {
    const input = source(); const config = catalog(); const before = structuredClone({ input, config, inventory });
    const result = materializeSandwich(input, inventory, config);
    expect(result.productType).toBe("sandwich"); expect(result.pizza).toBeUndefined(); expect(result.pizzaRecipeSources).toBeUndefined();
    const group = result.groups?.find(item => item.kind === "dough");
    expect(group).toMatchObject({ min: 1, max: 1 }); expect(group?.optionIds).toHaveLength(2);
    expect(result.groups?.some(item => item.kind === "format" || item.kind === "base")).toBe(false);
    expect(result.sandwich?.defaultSelections).toEqual([{ optionId: option(result, "classico"), quantity: 1 }]);
    expect(mealDefaultSelections(result)).toEqual(result.sandwich?.defaultSelections);
    expect(mealRemovableIngredientIds(result)).toEqual(["ripieno"]);
    expect(result.options.every(item => item.pizza === undefined)).toBe(true);
    const reordered = { ...config, breads: [...config.breads].reverse() };
    expect(option(materializeSandwich(input, inventory, reordered), "speciale")).toBe(option(result, "speciale"));
    expect({ input, config, inventory }).toEqual(before);
  });
  it.each([[250, 950], [0, 700]] as const)("prezzo singolo con alternativo %s", (price, expected) => {
    const product = materializeSandwich(source(), inventory, catalog(price));
    const resolved = resolveMenuComposition(product, [{ optionId: option(product, "speciale"), quantity: 1 }]);
    expect(resolved).toMatchObject({ valid: true, unitCents: expected, recipe: { ripieno: 2, sesamo: 1 } });
    expect(resolved.composition.contains).toContain("Sesamo"); expect(resolved.composition.contains).not.toContain("Glutine");
    expect(resolved.composition.mayContain).toContain("Latte");
  });
  it.each([[250, 1200], [0, 1050]] as const)("Menu applica solo supplemento positivo con alternativo %s", (price, expected) => {
    const product = materializeSandwich(source(), inventory, catalog(price)); const id = option(product, "speciale");
    expect(mealIncludedDoughOptionId(product)).toBe(option(product, "classico"));
    expect(mealDoughOptions(product).find(item => item.optionId === id)?.priceCents).toBe(Math.max(0, price - 100));
    const selection = { stepId: "portata", productId: "panino", removedIngredientIds: [], notes: "", doughOptionId: id };
    expect(resolveMealComposition(parent(), [selection], [product])).toMatchObject({ valid: true, unitCents: expected, recipe: { ripieno: 2, sesamo: 1 } });
    expect(resolveMealComposition(parent(true), [{ ...selection, quantity: 2 }], [product])).toMatchObject({ valid: true, unitCents: 1000 + 2 * (expected - 1000), recipe: { ripieno: 4, sesamo: 2 } });
  });
  it("usa standard nei contenuti fissi e non accetta un pane rimosso o esaurito", () => {
    const config = catalog(); config.breads[1]!.available = false;
    const product = materializeSandwich(source(), inventory, config);
    const fixed = { ...parent(true), meal: { steps: [], included: [{ productId: "panino" }] } };
    expect(resolveMealComposition(fixed, [], [product])).toMatchObject({ valid: true, unitCents: 1000, recipe: { ripieno: 2, pane: 1 } });
    for (const id of [option(product, "speciale"), "rimosso"]) {
      expect(resolveMealComposition(parent(), [{ stepId: "portata", productId: "panino", removedIngredientIds: [], notes: "", doughOptionId: id }], [product]).valid).toBe(false);
    }
  });
  it("conserva il riferimento economico dello standard nascosto e richiede alternativa esplicita", () => {
    const product = materializeSandwich(source(), inventory, catalog());
    const standard = option(product, "classico"); const alternative = option(product, "speciale");
    product.options = product.options.filter(item => item.id !== standard);
    product.groups = product.groups?.map(group => ({ ...group, optionIds: group.optionIds.filter(id => id !== standard) }));
    product.sandwich = { ...product.sandwich!, mealIncludedDough: { optionId: standard, priceCents: 0 } };
    expect(mealIncludedDoughOptionId(product)).toBe(standard);
    expect(mealDoughOptions(product)).toEqual([{ optionId: alternative, name: "Speciale", priceCents: 150, available: true }]);
    const selection = { stepId: "portata", productId: "panino", removedIngredientIds: [], notes: "" };
    expect(resolveMealComposition(parent(), [selection], [product]).valid).toBe(false);
    expect(resolveMealComposition(parent(), [{ ...selection, doughOptionId: alternative }], [product])).toMatchObject({ valid: true, unitCents: 1200 });
  });
  it("pizza usa il formato standard solo per quantità, senza formato cliente", () => {
    const pizza: PizzaCatalog = { inventoryMode: "dough-format", defaults: { doughId: "classico", baseId: "", formatId: "tonda" },
      doughs: [{ id: "classico", name: "Classico", description: "", priceCents: 100, available: true, ingredients: {}, inventoryIngredientId: "pane" },
        { id: "speciale", name: "Speciale", description: "", priceCents: 250, available: true, ingredients: {}, inventoryIngredientId: "sesamo" }],
      formats: [{ id: "tonda", name: "Tonda", description: "", priceCents: 0, available: true, ingredients: {}, doughQuantity: 3 }], bases: [], toppings: [], tastes: [], formulas: [] };
    const result = materializeSandwich(source(), inventory, { mode: "pizza", breads: [] }, pizza);
    expect(result.groups?.filter(item => item.kind === "dough")).toHaveLength(1);
    expect(result.groups?.some(item => item.kind === "format")).toBe(false);
    expect(resolveMenuComposition(result, [{ optionId: option(result, "speciale"), quantity: 1 }])).toMatchObject({ valid: true, unitCents: 950, recipe: { ripieno: 2, sesamo: 3 } });
  });
});
