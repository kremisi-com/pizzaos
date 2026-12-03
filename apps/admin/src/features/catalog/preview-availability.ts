import { catalogStepRules, mealDoughOptions, resolveMealComposition, type IndividualIngredient, type IndividualProduct } from "@pizzaos/domain";

export interface PreviewShortage {
  label: string;
  ingredients: IndividualIngredient[];
}

/** Operator-only explanations from the current warehouse; never changes catalog availability. */
export function previewShortages(product: IndividualProduct, products: readonly IndividualProduct[], ingredients: readonly IndividualIngredient[], allowZeroStock = false): PreviewShortage[] {
  const missing = (recipe: Record<string, number | null>) => ingredients.filter(item => item.stock === 0 && Object.hasOwn(recipe, item.id));
  const base = missing(product.ingredients);
  const reasons: PreviewShortage[] = [];
  if (!product.available) reasons.push({ label: "Disponibilità disattivata nel menu.", ingredients: [] });
  if (allowZeroStock) return reasons;
  if (base.length) reasons.push({ label: "Ingredienti esauriti", ingredients: base });
  for (const group of product.groups ?? []) {
    if (group.min === 0) continue;
    const options = product.options.filter(option => group.optionIds.includes(option.id));
    const available = options.filter(option => option.available !== false && missing(option.ingredients).length === 0);
    if (available.length && (group.allowRepeat || available.length >= group.min)) continue;
    reasons.push({ label: `${group.name}: scelte disponibili insufficienti.`, ingredients: [...new Map(options.flatMap(option => missing(option.ingredients)).map(item => [item.id, item])).values()] });
  }
  if (!product.meal) return reasons;
  for (const included of product.meal.included ?? []) {
    const child = products.find(item => item.id === included.productId);
    if (!child) continue;
    const childReasons = previewShortages(child, [], ingredients);
    if (childReasons.length) reasons.push({ label: `Sempre incluso: ${child.name}`, ingredients: [...new Map(childReasons.flatMap(reason => reason.ingredients).map(item => [item.id, item])).values()] });
  }
  for (const step of product.meal.steps) {
    const rules = catalogStepRules(product, step);
    if (rules.min === 0) continue;
    const blocked: IndividualIngredient[] = [];
    let available = 0;
    for (const alternative of step.alternatives) {
      const child = products.find(item => item.id === alternative.productId);
      if (!child) continue;
      const doughs = mealDoughOptions(child);
      const variants = doughs.length ? doughs.map(dough => ({ doughOptionId: dough.optionId })) : [{}];
      let usable = false;
      for (const variant of variants) {
        const resolved = resolveMealComposition({ ...product, meal: { steps: [{ ...step, min: 1, max: 1, allowRepeat: false }] } },
          [{ stepId: step.id, productId: child.id, removedIngredientIds: [], notes: "", ...variant }], products);
        const exhausted = missing(resolved.recipe);
        blocked.push(...exhausted);
        if (child.available && resolved.valid && exhausted.length === 0) usable = true;
      }
      if (usable) available += 1;
    }
    if (available && (rules.allowRepeat || available >= rules.min)) continue;
    reasons.push({ label: `Fase ${step.name}: ${available ? "alternative disponibili insufficienti" : "nessuna alternativa disponibile"}.`,
      ingredients: [...new Map(blocked.map(item => [item.id, item])).values()] });
  }
  return reasons;
}
