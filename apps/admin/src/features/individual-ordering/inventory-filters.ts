import { materializePizzaMenu, menuAllergenKey, type IndividualIngredient, type IndividualStore } from "@pizzaos/domain";

export interface InventoryFilters {
  query: string;
  usage: string;
  allergen: string;
  stock: string;
  extra: string;
  duplicates: boolean;
}

export const initialInventoryFilters: InventoryFilters = {
  query: "", usage: "all", allergen: "all", stock: "all", extra: "all", duplicates: false
};

function normalizedName(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("it-IT").trim().replace(/\s+/g, " ");
}

/** Use published recipes, including permitted choices and products nested in Menu/Box. */
export function inventoryUsage(store: IndividualStore): Map<string, Map<string, string>> {
  const products = store.menu ? materializePizzaMenu({ ...store.menu, products: store.products }).products : store.products;
  const byId = new Map(products.map(product => [product.id, product]));
  const usage = new Map<string, Map<string, string>>();
  const visited = new Set<string>();
  function visit(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    const product = byId.get(id);
    if (!product) return;
    const ids = new Set([
      ...Object.keys(product.ingredients), ...(product.baseIngredientIds ?? []),
      ...product.options.flatMap(option => [...Object.keys(option.ingredients), ...(option.ingredientIds ?? [])]),
      ...(product.pizzaRecipeSources ?? []).flatMap(source => Object.keys(source.ingredients)),
      ...(product.pizza?.includedToppings ?? []).flatMap(source => source.ingredientIds)
    ]);
    for (const ingredientId of ids) {
      const names = usage.get(ingredientId) ?? new Map<string, string>();
      names.set(product.id, product.name);
      usage.set(ingredientId, names);
    }
    for (const included of product.meal?.included ?? []) visit(included.productId);
    for (const step of product.meal?.steps ?? []) for (const choice of step.alternatives) visit(choice.productId);
  }
  const roots = store.menu ? store.menu.sections.flatMap(section => section.productIds) : products.map(product => product.id);
  roots.forEach(visit);
  return usage;
}

export function duplicateIngredientIds(ingredients: readonly IndividualIngredient[]): Set<string> {
  const names = new Map<string, string[]>();
  for (const ingredient of ingredients) {
    const name = normalizedName(ingredient.name);
    if (name) names.set(name, [...(names.get(name) ?? []), ingredient.id]);
  }
  return new Set([...names.values()].filter(ids => ids.length > 1).flat());
}

export function matchesInventoryFilters(ingredient: IndividualIngredient, filters: InventoryFilters,
  usage: Map<string, Map<string, string>>, duplicates: Set<string>): boolean {
  if (!normalizedName(ingredient.name).includes(normalizedName(filters.query))) return false;
  if (filters.usage === "used" && !usage.has(ingredient.id) || filters.usage === "unused" && usage.has(ingredient.id)) return false;
  const contains = ingredient.food?.contains ?? [];
  const mayContain = ingredient.food?.mayContain ?? [];
  if (filters.allergen === "empty" && (contains.length > 0 || mayContain.length > 0)) return false;
  if (filters.allergen.startsWith("contains:") && !contains.some(value => menuAllergenKey(value) === filters.allergen.slice(9))) return false;
  if (filters.allergen.startsWith("may:") && !mayContain.some(value => menuAllergenKey(value) === filters.allergen.slice(4))) return false;
  if (filters.stock === "out" && ingredient.stock !== 0 || filters.stock === "available" && !(ingredient.stock !== null && ingredient.stock > 0)
    || filters.stock === "untracked" && ingredient.stock !== null) return false;
  if (filters.extra === "enabled" && !ingredient.extra?.enabled || filters.extra === "disabled" && ingredient.extra?.enabled) return false;
  if (filters.extra === "incomplete" && (!ingredient.extra?.enabled || ingredient.extra.priceCents !== null && ingredient.extra.dose !== null)) return false;
  return !filters.duplicates || duplicates.has(ingredient.id);
}
