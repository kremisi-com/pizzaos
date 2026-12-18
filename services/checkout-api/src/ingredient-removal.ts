import { createHash } from "node:crypto";
import type { IngredientPreparation, IngredientRemovalPlan, IngredientRemovalTarget, IndividualProduct, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { storeConfigurationVersion } from "./store-configuration-version";

type Recipe = Record<string, number | null>;
interface Target {
  view: IngredientRemovalTarget;
  apply(replacementId: string | null): void;
}

type ConvertDose = (value: number, replacement: string, dough?: boolean) => number | null;

function replaceIds(ids: string[] | undefined, ingredientId: string, replacementId: string | null) {
  return ids && [...new Set(ids.flatMap(id => id !== ingredientId ? [id] : replacementId === null ? [] : [replacementId]))];
}

function replacePreparation(target: { ingredientPreparation?: Record<string, IngredientPreparation> }, ingredientId: string, replacementId: string | null): void {
  const preparation = target.ingredientPreparation;
  if (!preparation || !Object.hasOwn(preparation, ingredientId)) return;
  const previous = preparation[ingredientId];
  delete preparation[ingredientId];
  if (replacementId !== null && !Object.hasOwn(preparation, replacementId)) preparation[replacementId] = previous;
}

/** Enumerate source records, never generated pizza projections twice. Mutations affect only the supplied detached menus. */
function menuTargets(menu: MenuDraft, published: boolean, ingredientId: string, convert: ConvertDose): Target[] {
  function replaceRecipe(recipe: Recipe, ingredientId: string, replacementId: string | null) {
    if (!Object.hasOwn(recipe, ingredientId)) return;
    const quantity = recipe[ingredientId];
    delete recipe[ingredientId];
    if (replacementId !== null && !Object.hasOwn(recipe, replacementId)) recipe[replacementId] = quantity === null ? null : convert(quantity, replacementId);
  }

  const targets: Target[] = [];
  function add(kind: string, id: string, name: string, productNames: string[], replacementOnly: boolean, apply: Target["apply"]) {
    targets.push({ view: { id: createHash("sha256").update(JSON.stringify([published, menu.id, kind, id])).digest("hex"), menuId: menu.id, menuName: menu.name,
      published, name, productNames, replacementOnly }, apply });
  }
  function productRecipes(product: IndividualProduct): Recipe[] {
    return [product.ingredients, ...product.options.filter(option => !option.sandwich).map(option => option.ingredients), ...(product.pizzaRecipeSources ?? []).map(source => source.ingredients)];
  }
  const catalog = menu.pizzaCatalog;
  const projectedIds = new Set(catalog ? [...catalog.tastes, ...catalog.formulas].map(entry => entry.id) : []);
  for (const product of menu.products.filter(product => !projectedIds.has(product.id))) {
    const recipes = productRecipes(product);
    if (!recipes.some(recipe => Object.hasOwn(recipe, ingredientId)) && !product.options.some(option => option.removesIngredientIds?.includes(ingredientId))) continue;
    add("product", product.id, product.name, [product.name], false, replacementId => {
      replacePreparation(product, ingredientId, replacementId);
      recipes.forEach(recipe => replaceRecipe(recipe, ingredientId, replacementId));
      for (const option of product.options) {
        if (option.removesIngredientIds) option.removesIngredientIds = replaceIds(option.removesIngredientIds, ingredientId, replacementId);
        if (option.ingredientIds) option.ingredientIds = replaceIds(option.ingredientIds, ingredientId, replacementId);
      }
      if (product.baseIngredientIds) product.baseIngredientIds = replaceIds(product.baseIngredientIds, ingredientId, replacementId);
      if (product.foodIngredients) product.foodIngredients = product.foodIngredients.filter(item => item.id !== ingredientId);
    });
  }
  for (const bread of menu.sandwichBreadCatalog?.breads ?? []) {
    if (bread.inventoryIngredientId !== ingredientId) continue;
    add("sandwich-bread", bread.id, bread.name, menu.products.filter(product => product.productType === "sandwich").map(product => product.name), true,
      replacementId => { if (replacementId !== null) {
        bread.inventoryIngredientId = replacementId;
        if (bread.dose !== null) bread.dose = convert(bread.dose ?? 1, replacementId);
      } });
  }
  if (!catalog) return targets;
  const entries = [...catalog.tastes, ...catalog.formulas];
  const originalToppings = new Map(catalog.toppings.map(item => [item.id, { ...item.ingredients }]));
  for (const [kind, components] of [["dough", catalog.doughs], ["base", catalog.bases], ["format", catalog.formats], ["topping", catalog.toppings]] as const) {
    for (const component of components) {
      if (!Object.hasOwn(component.ingredients, ingredientId) && component.inventoryIngredientId !== ingredientId) continue;
      const warehouseExtra = kind === "topping" && component.inventoryIngredientId === ingredientId;
      const users = entries.filter(entry => kind === "dough" ? entry.doughIds.includes(component.id)
        : kind === "base" ? entry.baseIds.includes(component.id) : kind === "format" ? entry.formatIds.includes(component.id)
        : entry.includedToppingIds?.includes(component.id) || !warehouseExtra && entry.toppingIds.includes(component.id));
      // The warehouse offer disappears with the ingredient; only included recipes need a decision.
      if (warehouseExtra && !users.length) continue;
      add(kind, component.id, component.name, [...new Set(users.map(entry => entry.name))],
        kind === "dough" && catalog.inventoryMode === "dough-format", replacementId => {
          for (const entry of users) replacePreparation(entry, ingredientId, replacementId);
          replaceRecipe(component.ingredients, ingredientId, replacementId);
          if (component.inventoryIngredientId === ingredientId) {
            if (kind === "dough" && replacementId !== null) {
              component.inventoryIngredientId = replacementId;
              for (const format of catalog.formats) {
                const doses = format.doughQuantities ?? {};
                const dose = Object.hasOwn(doses, ingredientId) ? doses[ingredientId] : format.doughQuantity;
                if (dose !== undefined && !Object.hasOwn(doses, replacementId)) {
                  const converted = dose === null ? null : convert(dose, replacementId, true);
                  if (converted !== format.doughQuantity) format.doughQuantities = { ...doses, [replacementId]: converted };
                }
              }
            }
            // Included recipes retain their commercial identity; offered extras are rebuilt from remaining stock.
            else {
              delete component.inventoryIngredientId;
              delete component.food;
            }
          }
          if (kind === "topping" && replacementId !== null && !Object.hasOwn(originalToppings.get(component.id) ?? {}, replacementId)) {
            // A pizza can already contain the substitute through another included component.
            // Keep that quantity, while retaining the shared replacement for pizzas without it.
            const existing = users.filter(entry => entry.includedToppingIds?.includes(component.id)
              && entry.includedToppingIds.some(id => id !== component.id && Object.hasOwn(originalToppings.get(id) ?? {}, replacementId)));
            if (existing.length) {
              const recipe = { ...component.ingredients };
              delete recipe[replacementId];
              let retainedId: string | undefined;
              if (Object.keys(recipe).length) {
                const stem = `recipe:${createHash("sha256").update(JSON.stringify([menu.id, component.id, ingredientId, replacementId])).digest("hex")}`;
                retainedId = stem;
                let suffix = 0;
                while (catalog.toppings.some(item => item.id === retainedId)) retainedId = `${stem}:${++suffix}`;
                const retained = { ...component, id: retainedId, category: "category" in component ? String(component.category) : "", ingredients: recipe };
                delete retained.inventoryIngredientId;
                catalog.toppings.push(retained);
              }
              for (const entry of existing) entry.includedToppingIds = entry.includedToppingIds?.flatMap(id =>
                id !== component.id ? [id] : retainedId ? [retainedId] : []);
            }
          }
        });
    }
  }
  for (const taste of catalog.tastes) {
    const options = taste.customizations?.options ?? [];
    if (!options.some(option => Object.hasOwn(option.ingredients, ingredientId) || option.removesIngredientIds?.includes(ingredientId))) continue;
    add("customizations", taste.id, taste.name, [taste.name], false, replacementId => {
      for (const option of options) {
        replaceRecipe(option.ingredients, ingredientId, replacementId);
        if (option.removesIngredientIds) option.removesIngredientIds = replaceIds(option.removesIngredientIds, ingredientId, replacementId);
      }
    });
  }
  return targets;
}

export function ingredientRemovalSources(workspace: MenuWorkspace, ingredientId: string, convert: ConvertDose = value => value) {
  const menus = structuredClone([workspace.published, ...workspace.drafts]);
  const targets = menus.flatMap((menu, index) => menuTargets(menu, index === 0, ingredientId, convert));
  return { menus, targets };
}

/** Remove automatically offered extras that have no included recipe to resolve. */
export function removeIngredientOffers(menu: MenuDraft, ingredientId: string): void {
  for (const product of menu.products) if (product.ingredientPreparation) delete product.ingredientPreparation[ingredientId];
  const catalog = menu.pizzaCatalog;
  if (!catalog) return;
  const entries = [...catalog.tastes, ...catalog.formulas];
  for (const format of catalog.formats) if (format.doughQuantities) delete format.doughQuantities[ingredientId];
  for (const entry of entries) if (entry.ingredientPreparation) delete entry.ingredientPreparation[ingredientId];
  const included = new Set(entries.flatMap(entry => entry.includedToppingIds ?? []));
  const removed = new Set(catalog.toppings.filter(item => item.inventoryIngredientId === ingredientId && !included.has(item.id)).map(item => item.id));
  catalog.toppings = catalog.toppings.filter(item => !removed.has(item.id));
  for (const entry of entries) entry.toppingIds = entry.toppingIds.filter(id => !removed.has(id));
}

export function ingredientRemovalPlan(store: IndividualStore, workspace: MenuWorkspace, ingredientId: string): IngredientRemovalPlan | undefined {
  const ingredient = store.ingredients.find(item => item.id === ingredientId);
  if (!ingredient) return undefined;
  return {
    revision: createHash("sha256").update(JSON.stringify([storeConfigurationVersion(store), workspace])).digest("hex"),
    ingredient: structuredClone(ingredient), replacements: structuredClone(store.ingredients.filter(item => item.id !== ingredientId)),
    targets: ingredientRemovalSources(workspace, ingredientId).targets.map(target => target.view)
  };
}
