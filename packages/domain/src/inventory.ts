import type { IndividualIngredient, IndividualStore } from "./individual-ordering";
import type { MenuFoodInformation } from "./menu-ordering";

/** Values are compared under the same transaction that applies the complete batch. */
export type ExpectedChange<T> = { expected: T; value: T };
export type InventoryExtraDetails = Omit<NonNullable<IndividualIngredient["extra"]>, "order">;

export interface IngredientChanges {
  name?: ExpectedChange<string>;
  stock?: ExpectedChange<number | null>;
  food?: ExpectedChange<MenuFoodInformation>;
  extra?: ExpectedChange<InventoryExtraDetails | null>;
}

export interface InventoryMutation {
  updates: readonly { ingredientId: string; changes: IngredientChanges }[];
  creations: readonly IndividualIngredient[];
  extraOrder?: readonly { ingredientId: string; expected: number | null; value: number }[];
}

export interface InventoryApi {
  saveInventory(storeId: string, mutation: InventoryMutation): Promise<IndividualStore>;
}

export type StoreProfileInput = Omit<IndividualStore, "ingredients" | "products" | "menu">;

export interface StoreProfileApi {
  /** Preserves the current inventory, products and menu within the save transaction. */
  saveProfile(store: StoreProfileInput, addressConfirmation?: string): Promise<IndividualStore>;
}
