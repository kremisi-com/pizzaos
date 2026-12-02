import type { IndividualProduct, MealSelection } from "@pizzaos/domain";

/** Returns the included recommended or standard dough, even when unavailable. */
export declare function mealIncludedDoughOptionId(product: IndividualProduct): string | undefined;

/** Allowed doughs with nonnegative per-unit supplements relative to the included dough. */
export declare function mealDoughOptions(product: IndividualProduct): {
  optionId: string; name: string; priceCents: number; available: boolean;
}[];

/** Tests one phase in isolation, including possible explicit dough repairs, without changing the selection. */
export declare function mealChoiceAvailable(menu: IndividualProduct, selection: MealSelection, products: readonly IndividualProduct[]): boolean;
