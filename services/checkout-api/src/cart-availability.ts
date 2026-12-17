import { addQuantity } from "@pizzaos/domain";
import type { IndividualAvailabilityIssue, IndividualLine, IndividualStore } from "@pizzaos/domain";
import { bypassStock } from "./stock-availability";

export interface PricedAvailabilityLine {
  name: string;
  recipe: Record<string, number | null>;
  unavailable?: boolean;
  /** Locked group payments carry an aggregate, not a per-piece recipe. */
  aggregate?: boolean;
}

/** Limits are conditional on keeping every other line, never an allocation between customers/products. */
export function cartAvailabilityIssues(store: IndividualStore, lines: IndividualLine[], priced: PricedAvailabilityLine[], reserved: Record<string, number>): IndividualAvailabilityIssue[] {
  const ingredients = new Map(store.ingredients.map(item => [item.id, item]));
  const totals = new Map<string, number>();
  priced.forEach((item, index) => {
    for (const [id, units] of Object.entries(item.recipe)) {
      if (units !== null) totals.set(id, addQuantity(totals.get(id) ?? 0, units, item.aggregate ? 1 : lines[index]!.quantity));
    }
  });
  return priced.flatMap((item, lineIndex) => {
    const line = lines[lineIndex]!;
    let availableQuantity = item.unavailable ? 0 : line.quantity;
    let shared = false;
    for (const [id, units] of Object.entries(item.recipe)) {
      const ingredient = ingredients.get(id);
      if (!ingredient || ingredient.stock === 0 && store.outOfStockBehavior !== "allow") {
        availableQuantity = 0;
        continue;
      }
      if (bypassStock(ingredient, store) || units === null || units === 0) continue;
      const others = addQuantity(totals.get(id) ?? 0, -units, item.aggregate ? 1 : line.quantity);
      const remaining = addQuantity(ingredient.stock ?? 0, -(reserved[id] ?? 0));
      if ((totals.get(id) ?? 0) > remaining) {
        shared ||= priced.some((other, index) => index !== lineIndex && (other.recipe[id] ?? 0) > 0);
        availableQuantity = item.aggregate ? 0 : Math.min(availableQuantity, Math.max(0, Math.floor((Math.round(remaining * 1000) - Math.round(others * 1000)) / Math.round(units * 1000))));
      }
    }
    return availableQuantity < line.quantity ? [{ lineIndex, productId: line.productId, name: item.name,
      requestedQuantity: line.quantity, availableQuantity,
      reason: item.unavailable ? "unavailable" as const : shared ? "shared_stock" as const : "quantity" as const }] : [];
  });
}
