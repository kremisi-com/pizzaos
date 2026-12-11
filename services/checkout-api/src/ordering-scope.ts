import type { OrderingState } from "./ordering-contract";
import type { OrderingAvailability, OrderingBenefitContext, OrderingSelection } from "./ordering-selection";
import { orderingSelectionError } from "./ordering-selection";
import { createHash } from "node:crypto";
import type { IndividualStore } from "@pizzaos/domain";

/** Absence is allowed only on legacy full-state fixtures, never on a scoped draft. */
export function scopedAvailability(state: OrderingState, storeId: string): OrderingAvailability | undefined {
  const context = state.__context;
  if (!context) return undefined;
  const availability = context.availability?.storeId === storeId ? context.availability : context.availabilityByStore?.[storeId];
  if (!availability) throw orderingSelectionError();
  return availability;
}
export function scopedBenefits(state: OrderingState, storeId: string): OrderingBenefitContext | undefined {
  const context = state.__context;
  if (!context) return undefined;
  const benefits = context.benefits?.storeId === storeId ? context.benefits : context.benefitsByStore?.[storeId];
  if (!benefits) throw orderingSelectionError();
  return benefits;
}
export function selectionAt(selection: OrderingSelection, now: () => Date): OrderingSelection {
  if (selection.at !== undefined) return selection;
  const instant = now();
  // The domain owns clock validation and its public error type. Avoid replacing
  // that validation with Date.toISOString's untyped RangeError.
  return Number.isFinite(instant.getTime()) ? { ...selection, at: instant.toISOString() } : selection;
}
/** Planning version excludes live stock: unrelated inventory changes must not invalidate it. */
export function orderingCommercialRevision(store: IndividualStore & { siteVisibility?: unknown; operationalSettings?: unknown }, priceProtected = false): string {
  const { ingredients, configurationRevision: _revision, siteVisibility: _visibility, operationalSettings: _production, operationalBoardConfigured: _board, ...commercial } = store;
  void _revision; void _visibility; void _production; void _board;
  const metadata = ingredients.map(({ stock: _stock, ...ingredient }) => { void _stock; return ingredient; });
  const replacer = priceProtected ? (key: string, value: unknown) =>
    ["priceCents", "extraOffer", "inventorySignature"].includes(key) ? undefined : value : undefined;
  return createHash("sha256").update(JSON.stringify({ ...commercial, ingredients: metadata }, replacer)).digest("hex");
}
