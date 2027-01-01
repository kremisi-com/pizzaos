import { expect, it } from "vitest";
import { readGroupCapability } from "./group-cookie";

it("resolves only the first exact group cookie and never falls back to another identity", () => {
  const valid = "a".repeat(31) + "_";
  expect(readGroupCapability("other=ok; pizzaos-group-access=" + "a".repeat(31) + "%5F")).toBe(valid);
  expect(readGroupCapability("other-pizzaos-group-access=" + valid)).toBeUndefined();
  for (const raw of ["", "%E0%A4%A", "a".repeat(31), "a".repeat(101), valid + "%3B"]) {
    expect(readGroupCapability("pizzaos-group-access=" + raw + "; pizzaos-group-access=" + valid)).toBeUndefined();
  }
});
