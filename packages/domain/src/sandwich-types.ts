/** A dedicated bread consumes one unit of its warehouse ingredient. */
export interface SandwichBread {
  id: string; name: string; description: string; priceCents: number; available: boolean; inventoryIngredientId: string; dose?: number | null;
}
/** Menu-owned source configuration. Inactive dedicated entries are retained. */
export interface SandwichBreadCatalog {
  /** Omitted follows the bread mode. An explicit choice survives mode changes. */
  usesOven?: boolean;
  mode: "none" | "dedicated" | "pizza";
  breads: SandwichBread[];
  standardBreadId?: string;
}
export function sandwichUsesOven(catalog?: SandwichBreadCatalog): boolean {
  return catalog?.usesOven ?? catalog?.mode === "pizza";
}
/** Public sandwich identity, independent of pizza identity and private recipe quantities. */
export interface SandwichProductIdentity {
  defaultSelections: { optionId: string; quantity: number }[];
  mealIncludedDough?: { optionId: string; priceCents: number };
}
