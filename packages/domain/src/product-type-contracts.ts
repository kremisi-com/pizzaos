/** Catalog behavior is independent of names and categories. */
export type ProductType = "pizza" | "sandwich" | "product" | "box" | "meal";
/** A catalog group: Menu requires one choice, Box can specify quantities and repetitions. */
export interface MealStep {
  id: string; name: string; alternatives: { productId: string; priceCents: number }[];
  min?: number; max?: number; allowRepeat?: boolean;
}
export interface MealSelection {
  stepId: string; productId: string; removedIngredientIds: string[]; notes: string;
  /** Explicit dough/bread option of a pizza or sandwich child; absent preserves the included recipe. */
  doughOptionId?: string;
  /** Absent means one unit. Repeated units share removals and kitchen notes in this group. */
  quantity?: number;
}
