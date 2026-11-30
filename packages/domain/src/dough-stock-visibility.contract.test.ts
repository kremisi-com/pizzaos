import { describe, expect, it } from "vitest";
import { materializePizzaMenu, resolveMenuComposition, type IndividualProduct, type MenuDraft, type MenuSelection } from "@pizzaos/domain";

const selections: MenuSelection[] = [
  { optionId: "dough", quantity: 1 },
  { optionId: "format", quantity: 1 },
];

function publicProduct(stockName = "Panetto integrale"): IndividualProduct {
  return {
    id: "pizza-magazzino", name: "Pizza magazzino", description: "",
    priceCents: 700, available: true, allergens: [], ingredients: {},
    baseIngredientIds: ["pomodoro-stock"],
    foodIngredients: [
      { id: "pomodoro-stock", name: "Pomodoro", food: { contains: [], mayContain: [] } },
      { id: "panetto-integrale", name: stockName, food: { contains: ["Glutine"], mayContain: ["Sesamo"] } },
    ],
    pizza: { kind: "taste", sourceId: "pizza-magazzino", inventoryMode: "dough-format", defaultSelections: [] },
    options: [
      { id: "dough", name: "Integrale", priceCents: 100, ingredients: {}, ingredientIds: ["panetto-integrale"], pizza: { kind: "dough", sourceId: "integrale" } },
      { id: "format", name: "Maxi", priceCents: 200, ingredients: {}, ingredientIds: [], pizza: { kind: "format", sourceId: "maxi" } },
    ],
    groups: [
      { id: "dough", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["dough"] },
      { id: "format", name: "Formato", kind: "format", min: 1, max: 1, optionIds: ["format"] },
    ],
  };
}

describe("dough stock public composition visibility contract", () => {
  it.each(["Panetto integrale", "Risorsa con nome arbitrario"])("hides the dough inventory ingredient %s without doses or name-based rules", (name) => {
    const product = publicProduct(name);
    const input = structuredClone(product);
    const result = resolveMenuComposition(product, selections);
    expect(result.valid).toBe(true);
    expect(result.unitCents).toBe(1000);
    expect(JSON.stringify(result.composition.ingredients)).toContain("Pomodoro");
    expect(JSON.stringify(result.composition.ingredients)).not.toContain(name);
    expect(result.composition.contains).toContain("Glutine");
    expect(result.composition.mayContain).toContain("Sesamo");
    expect(product).toEqual(input);
  });

  it("keeps ordinary dough recipe ingredients visible for an older composition without the new inventory model", () => {
    const current = publicProduct();
    const previous: IndividualProduct = { ...current, pizza: { kind: "taste", sourceId: "pizza-magazzino", defaultSelections: [] } };
    const result = resolveMenuComposition(previous, selections);
    expect(result.valid).toBe(true);
    expect(JSON.stringify(result.composition.ingredients)).toContain("Panetto integrale");
    expect(JSON.stringify(result.composition.ingredients)).toContain("Pomodoro");
    expect(result.composition.contains).toContain("Glutine");
  });

  it("preserves authoritative dough consumption and other ingredient quantities in the server composition", () => {
    const published = publicProduct();
    const server: IndividualProduct = {
      ...published,
      ingredients: { "pomodoro-stock": 1 },
      options: published.options?.map((option) => option.id === "dough"
        ? { ...option, ingredients: { "panetto-integrale": 1 } }
        : { ...option, pizza: { kind: "format", sourceId: "maxi", doughQuantity: 3 } }),
    };
    const result = resolveMenuComposition(server, selections);
    expect(result.valid).toBe(true);
    expect(result.recipe["panetto-integrale"]).toBe(3);
    expect(result.recipe["pomodoro-stock"]).toBe(1);
    expect(JSON.stringify(result.composition.ingredients)).not.toContain("Panetto integrale");
    expect(result.composition.contains).toContain("Glutine");
    expect(result.composition.mayContain).toContain("Sesamo");
  });

  it("materializes the explicit inventory model and preserves the authoritative recipe without mutating its draft", () => {
    const draft: MenuDraft = {
      id: "menu-impasti", name: "Menu impasti", products: [],
      sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza-magazzino"] }],
      pizzaCatalog: {
        inventoryMode: "dough-format",
        defaults: { doughId: "integrale", baseId: "", formatId: "maxi" },
        doughs: [{ id: "integrale", name: "Integrale", description: "", priceCents: 0, available: true, ingredients: {}, inventoryIngredientId: "panetto-integrale" }],
        formats: [{ id: "maxi", name: "Maxi", description: "", priceCents: 0, available: true, ingredients: {}, doughQuantity: 3 }],
        bases: [],
        toppings: [{ id: "pomodoro", name: "Pomodoro", description: "", priceCents: 0, available: true, category: "Ingredienti", ingredients: { "pomodoro-stock": 1 } }],
        tastes: [{
          id: "pizza-magazzino", name: "Pizza magazzino", description: "", priceCents: 700, available: true,
          standardDoughId: "integrale", standardBaseId: "", standardFormatId: "maxi",
          doughIds: ["integrale"], baseIds: [], formatIds: ["maxi"], toppingIds: [], includedToppingIds: ["pomodoro"],
        }],
        formulas: [],
      },
    };
    const original = structuredClone(draft);
    const materialized = materializePizzaMenu(draft);
    const pizza = materialized.products.find((item) => item.id === "pizza-magazzino");
    expect(pizza?.pizza?.inventoryMode).toBe("dough-format");
    if (!pizza?.pizza) throw new Error("The public materialization did not produce the pizza identity");
    const result = resolveMenuComposition(pizza, pizza.pizza.defaultSelections);
    expect(result.valid).toBe(true);
    expect(result.recipe["panetto-integrale"]).toBe(3);
    expect(result.recipe["pomodoro-stock"]).toBe(1);
    expect(draft).toEqual(original);
  });
});
