import type { JsonDocument, JsonValue } from "../persistence";

/** Read optional fields of canonical snapshots. Preserve list positions, including absent entries. */
export function object(value: unknown): JsonDocument {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonDocument : {};
}

export function array(value: unknown): JsonDocument[] {
  return Array.isArray(value) ? value.map(object) : [];
}

export const own = (target: JsonDocument, name: string, value: JsonValue) => Object.defineProperty(target, name, { value, writable: true, enumerable: true, configurable: true });
