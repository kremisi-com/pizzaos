import type { IndividualCart, IndividualLine, IndividualProduct, IndividualSlot } from "@pizzaos/domain";

export const customerMcpScope = "pizzaos:cart:prepare";
export const customerMcpPath = "/mcp/customer";
export const customerMcpMetadataPath = "/.well-known/oauth-protected-resource/mcp/customer";

export interface AssistedStore {
  id: string;
  name: string;
  address?: string;
  url: string;
}

export interface AssistedMenu {
  store: AssistedStore;
  products: Pick<IndividualProduct, "id" | "name" | "description" | "priceCents" | "available" | "allergens" |
    "options" | "groups" | "standaloneAvailable" | "pizza" | "sandwich" | "meal" | "baseIngredientIds" | "foodIngredients">[];
  slots: Omit<IndividualSlot, "capacity">[];
  deliveryAvailable: boolean;
  allergenNotice?: string;
}

export interface PrepareAssistedCart {
  requestId: string;
  storeId: string;
  mode: IndividualCart["mode"];
  slotId?: string;
  lines: PreparedLine[];
}

type MealSelection = NonNullable<IndividualLine["mealSelections"]>[number];
type PreparedLine = Omit<IndividualLine, "notes" | "promotionActivationId" | "mealSelections"> & {
  mealSelections?: Omit<MealSelection, "notes">[];
};

export interface AssistedCartReceipt {
  id: string;
  url: string;
  expiresAt: string;
  currency: "EUR";
  subtotalCents: number;
  lines: { productId: string; name: string; quantity: number; unitCents: number; optionIds: string[] }[];
}
