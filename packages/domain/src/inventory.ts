import type { IndividualIngredient, IndividualStore } from "./individual-ordering";
import type { MenuFoodInformation } from "./menu-ordering";
import type { ExpectedChange } from "./expected-change";
export type { ExpectedChange } from "./expected-change";

export type InventoryExtraDetails = Omit<NonNullable<IndividualIngredient["extra"]>, "order">;

export interface IngredientChanges {
  /** A reviewed unit change includes productDose and stock in the target unit,
   * expectedName, expectedUnit and the original configuration revision. */
  unit?: ExpectedChange<import("./measure").MeasureUnit>;
  preparation?: ExpectedChange<import("./ingredient-preparation").IngredientPreparation>;
  name?: ExpectedChange<string>;
  /** Positive in expectedUnit, null clears tracking, omission preserves. */
  productDose?: ExpectedChange<number | null>;
  stock?: ExpectedChange<number | null>;
  food?: ExpectedChange<MenuFoodInformation>;
  extra?: ExpectedChange<InventoryExtraDetails | null>;
}

export interface DoughDose {
  menuId: string; formatId: string; expected: number; value: number;
}

/** All known dough doses must be reviewed together across incompatible units. */
export function inventoryFormats(menus: import("./individual-ordering").MenuDraft[], id: string) {
  const rows = menus.flatMap(menu => {
    const catalog = menu.pizzaCatalog;
    const formats = new Map<string, { menuId: string; formatId: string; expected: number; label: string }>();
    function add(formatId: string, name: string, source: { doughQuantity?: number | null; doughQuantities?: Record<string, number | null> }) {
      const expected = source.doughQuantities && Object.hasOwn(source.doughQuantities, id)
        ? source.doughQuantities[id] : source.doughQuantity;
      if (expected != null && !formats.has(formatId)) formats.set(formatId, {
        menuId: menu.id, formatId, expected, label: menu.name + " · " + name
      });
    }
    const linked = catalog?.doughs.some(dough => dough.inventoryIngredientId === id);
    for (const format of catalog?.formats ?? []) {
      if (linked || Object.hasOwn(format.doughQuantities ?? {}, id)) add(format.id, format.name, format);
    }
    for (const product of menu.products) {
      const usesDough = product.options.some(option => option.pizza?.kind === "dough" && Object.hasOwn(option.ingredients, id));
      for (const option of product.options) if (option.pizza?.kind === "format"
        && (usesDough || Object.hasOwn(option.pizza.doughQuantities ?? {}, id))) add(option.pizza.sourceId, option.name, option.pizza);
    }
    return [...formats.values()];
  });
  const labels = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of rows) {
    if (labels.has(label)) duplicates.add(label);
    labels.add(label);
  }
  return rows.map(row => duplicates.has(row.label)
    ? { ...row, label: row.label + " (" + row.menuId + " · " + row.formatId + ")" } : row);
}

export interface InventoryMutation {
  expectedRevision?: string;
  updates: readonly { ingredientId: string; formats?: DoughDose[]; expectedName?: string; expectedUnit?: import("./measure").MeasureUnit; changes: IngredientChanges }[];
  creations: readonly IndividualIngredient[];
  extraOrder?: readonly { ingredientId: string; expected: number | null; value: number }[];
}

export interface AllergenSuggestion {
  ingredientId: string;
  name: string;
  /** Null requires manual investigation and must never clear a declaration. */
  food: MenuFoodInformation | null;
}

export interface QuantitySuggestion {
  formats?: ReturnType<typeof inventoryFormats>;
  ingredientId: string;
  name: string;
  quantity: { unit: import("./measure").MeasureUnit; productDose: number } | null;
}

export interface InventoryApi {
  suggestQuantities(storeId: string, ingredientIds: string[]): Promise<QuantitySuggestion[]>;
  suggestAllergens(storeId: string, ingredientIds: string[]): Promise<AllergenSuggestion[]>;
  saveInventory(storeId: string, mutation: InventoryMutation): Promise<IndividualStore>;
}

export type StoreProfileInput = Omit<IndividualStore, "ingredients" | "products" | "menu" | "cashOnly">;

export interface StoreProfileApi {
  /** Preserves the current inventory, products and menu within the save transaction. */
  saveProfile(store: StoreProfileInput, addressConfirmation?: string): Promise<IndividualStore>;
}
