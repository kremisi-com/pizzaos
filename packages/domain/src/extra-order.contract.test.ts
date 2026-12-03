import { describe, expect, it } from "vitest";
import { emptyPizzaCatalog, materializePizzaMenu, materializeSandwich, resolveMenuComposition, syncPizzaInventory,
  type IndividualIngredient, type IndividualProduct, type MenuDraft } from "@pizzaos/domain";

function ingredients(): IndividualIngredient[] {
  return [
    { id: "z", name: "Zucchine", stock: 10, extra: { enabled: true, priceCents: 90, dose: 2 } },
    { id: "olive", name: "Olive", stock: 10, extra: { enabled: true, priceCents: 120, dose: 3, order: 0 } },
    { id: "mozzarella", name: "Mozzarella", stock: 10, extra: { enabled: true, priceCents: 150, dose: 4, order: 0 } },
    { id: "a", name: "Aglio", stock: 10, extra: { enabled: true, priceCents: 40, dose: 1 } },
  ];
}
function sandwich(): IndividualProduct {
  return { id: "panino", productType: "sandwich", name: "Panino", description: "", priceCents: 600, available: true,
    ingredients: { pane: 1 }, allergens: [], options: [] };
}
function draft(): MenuDraft {
  const catalog = emptyPizzaCatalog();
  catalog.inventoryExtras = true;
  const component = { name: "Standard", description: "", priceCents: 0, available: true, ingredients: {} };
  catalog.doughs = [{ ...component, id: "dough" }];
  catalog.bases = [{ ...component, id: "base" }];
  catalog.formats = [{ ...component, id: "format" }];
  catalog.tastes = [{ id: "pizza", name: "Pizza", description: "", priceCents: 600, available: true,
    standardDoughId: "dough", standardBaseId: "base", standardFormatId: "format", doughIds: ["dough"], baseIds: ["base"],
    formatIds: ["format"], toppingIds: [], includedToppingIds: [] }];
  return { id: "menu", name: "Menu", products: [], sections: [], pizzaCatalog: catalog };
}
function extraIngredients(product: IndividualProduct): string[] {
  return product.groups!.find(group => group.kind === "extras")!.optionIds.map(id =>
    Object.keys(product.options.find(option => option.id === id)!.ingredients)[0]);
}

describe("ordine extra comune: contratto pubblico", () => {
  it("conserva gli ID extra con ingredienti oltre 90 caratteri nelle proiezioni live dalla stessa bozza", () => {
    const source = draft();
    const snapshot = structuredClone(source);
    const inventory: IndividualIngredient[] = [
      { id: `olive-${"a".repeat(95)}`, name: "Olive", stock: 10, extra: { enabled: true, priceCents: 120, dose: 3, order: 0 } },
      { id: `mozzarella-${"b".repeat(95)}`, name: "Mozzarella", stock: 10, extra: { enabled: true, priceCents: 150, dose: 4, order: 1 } },
    ];
    const project = (items: IndividualIngredient[]) => materializePizzaMenu(syncPizzaInventory(source, items))
      .products.find(product => product.id === "pizza")!;
    const original = project(inventory);
    const changed = structuredClone(inventory);
    changed[0].extra!.order = 1;
    changed[1].extra!.order = 0;
    const reordered = project(changed);
    expect(source).toEqual(snapshot);
    expect(source.pizzaCatalog!.toppings).toEqual([]);
    expect(extraIngredients(reordered)).toEqual([inventory[1].id, inventory[0].id]);
    const identityByIngredient = (product: IndividualProduct) => Object.fromEntries(
      product.groups!.find(group => group.kind === "extras")!.optionIds.map(id => [
        Object.keys(product.options.find(option => option.id === id)!.ingredients)[0], id,
      ]),
    );
    expect(identityByIngredient(reordered)).toEqual(identityByIngredient(original));
    const selectedId = identityByIngredient(original)[inventory[0].id];
    const selections = [...original.pizza!.defaultSelections, { optionId: selectedId, quantity: 1 }];
    expect(resolveMenuComposition(reordered, selections)).toEqual(resolveMenuComposition(original, selections));
  });

  it.each(["pizza", "sandwich"] as const)("ordina %s per posizione e ID stabile, conservando identità e composizione", kind => {
    const inventory = ingredients();
    const source = draft();
    const project = (items: IndividualIngredient[]) => kind === "pizza"
      ? materializePizzaMenu(syncPizzaInventory(source, items)).products.find(product => product.id === "pizza")!
      : materializeSandwich(sandwich(), items);
    const original = project(inventory);
    expect(extraIngredients(original)).toEqual(["mozzarella", "olive", "a", "z"]);
    expect(extraIngredients(project([...inventory].reverse()))).toEqual(["mozzarella", "olive", "a", "z"]);
    const changed = structuredClone(inventory);
    changed[0].extra!.order = 0;
    changed[1].extra!.order = 1;
    changed[2].extra!.order = 2;
    const reordered = project(changed);
    expect(extraIngredients(reordered)).toEqual(["z", "olive", "mozzarella", "a"]);
    expect([...reordered.options].sort((a, b) => a.id.localeCompare(b.id)))
      .toEqual([...original.options].sort((a, b) => a.id.localeCompare(b.id)));
    expect(reordered.ingredients).toEqual(original.ingredients);
    const extra = original.options.find(option => Object.hasOwn(option.ingredients, "olive"))!;
    const selections = [...(original.pizza?.defaultSelections ?? []), { optionId: extra.id, quantity: 1 }];
    expect(resolveMenuComposition(reordered, selections)).toEqual(resolveMenuComposition(original, selections));
  });
});
