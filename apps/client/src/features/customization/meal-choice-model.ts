import { resolveMealComposition } from "@pizzaos/domain";
import type { IndividualProduct, MealSelection } from "@pizzaos/domain";

/** Resolve one phase independently of the other phases and their price adjustments. */
export function mealChoicePreview(product: IndividualProduct, selection: MealSelection, products: IndividualProduct[]) {
  const step = product.meal?.steps.find(item => item.id === selection.stepId);
  return resolveMealComposition({ ...product, priceCents: 0, meal: { steps: step ? [{ ...step, min: 1, max: 1, allowRepeat: false,
    alternatives: step.alternatives.map(item => ({ ...item, priceCents: 0 })) }] : [] } }, [{ ...selection, quantity: 1 }], products);
}
