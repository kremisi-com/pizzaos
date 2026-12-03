/** JSON semantics with stable object keys; array order remains significant. */
export function storeValueSnapshot(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, item: unknown) => item !== null && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)) : item);
}

export function sameStoreValue(left: unknown, right: unknown): boolean {
  return storeValueSnapshot(left) === storeValueSnapshot(right);
}
