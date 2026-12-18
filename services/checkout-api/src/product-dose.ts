import { isQuantity, type IndividualIngredient, type IndividualProduct, type IndividualStore } from "@pizzaos/domain";

type Recipe = IndividualProduct["ingredients"];

/** Count each published use once. Generated offers repeat across products, so count the warehouse extra once. */
export function inventoryWithDoses(store: IndividualStore): IndividualIngredient[] {
  if (store.ingredients.every(item => item.productDose !== undefined)) return store.ingredients;
  const counts = new Map<string, Map<number, number>>();
  function observe(recipe: Recipe) {
    for (const [id, value] of Object.entries(recipe)) {
      if (!isQuantity(value) || !value) continue;
      const doses = counts.get(id) ?? new Map<number, number>();
      doses.set(value, (doses.get(value) ?? 0) + 1);
      counts.set(id, doses);
    }
  }
  for (const product of store.products) {
    if (product.pizzaRecipeSources) product.pizzaRecipeSources.forEach(source => observe(source.ingredients));
    else observe(product.ingredients);
    for (const option of product.options) {
      if (option.pizza?.kind === "dough" && product.pizza?.inventoryMode === "dough-format"
        || option.pizza?.kind === "topping" || option.sandwich
        || product.productType === "sandwich" && product.groups?.some(group => group.kind === "extras" && group.optionIds.includes(option.id))) continue;
      observe(option.ingredients);
    }
  }
  for (const bread of store.menu?.sandwichBreadCatalog?.breads ?? []) {
    if (bread.inventoryIngredientId) observe({ [bread.inventoryIngredientId]: bread.dose === undefined ? 1 : bread.dose });
  }
  return store.ingredients.map(item => {
    if (item.productDose !== undefined) return item;
    if (item.extra?.enabled) observe({ [item.id]: item.extra.dose });
    const doses = counts.get(item.id);
    const productDose = doses ? [...doses].sort((a, b) => b[1] - a[1])[0][0] : null;
    return productDose === null ? item : { ...item, productDose };
  });
}

/** Apply before option selection, removals and multiplication by line quantity. */
export function withProductDoses(store: IndividualStore, products: IndividualProduct[]): IndividualProduct[] {
  const doses = new Map(inventoryWithDoses(store).map(item => [item.id, item.productDose ?? null]));
  const recipe = (source: Recipe): Recipe => Object.fromEntries(Object.keys(source).map(id => [id, doses.get(id) ?? null]));
  return products.map(product => ({
    ...product, ingredients: recipe(product.ingredients),
    ...(product.pizzaRecipeSources ? { pizzaRecipeSources: product.pizzaRecipeSources.map(source => ({
      ...source, ingredients: recipe(source.ingredients)
    })) } : {}),
    options: product.options.map(option => option.pizza?.kind === "dough" && product.pizza?.inventoryMode === "dough-format"
      || option.sandwich && store.menu?.sandwichBreadCatalog?.mode === "pizza"
      ? option : { ...option, ingredients: recipe(option.ingredients) })
  }));
}
