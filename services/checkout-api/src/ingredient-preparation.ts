import { isIngredientPreparation } from "@pizzaos/domain";
import type { IndividualProduct } from "@pizzaos/domain";

export function preparationIngredientIds(product: IndividualProduct): Set<string> {
  const defaults = new Set(Array.isArray(product.pizza?.defaultSelections) ? product.pizza.defaultSelections.map(item => item?.optionId) : []);
  return new Set([...Object.keys(product.ingredients), ...product.options.filter(option => option?.pizza?.kind === "base" && defaults.has(option.id))
    .flatMap(option => option.ingredients && typeof option.ingredients === "object" ? Object.keys(option.ingredients) : [])]);
}

/** Validate recipe overrides against included ingredients, never options or technical dough. */
export function validateIngredientPreparation(value: unknown, ingredientIds: ReadonlySet<string>, invalid: (message: string) => never): void {
  if (value === undefined) return;
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid("Preparazione degli ingredienti non valida.");
  const entries = Object.entries(value);
  if (entries.length > 1000 || entries.some(([id, mode]) => !ingredientIds.has(id) || !isIngredientPreparation(mode))) {
    invalid("Scegli una preparazione valida per gli ingredienti della ricetta.");
  }
}
