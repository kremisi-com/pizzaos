import type { ExpectedChange } from "./expected-change";

/** Conditional updates to suggestions only, on the identified current publication.
 * Omitted fields survive; null clears the dough recommendation and [] clears pairings.
 * The service verifies all preconditions and persists source and projection atomically. */
export interface PublishedProductSuggestionsMutation {
  menuId: string;
  productId: string;
  changes: {
    recommendedDoughId?: ExpectedChange<string | null>;
    pairingProductIds?: ExpectedChange<string[]>;
  };
}
