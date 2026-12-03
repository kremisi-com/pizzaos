import { describe, expect, it } from "vitest";
import { materializePizzaMenu, resolveMenuComposition, syncPizzaInventory, type IndividualIngredient, type MenuDraft } from "@pizzaos/domain";

const ingredients: IndividualIngredient[] = [
  { id: "farina", name: "Farina", stock: 100 },
  { id: "pomodoro", name: "Pomodoro", stock: 100 },
  { id: "olive", name: "Olive", stock: 100, extra: { enabled: true, priceCents: 150, dose: 2 } }
];

function fixture(): MenuDraft {
  const component = (id: string, recipe: Record<string, number>) => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients: recipe });
  return {
    id: "menu", name: "Menu prova", products: [],
    sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza"] }],
    pizzaCatalog: {
      doughs: [component("classico", { farina: 2 })], bases: [component("rossa", { pomodoro: 1 })], formats: [component("tonda", {})],
      toppings: [{ ...component("ricetta-olive", { olive: 3 }), category: "Ricetta" }], formulas: [],
      defaults: { doughId: "classico", baseId: "rossa", formatId: "tonda" }, inventoryExtras: false, customEnabled: false,
      tastes: [{ id: "pizza", name: "Pizza", description: "", priceCents: 900, available: true,
        standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda", doughIds: ["classico"], baseIds: ["rossa"], formatIds: ["tonda"],
        toppingIds: [], includedToppingIds: ["ricetta-olive"], customizations: {
          options: [{ id: "salsa", name: "Salsa piccante", priceCents: 70, ingredients: { olive: 1 }, removesIngredientIds: ["pomodoro"] }],
          groups: [{ id: "salse", name: "Salse", kind: "selection", min: 0, max: 2, allowRepeat: true, optionIds: ["salsa"] }]
        } }]
    }
  };
}

describe("extra correnti delle pizze", () => {
  it("eredita extra anche con custom e inventoryExtras disattivati senza modificare prodotti ordinari", () => {
    const draft = fixture();
    const ordinary = { id: "bevanda", name: "Bevanda", description: "", priceCents: 100, available: true, allergens: [], ingredients: {}, options: [] };
    draft.products.push(ordinary);
    const before = structuredClone(draft);
    const synced = syncPizzaInventory(draft, ingredients);
    expect(draft).toEqual(before);
    expect(synced.products.find(product => product.id === "bevanda")).toEqual(ordinary);
    const pizza = synced.products.find(product => product.id === "pizza")!;
    expect(pizza.options.find(option => option.pizza?.kind === "topping" && option.ingredients.olive === 2))
      .toMatchObject({ name: "Olive", priceCents: 150, ingredients: { olive: 2 } });
    expect(pizza.options.some(option => option.pizza?.kind === "topping" && option.ingredients.farina)).toBe(false);
    expect(pizza.options.find(option => option.id === "salsa")).toMatchObject({ name: "Salsa piccante", priceCents: 70 });
    expect(syncPizzaInventory(synced, ingredients)).toEqual(synced);
  });

  it("conserva la ricetta inclusa disabilitando un extra e ammette prezzo zero", () => {
    const free = syncPizzaInventory(fixture(), ingredients.map(ingredient => ingredient.id === "olive"
      ? { ...ingredient, extra: { enabled: true, priceCents: 0, dose: 2 } } : ingredient));
    expect(free.products.find(product => product.id === "pizza")!.options.some(option => option.pizza?.kind === "topping" && option.priceCents === 0 && option.ingredients.olive === 2)).toBe(true);
    const disabled = syncPizzaInventory(free, ingredients.map(ingredient => ingredient.extra
      ? { ...ingredient, extra: { ...ingredient.extra, enabled: false } } : ingredient));
    const pizza = materializePizzaMenu(disabled).products.find(product => product.id === "pizza")!;
    expect(resolveMenuComposition(pizza, pizza.pizza!.defaultSelections).recipe).toEqual({ farina: 2, pomodoro: 1, olive: 3 });
    expect(pizza.options.filter(option => option.pizza?.kind === "topping" && option.available !== false && option.ingredients.olive === 2)).toEqual([]);
  });
});
