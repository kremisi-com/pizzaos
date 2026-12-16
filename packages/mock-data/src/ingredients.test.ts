import { expect, it } from "vitest";
import { createIngredientFromName } from "./ingredients";

it("mantiene gli ID del catalogo e normalizza sequenze lunghe di separatori", () => {
  expect(createIngredientFromName("  Ricotta ").id).toBe("ingredient-ricotta");
  expect(createIngredientFromName("!Pepe" + "-".repeat(100_000) + "Nero!").id).toBe("ingredient-pepe-nero");
  expect(createIngredientFromName("---").id).toBe("ingredient-");
});
