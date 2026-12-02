import type { IndividualIngredient, IndividualStore } from "./individual-ordering";

export interface IngredientRemovalTarget {
  id: string; menuId: string; menuName: string; published: boolean;
  name: string; productNames: string[]; replacementOnly: boolean;
}
export interface IngredientRemovalPlan {
  revision: string; ingredient: IndividualIngredient;
  replacements: IndividualIngredient[]; targets: IngredientRemovalTarget[];
}
export interface IngredientRemovalRequest {
  revision: string; choices: { targetId: string; replacementId: string | null }[];
}
/** Preview is read-only. Removal resolves every reference and deletes stock in one revision-checked transaction. */
export interface IngredientRemovalApi {
  previewIngredientRemoval(storeId: string, ingredientId: string): Promise<IngredientRemovalPlan>;
  removeIngredient(storeId: string, ingredientId: string, request: IngredientRemovalRequest): Promise<IndividualStore>;
}
