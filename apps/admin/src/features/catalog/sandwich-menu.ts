import { materializeSandwich } from "@pizzaos/domain";
import type { IndividualIngredient, MenuDraft } from "@pizzaos/domain";

/** Keep the local menu preview aligned with its editable common bread configuration. */
export function projectSandwichMenu(draft: MenuDraft, ingredients: readonly IndividualIngredient[]): MenuDraft {
  return { ...draft, products: draft.products.map(product =>
    materializeSandwich(product, ingredients, draft.sandwichBreadCatalog, draft.pizzaCatalog)) };
}
