/** Omission inherits the warehouse value; absent warehouse values mean in_cooking. */
export type IngredientPreparation = "in_cooking" | "post_cooking" | "separate";

export const INGREDIENT_PREPARATIONS: readonly IngredientPreparation[] = ["in_cooking", "post_cooking", "separate"];

export function isIngredientPreparation(value: unknown): value is IngredientPreparation {
  return value === "in_cooking" || value === "post_cooking" || value === "separate";
}
