import { expect, it } from "vitest";
import { addQuantity, convertQuantity, isQuantity } from "./measure";

it("converte soltanto dosi compatibili ed esatte", () => {
  expect(convertQuantity(100, "g", "kg")).toBe(0.1);
  expect(convertQuantity(0.125, "kg", "g")).toBe(125);
  expect(convertQuantity(10, "ml", "L")).toBe(0.01);
  expect(convertQuantity(1.001, "L", "ml")).toBe(1001);
  expect(convertQuantity(0.5, "pz", "pz")).toBe(0.5);
  expect(convertQuantity(1, "pz", "kg")).toBeUndefined();
  expect(convertQuantity(0.1, "g", "kg")).toBeUndefined();
  expect(isQuantity(1.0001)).toBe(false);
  expect(addQuantity(0.3, -0.1, 3)).toBe(0);
});
