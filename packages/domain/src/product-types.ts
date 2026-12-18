import { isQuantity, addQuantity } from "./measure";
import type { PizzaCatalog } from "./pizza-types";
import type { SandwichBreadCatalog } from "./sandwich-types";
import type { IndividualIngredient, IndividualProduct } from "./individual-ordering";
import { compareInventoryExtras } from "./inventory-extra-order";
import { menuAllergenKey, type MenuComposition, type MenuOptionGroup, type MenuSelection } from "./menu-ordering";
import { resolveMenuComposition, type ResolvedMenuComposition } from "./menu-composition";

import type { MealSelection, MealStep, ProductType } from "./product-type-contracts";
export type { MealSelection, MealStep, ProductType } from "./product-type-contracts";

/** Read explicit behavior, with structural interpretation of saved catalogs. */
export function productType(product: IndividualProduct): ProductType {
  return product.productType ?? (product.pizza ? "pizza" : product.groups?.some(group => group.kind === "selection") ? "box" : "product");
}

/** Menu and Box share catalog references, recipe resolution and fixed-price adjustments. */
export function isCatalogBundle(product: IndividualProduct): boolean {
  return ["meal", "box"].includes(productType(product));
}

/** Catalog compositions cannot nest or include a custom pizza formula. */
export function isCatalogAlternative(product: IndividualProduct): boolean {
  return ["pizza", "sandwich", "product"].includes(productType(product)) && product.pizza?.kind !== "formula";
}

/** Menu always requires one choice; Box rules default to that same cardinality. */
export function catalogStepRules(product: IndividualProduct, step: MealStep) {
  return productType(product) === "meal" ? { min: 1, max: 1, allowRepeat: false }
    : { min: step.min ?? 1, max: step.max ?? 1, allowRepeat: step.allowRepeat ?? false };
}

function optionId(kind: string, ingredientId: string): string {
  if (ingredientId.length <= 72) return `sandwich:${kind}:${ingredientId}`;
  // Stable across warehouse reordering and additions, including long external IDs.
  let first = 2166136261;
  let second = 5381;
  for (const character of ingredientId) {
    first = Math.imul(first ^ character.charCodeAt(0), 16777619);
    second = Math.imul(second, 33) ^ character.charCodeAt(0);
  }
  return `sandwich:${kind}:${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;
}

/** Generate sandwich fillings, extras and optional menu-wide bread choices without pizza identity. */
export function materializeSandwich(product: IndividualProduct, ingredients: readonly IndividualIngredient[], catalog?: SandwichBreadCatalog, pizzaCatalog?: PizzaCatalog): IndividualProduct {
  if (productType(product) !== "sandwich") return product;
  const inventory = new Map(ingredients.map(item => [item.id, item]));
  const removals = Object.keys(product.ingredients).map(id => ({
    id: optionId("remove", id), name: `Senza ${inventory.get(id)?.name ?? id}`, priceCents: 0,
    ingredients: {}, removesIngredientIds: [id]
  }));
  const extras = ingredients.filter(item => item.extra?.enabled).sort(compareInventoryExtras).map(item => ({
    id: optionId("extra", item.id), name: item.name, priceCents: item.extra?.priceCents ?? 0,
    ingredients: { [item.id]: item.productDose === undefined ? item.extra?.dose ?? null : item.productDose },
    ...(item.food ? { food: structuredClone(item.food) } : {}), available: item.stock !== 0
  }));
  const active = catalog && catalog.mode !== "none";
  const standardId = catalog?.mode === "pizza" ? pizzaCatalog?.defaults?.doughId : catalog?.standardBreadId;
  const source = catalog?.mode === "pizza" ? pizzaCatalog?.doughs ?? [] : catalog?.breads ?? [];
  const standard = source.find(item => item.id === standardId);
  const format = pizzaCatalog?.formats.find(item => item.id === pizzaCatalog.defaults?.formatId);
  const breads = active ? source.map(item => {
    const ingredient = inventory.get(item.inventoryIngredientId ?? "");
    const dose = catalog?.mode !== "pizza" ? (ingredient?.productDose !== undefined ? ingredient.productDose : "dose" in item && item.dose !== undefined ? item.dose : 1) : ingredient && format?.doughQuantities && Object.hasOwn(format.doughQuantities, ingredient.id)
      ? format.doughQuantities[ingredient.id] : format?.doughQuantity ?? null;
    return { id: optionId(`bread:${catalog?.mode}`, item.id), name: item.name, ...(item.description ? { description: item.description } : {}),
      priceCents: item.priceCents - (standard?.priceCents ?? 0), available: item.available && Boolean(ingredient),
      ingredients: ingredient ? { [ingredient.id]: dose } : {}, sandwich: { sourceId: item.id },
      ...(ingredient?.food ? { food: structuredClone(ingredient.food) } : {}) };
  }) : [];
  const defaultBread = breads.find(item => item.sandwich.sourceId === standardId);
  const groups: MenuOptionGroup[] = [
      ...(active ? [{ id: "sandwich-bread", name: "Impasto", kind: "dough" as const, min: 1, max: 1, optionIds: breads.map(item => item.id) }] : []),
      { id: "sandwich-ingredients", name: "Ingredienti", kind: "ingredients", min: 0, max: removals.length,
        optionIds: removals.map(item => item.id) },
      { id: "sandwich-extras", name: "Extra", kind: "extras", min: 0, max: extras.length, allowRepeat: false,
        optionIds: extras.map(item => item.id) }
    ];
  const sandwich = { ...product };
  delete sandwich.pizza;
  delete sandwich.pizzaRecipeSources;
  delete sandwich.sandwich;
  return { ...sandwich, productType: "sandwich",
    ...(active ? { sandwich: { defaultSelections: defaultBread ? [{ optionId: defaultBread.id, quantity: 1 }] : [] } } : {}),
    options: [...breads, ...removals, ...extras], groups: groups.filter(group => group.kind === "dough" || group.optionIds.length > 0) };
}

/** Automatic included recipe choices in a meal; never replace an unavailable recommendation. */
export function mealDefaultSelections(product: IndividualProduct): MenuSelection[] {
  if (productType(product) === "sandwich") return product.sandwich?.defaultSelections.map(item => ({ ...item })) ?? [];
  if (productType(product) !== "pizza" || !product.pizza) return [];
  const recommendation = product.pizza.recommendedDoughOptionId;
  const choices = product.pizza.defaultSelections.filter(choice => {
    const kind = product.options.find(option => option.id === choice.optionId)?.pizza?.kind;
    return !recommendation || kind !== "dough";
  }).map(choice => ({ ...choice }));
  if (recommendation) choices.push({ optionId: recommendation, quantity: 1 });
  return choices;
}

/** Included recommendation or standard, even when it is currently unavailable. */
export function mealIncludedDoughOptionId(product: IndividualProduct): string | undefined {
  if (productType(product) === "sandwich") return product.sandwich?.mealIncludedDough?.optionId
    ?? product.sandwich?.defaultSelections.find(item => product.options.some(option => option.id === item.optionId && option.sandwich))?.optionId;
  if (productType(product) !== "pizza") return undefined;
  if (product.pizza?.mealIncludedDough) return product.pizza.mealIncludedDough.optionId;
  return mealDefaultSelections(product).find(choice =>
    choice.optionId === product.pizza?.recommendedDoughOptionId
    || product.options.find(option => option.id === choice.optionId)?.pizza?.kind === "dough")?.optionId;
}

/** Allowed pizza doughs and sandwich breads, priced relative to the included dough, without discounts. */
export function mealDoughOptions(product: IndividualProduct): { optionId: string; name: string; priceCents: number; available: boolean }[] {
  if (!["pizza", "sandwich"].includes(productType(product))) return [];
  const allowed = new Set(product.groups?.filter(group => group.kind === "dough").flatMap(group => group.optionIds));
  const included = product.options.find(option => option.id === mealIncludedDoughOptionId(product)
    && (option.pizza?.kind === "dough" || option.sandwich) && allowed.has(option.id));
  const includedPrice = product.sandwich?.mealIncludedDough?.priceCents ?? product.pizza?.mealIncludedDough?.priceCents ?? included?.priceCents;
  if (includedPrice === undefined || !Number.isSafeInteger(includedPrice)) return [];
  return product.options.filter(option => (option.pizza?.kind === "dough" || option.sandwich) && allowed.has(option.id)).map(option => {
    const priceCents = Math.max(0, option.priceCents - includedPrice);
    return { optionId: option.id, name: option.name, priceCents,
      available: option.available !== false && Number.isSafeInteger(option.priceCents) && Number.isSafeInteger(priceCents) };
  });
}

/** Test potential dough choices without replacing the customer's saved selection. */
export function mealChoiceAvailable(product: IndividualProduct, selection: MealSelection, products: readonly IndividualProduct[]): boolean {
  const step = product.meal?.steps.find(item => item.id === selection.stepId);
  if (!step) return false;
  const single = { ...product, priceCents: 0, meal: { steps: [{ ...step, min: 1, max: 1, allowRepeat: false,
    alternatives: step.alternatives.map(item => ({ ...item, priceCents: 0 })) }] } };
  const choice = { ...selection, quantity: 1 };
  if (resolveMealComposition(single, [choice], products).valid) return true;
  const child = products.find(item => item.id === selection.productId);
  return Boolean(child && mealDoughOptions(child).some(option => option.available
    && resolveMealComposition(single, [{ ...choice, doughOptionId: option.optionId }], products).valid));
}

/** Ingredients the customer may remove; dough and format components are not included. */
export function mealRemovableIngredientIds(product: IndividualProduct): string[] {
  if (!["pizza", "sandwich"].includes(productType(product))) return [];
  return [...new Set(product.pizzaRecipeSources?.flatMap(source => Object.keys(source.ingredients))
    ?? product.pizza?.includedToppings?.flatMap(source => source.ingredientIds)
    ?? product.baseIngredientIds ?? Object.keys(product.ingredients))];
}

function mealChild(product: IndividualProduct, removed: Set<string>): IndividualProduct {
  const filterRecipe = (recipe: Record<string, number | null>) => Object.fromEntries(Object.entries(recipe).filter(([id]) => !removed.has(id)));
  const dimensions = new Set(["dough", "base", "format"]);
  const ordinary = productType(product) === "product";
  return { ...product, priceCents: 0, allergens: ordinary ? product.allergens : [], food: ordinary ? product.food : undefined, extraOffer: undefined,
    ingredients: filterRecipe(product.ingredients),
    ...(product.baseIngredientIds ? { baseIngredientIds: product.baseIngredientIds.filter(id => !removed.has(id)) } : {}),
    ...(product.pizzaRecipeSources ? { pizzaRecipeSources: product.pizzaRecipeSources.map(source => ({ ...source, ingredients: filterRecipe(source.ingredients) })) } : {}),
    ...(product.pizza ? { pizza: { ...product.pizza, ...(product.pizza.includedToppings !== undefined ? {
      includedToppings: product.pizza.includedToppings.map(source => {
        const filtered = { ...source, ingredientIds: source.ingredientIds.filter(id => !removed.has(id)),
          // An entirely removed topping does not prevent the remaining recipe from being ordered.
          ...(source.ingredientIds.every(id => removed.has(id)) ? { available: true } : {}) };
        delete filtered.food;
        return filtered;
      })
    } : {}) } } : {}),
    options: product.options.filter(option => option.sandwich || option.pizza && dimensions.has(option.pizza.kind)).map(option => ({ ...option,
      priceCents: option.sandwich || option.pizza?.kind === "dough" ? mealDoughOptions(product).find(dough => dough.optionId === option.id)?.priceCents ?? 0 : 0 })),
    groups: ordinary ? undefined : (product.groups ?? []).filter(group => dimensions.has(group.kind)) };
}

/** Resolve Menu and Box from catalog products, at the parent's fixed price plus per-unit adjustments. */
export function resolveMealComposition(product: IndividualProduct, selections: readonly MealSelection[], products: readonly IndividualProduct[]): ResolvedMenuComposition {
  const steps = product.meal?.steps ?? [];
  const included = product.meal?.included ?? [];
  const children = new Map(products.map(child => [child.id, child]));
  const recipe: Record<string, number | null> = {};
  const mealSteps: NonNullable<MenuComposition["mealSteps"]> = [];
  const contains = new Map<string, string>();
  const mayContain = new Map<string, string>();
  const names = new Set<string>();
  const box = productType(product) === "box";
  let valid = isCatalogBundle(product) && product.available !== false && Boolean(product.meal)
    && (steps.length > 0 || box && included.length > 0) && steps.length <= 30 && included.length <= 100 && selections.length <= 100
    && Object.keys(product.ingredients).length === 0 && product.options.length === 0 && !product.groups?.length && !product.extraOffer
    && (box || included.length === 0);
  let foodComplete = true;
  if (!Number.isSafeInteger(product.priceCents)) valid = false;
  let exactCents = Number.isSafeInteger(product.priceCents) ? BigInt(product.priceCents) : 0n;
  const key = (choice: MealSelection) => JSON.stringify([choice.stepId, choice.productId]);
  if (new Set(steps.map(step => step.id)).size !== steps.length
    || new Set(included.map(item => item.productId)).size !== included.length
    || new Set(selections.map(key)).size !== selections.length
    || selections.some(choice => !steps.some(step => step.id === choice.stepId))) valid = false;

  function resolveChoice(stepId: string, name: string, choice: MealSelection, priceCents: number) {
    const child = children.get(choice.productId);
    const quantity = choice.quantity ?? 1;
    if (!child || child.id === product.id || !isCatalogAlternative(child) || child.available === false
      || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) {
      valid = false;
      return;
    }
    const removable = new Set(mealRemovableIngredientIds(child));
    const removed = new Set(choice.removedIngredientIds);
    if (removed.size !== choice.removedIngredientIds.length || [...removed].some(id => !removable.has(id))
      || choice.notes.length > 1000) valid = false;
    const dough = choice.doughOptionId;
    const doughOptions = mealDoughOptions(child);
    if (dough !== undefined && (!doughOptions.some(option => option.optionId === dough && option.available)
      || stepId.startsWith("included:"))) valid = false;
    const defaults = mealDefaultSelections(child);
    const selected = dough === undefined ? defaults : [...defaults.filter(item =>
      !child.options.find(option => option.id === item.optionId)?.sandwich
      && child.options.find(option => option.id === item.optionId)?.pizza?.kind !== "dough"
      && item.optionId !== mealIncludedDoughOptionId(child)), { optionId: dough, quantity: 1 }];
    const resolved = resolveMenuComposition(mealChild(child, removed), selected);
    const adjustmentCents = priceCents + resolved.unitCents;
    const removedIngredientIds = [...choice.removedIngredientIds].sort();
    const removedIngredientNames = removedIngredientIds.map(id => child.foodIngredients?.find(item => item.id === id)?.name ?? id);
    resolved.composition.choices.push(...removedIngredientIds.map((id, index) => ({
      optionId: `remove:${id}`, name: `Senza ${removedIngredientNames[index]}`, quantity: 1, subtotalCents: 0
    })));
    valid = valid && resolved.valid;
    foodComplete = foodComplete && resolved.composition.foodComplete;
    if (!Number.isSafeInteger(priceCents) || !Number.isSafeInteger(adjustmentCents)) valid = false;
    else exactCents += BigInt(adjustmentCents) * BigInt(quantity);
    for (const [id, units] of Object.entries(resolved.recipe)) {
      const previous = recipe[id];
      recipe[id] = previous === null || units === null ? null : addQuantity(previous ?? 0, units, quantity);
    }
    for (const label of resolved.composition.contains) contains.set(menuAllergenKey(label), label);
    for (const label of resolved.composition.mayContain) mayContain.set(menuAllergenKey(label), label);
    for (const name of resolved.composition.ingredients) names.add(name);
    mealSteps.push({ stepId, name, productId: child.id, productName: child.name,
      ...(box || choice.quantity !== undefined ? { quantity } : {}),
      priceCents: adjustmentCents, removedIngredientIds, removedIngredientNames, notes: choice.notes,
      composition: resolved.composition });
  }

  for (const item of included) resolveChoice(`included:${item.productId}`, "Sempre incluso nella box", {
    stepId: `included:${item.productId}`, productId: item.productId, quantity: 1, removedIngredientIds: [], notes: ""
  }, 0);
  for (const step of steps) {
    const rules = catalogStepRules(product, step);
    const choices = selections.filter(choice => choice.stepId === step.id).sort((left, right) => left.productId.localeCompare(right.productId));
    const quantity = choices.reduce((total, choice) => total + (choice.quantity ?? 1), 0);
    if (step.id.startsWith("included:") || !Number.isSafeInteger(rules.min) || !Number.isSafeInteger(rules.max) || rules.min < 0 || rules.max < 1
      || rules.min > rules.max || rules.max > 100 || quantity < rules.min || quantity > rules.max
      || (!box && (step.min !== undefined && step.min !== 1 || step.max !== undefined && step.max !== 1 || step.allowRepeat === true))
      || new Set(step.alternatives.map(alternative => alternative.productId)).size !== step.alternatives.length) valid = false;
    for (const choice of choices) {
      const alternative = step.alternatives.find(item => item.productId === choice.productId);
      if (!alternative || !rules.allowRepeat && (choice.quantity ?? 1) !== 1) { valid = false; continue; }
      resolveChoice(step.id, step.name, choice, alternative.priceCents);
    }
  }
  const unitCents = Number(exactCents);
  valid = valid && exactCents >= 0n && exactCents <= BigInt(Number.MAX_SAFE_INTEGER)
    && Object.values(recipe).every(units => units === null || isQuantity(units) && units >= 0);
  return { valid, unitCents, recipe, composition: { choices: [], mealSteps,
    ingredients: [...names], contains: [...contains.values()], mayContain: [...mayContain.values()],
    foodComplete: foodComplete && valid, extraDiscountCents: 0 } };
}
