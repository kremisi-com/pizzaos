import type { IndividualIngredient } from "./individual-ordering";

/** Unpositioned extras follow configured positions; IDs break ties deterministically. */
export function compareInventoryExtras(left: IndividualIngredient, right: IndividualIngredient): number {
  return (left.extra?.order ?? Number.MAX_SAFE_INTEGER) - (right.extra?.order ?? Number.MAX_SAFE_INTEGER)
    || left.id.localeCompare(right.id);
}

/** Stable bounded identity for external warehouse IDs, independent of display order. */
export function inventoryExtraKey(id: string): string {
  let first = 2166136261;
  let second = 5381;
  for (const character of id) {
    first = Math.imul(first ^ character.charCodeAt(0), 16777619);
    second = Math.imul(second, 33) ^ character.charCodeAt(0);
  }
  return `${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;
}
