export const measureUnits = ["kg", "g", "L", "ml", "pz"] as const;
export type MeasureUnit = typeof measureUnits[number];

export function isMeasureUnit(value: unknown): value is MeasureUnit {
  return measureUnits.some(unit => unit === value);
}

export function isQuantity(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 100_000_000 &&
    Math.round(value * 1000) / 1000 === value;
}

export function addQuantity(left: number, right: number, count = 1): number {
  const total = Math.round(left * 1000) + Math.round(right * 1000) * count;
  return Number.isSafeInteger(total) ? total / 1000 : NaN;
}

const scales = { kg: 1000, g: 1, L: 1000, ml: 1, pz: 1 };
const dimensions = { kg: "mass", g: "mass", L: "volume", ml: "volume", pz: "count" };
export function compatibleUnits(from: MeasureUnit, to: MeasureUnit) {
  return dimensions[from] === dimensions[to];
}

/** No rounding or implicit conversion between pieces, mass and volume. */
export function convertQuantity(value: number, from: MeasureUnit, to: MeasureUnit): number | undefined {
  if (!isQuantity(value) || !compatibleUnits(from, to)) return undefined;
  const result = scales[from] === scales[to] ? value : scales[from] > scales[to] ? Math.round(value * 1000) : Math.round(value * 1000) / 1_000_000;
  return isQuantity(result) ? result : undefined;
}
