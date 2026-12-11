import type { IndividualCart } from "./individual-ordering";

/** Private preview for the same customer account on the ordering site's origin. */
export interface AssistedCartPreview {
  id: string;
  expiresAt: string;
  cart: IndividualCart;
  currency: "EUR";
  subtotalCents: number;
  lines: { productId: string; name: string; quantity: number; unitCents: number; optionIds: string[] }[];
}
