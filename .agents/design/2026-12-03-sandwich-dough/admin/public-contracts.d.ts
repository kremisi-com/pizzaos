import type { IndividualProduct, IndividualIngredient, PizzaCatalog, MenuSelection } from "@pizzaos/domain";
export interface SandwichBread { id: string; name: string; description: string; priceCents: number; available: boolean; inventoryIngredientId: string; }
export interface SandwichBreadCatalog { mode: "none" | "dedicated" | "pizza"; breads: SandwichBread[]; standardBreadId?: string; }
export interface SandwichProductIdentity { defaultSelections: MenuSelection[]; mealIncludedDough?: { optionId: string; priceCents: number }; }
/** Return a non-mutating sandwich projection; selected bread owns price difference, warehouse use and food information. */
export declare function materializeSandwich(product: IndividualProduct, ingredients: readonly IndividualIngredient[], catalog?: SandwichBreadCatalog, pizzaCatalog?: PizzaCatalog): IndividualProduct;
