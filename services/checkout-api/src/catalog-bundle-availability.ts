import { catalogStepRules, mealDoughOptions, resolveMealComposition, type IndividualProduct, type IndividualStore } from "@pizzaos/domain";
import { bypassStock } from "./stock-availability";

type Recipe = Record<string, number | null>;
type Demand = (bigint | null)[];
interface Group { min: number; repeat: boolean; recipes: Recipe[][]; }
interface StockGroup { min: number; repeat: boolean; alternatives: Demand[][]; }

/** Find an actual minimum composition: alternatives must share the same remaining inventory. */
export function catalogBundleAvailable(product: IndividualProduct, products: IndividualProduct[], store: IndividualStore,
  reserved: Record<string, number>, hidden: Set<string>): boolean {
  if (!product.meal || !product.available || product.options.length || Object.keys(product.ingredients).length || product.groups?.length || product.extraOffer) return false;
  const steps = product.meal.steps;
  const included = product.meal.included ?? [];
  if (!steps.length && !included.length || included.some(item => hidden.has(item.productId))) return false;
  const fixed = included.length ? resolveMealComposition({ ...product, priceCents: 0, meal: { steps: [], included } }, [], products) : undefined;
  if (fixed && !fixed.valid) return false;
  const inventory = new Map(store.ingredients.map(item => [item.id, item]));
  const usable = (recipe: Recipe) => Object.keys(recipe).every(id => {
    const ingredient = inventory.get(id);
    return ingredient && (ingredient.stock !== 0 || bypassStock(ingredient, store));
  });
  const fixedRecipe = fixed?.recipe ?? {};
  if (!usable(fixedRecipe)) return false;
  const groups: Group[] = [];
  for (const step of steps) {
    const rules = catalogStepRules(product, step);
    if (rules.min === 0) continue;
    const recipes: Recipe[][] = [];
    for (const alternative of step.alternatives) {
      if (hidden.has(alternative.productId)) continue;
      const child = products.find(item => item.id === alternative.productId);
      const doughs = child ? mealDoughOptions(child) : [];
      const variants = doughs.length ? doughs.filter(item => item.available).map(item => ({ doughOptionId: item.optionId })) : [{}];
      const childRecipes: Recipe[] = [];
      for (const variant of variants) {
        const resolved = resolveMealComposition({ ...product, priceCents: 0, meal: { steps: [{ ...step, min: 1, max: 1,
          allowRepeat: false, alternatives: [{ ...alternative, priceCents: 0 }] }] } }, [{ stepId: step.id,
          productId: alternative.productId, removedIngredientIds: [], notes: "", ...variant }], products);
        if (resolved.valid && usable(resolved.recipe)) childRecipes.push(resolved.recipe);
      }
      // Variants of one pizza are one product for cardinality and share one recipe when repeated.
      if (childRecipes.length) recipes.push(childRecipes);
    }
    if (!recipes.length || !rules.allowRepeat && recipes.length < rules.min) return false;
    groups.push({ min: rules.min, repeat: rules.allowRepeat, recipes });
  }
  const used = new Set([fixedRecipe, ...groups.flatMap(group => group.recipes.flat())].flatMap(recipe => Object.keys(recipe)));
  const resources = store.ingredients.filter(item => used.has(item.id) && !bypassStock(item, store));
  const stock = resources.map(item => BigInt(Math.max(0, (item.stock ?? 0) - (reserved[item.id] ?? 0))));
  const demand = (recipe: Recipe): Demand => resources.map(item => recipe[item.id] === null ? null : BigInt(recipe[item.id] ?? 0));
  const required: StockGroup[] = groups.map(group => ({ min: group.min, repeat: group.repeat, alternatives: group.recipes.map(variants => variants.map(demand)) }))
    .sort((left, right) => left.alternatives.length / left.min - right.alternatives.length / right.min);
  return hasStockComposition(required, stock, demand(fixedRecipe));
}

/** Finite search with memoized failures and resource lower bounds; no greedy assignment is final. */
function hasStockComposition(groups: StockGroup[], stock: bigint[], included: Demand): boolean {
  const failed = new Set<string>();
  const merge = (current: Demand, addition: Demand, quantity: number): Demand => current.map((units, index) =>
    units === null || addition[index] === null ? null : units + addition[index]! * BigInt(quantity));

  function possible(groupIndex: number, alternativeIndex: number, needed: number, current: Demand): boolean {
    const pending = groups.slice(groupIndex).map((group, index) => ({ ...group,
      min: index === 0 ? needed : group.min, alternatives: index === 0 ? group.alternatives.slice(alternativeIndex) : group.alternatives
    })).filter(group => group.min > 0);
    if (pending.some(group => !group.alternatives.length || !group.repeat && group.alternatives.length < group.min)) return false;
    for (let resource = 0; resource < stock.length; resource += 1) {
      const consumed = current[resource];
      // A null consumption makes the combined requirement untracked, as in the canonical resolver.
      if (consumed === null || pending.some(group => group.alternatives.some(variants => variants.some(option => option[resource] === null)))) continue;
      let minimum = consumed!;
      for (const group of pending) {
        const doses = group.alternatives.map(variants => variants.reduce((minimum, option) => option[resource]! < minimum ? option[resource]! : minimum,
          variants[0]![resource]!)).sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
        minimum += group.repeat ? doses[0]! * BigInt(group.min) : doses.slice(0, group.min).reduce((total, units) => total + units, 0n);
      }
      if (minimum > stock[resource]!) return false;
    }
    return true;
  }

  function choose(groupIndex: number, alternativeIndex: number, needed: number, current: Demand): boolean {
    if (groupIndex === groups.length) return current.every((units, index) => units === null || units <= stock[index]!);
    if (needed === 0) return choose(groupIndex + 1, 0, groups[groupIndex + 1]?.min ?? 0, current);
    const group = groups[groupIndex]!;
    if (!possible(groupIndex, alternativeIndex, needed, current)) return false;
    const key = `${groupIndex}:${alternativeIndex}:${needed}:${current.map(units => units === null ? "?" : units.toString()).join(",")}`;
    if (failed.has(key)) return false;
    const variants = group.alternatives[alternativeIndex]!;
    const maximum = group.repeat ? needed : 1;
    for (let quantity = maximum; quantity > 0; quantity -= 1) {
      for (const option of variants) {
        if (choose(groupIndex, alternativeIndex + 1, needed - quantity, merge(current, option, quantity))) return true;
      }
    }
    if (choose(groupIndex, alternativeIndex + 1, needed, current)) return true;
    failed.add(key);
    return false;
  }
  return choose(0, 0, groups[0]?.min ?? 0, included);
}
