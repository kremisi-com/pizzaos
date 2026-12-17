import type { IndividualIngredient, IndividualStore } from "./individual-ordering";
import type { MenuFoodInformation } from "./menu-ordering";
import type { ExpectedChange } from "./expected-change";
export type { ExpectedChange } from "./expected-change";

export type InventoryExtraDetails = Omit<NonNullable<IndividualIngredient["extra"]>, "order">;

export interface IngredientChanges {
  unit?: ExpectedChange<import("./measure").MeasureUnit>;
  preparation?: ExpectedChange<import("./ingredient-preparation").IngredientPreparation>;
  name?: ExpectedChange<string>;
  stock?: ExpectedChange<number | null>;
  food?: ExpectedChange<MenuFoodInformation>;
  extra?: ExpectedChange<InventoryExtraDetails | null>;
}

export interface InventoryMutation {
  expectedRevision?: string;
  updates: readonly { ingredientId: string; expectedUnit?: import("./measure").MeasureUnit; changes: IngredientChanges }[];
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
