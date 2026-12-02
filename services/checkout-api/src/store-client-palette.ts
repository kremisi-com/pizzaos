import type { StoreClientPalette } from "@pizzaos/domain";

/** Validate before HTTP schema coercion/unknown-property removal. */
export function isStoreClientPalette(value: unknown): value is StoreClientPalette {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const palette = value as Record<string, unknown>;
  return Object.keys(palette).length === 2
    && ["primary", "secondary"].every(key => typeof palette[key] === "string" && /^#[a-f\d]{6}$/i.test(palette[key]));
}
