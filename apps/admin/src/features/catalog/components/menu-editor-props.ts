import type { IndividualIngredient, IndividualProduct, MenuDraft, OrderingMenuSection } from "@pizzaos/domain";

/** Menu and Box editors change a single product inside the current draft. */
export interface MealFieldsProps {
  product: IndividualProduct;
  products: readonly IndividualProduct[];
  sections: readonly OrderingMenuSection[];
  onChange: (change: Partial<IndividualProduct>) => void;
}

/** Pizza and bread settings replace the complete menu draft. */
export interface MenuSettingsProps {
  draft: MenuDraft;
  ingredients: readonly IndividualIngredient[];
  onChange: (draft: MenuDraft) => void;
  onClose: () => void;
}
