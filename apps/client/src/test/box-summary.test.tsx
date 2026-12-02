import { afterEach, expect, it } from "vitest";
import type { MenuComposition } from "@pizzaos/domain";
import { cleanupDom, renderDom } from "@pizzaos/testing";
import { MealCompositionDetails } from "../features/menu";
import { MenuLineDetails } from "../features/menu/components/operational-menu";

afterEach(cleanupDom);
const empty: MenuComposition = { choices: [], ingredients: [], contains: [], mayContain: [], foodComplete: true, extraDiscountCents: 0 };
const composition: MenuComposition = { ...empty, mealSteps: [
  { stepId: "birre", name: "Scegli 6 Birre (omaggio incluso)", productId: "cactus", productName: "CACTUS", quantity: 2,
    priceCents: 50, removedIngredientIds: [], notes: "Fresche", composition: { ...empty, ingredients: [" cactus "] } },
  { stepId: "pizza", name: "Scegli la pizza", productId: "margherita", productName: "Margherita", quantity: 1,
    priceCents: -100, removedIngredientIds: ["basilico"], notes: "Ben cotta", composition: { ...empty, ingredients: ["Pomodoro", "Mozzarella"],
      choices: [{ optionId: "dough", name: "Integrale", quantity: 1, subtotalCents: 150 },
        { optionId: "remove:basilico", name: "Senza Basilico", quantity: 1, subtotalCents: 0 }] } }
] };

it("mostra prodotti una sola volta nella box conservando quantità, variazioni, personalizzazioni, ingredienti e note", () => {
  const { container } = renderDom(<MealCompositionDetails composition={composition} compactBox />);
  const text = container.textContent!;
  expect(text.match(/CACTUS/gi)).toHaveLength(1);
  expect(text).not.toContain("Scegli");
  expect(text).toContain("2 × CACTUS (+1,00");
  expect(text).toContain("Margherita (-1,00");
  expect(text).toContain("Integrale (+1,50");
  expect(text).toContain("Senza Basilico");
  expect(text).toContain("Pomodoro, Mozzarella");
  expect(text).toContain("Note cucina: Fresche");
  expect(text).toContain("Note cucina: Ben cotta");
});

it("conserva le etichette delle fasi Menu", () => {
  const { container } = renderDom(<MealCompositionDetails composition={composition} />);
  expect(container.textContent).toContain("Scegli la pizza: Margherita");
});

it("usa la presentazione compatta nei dettagli condivisi dai carrelli", () => {
  const child = { id: "birra", name: "Birra", description: "", priceCents: 500, available: true, ingredients: { birra: 1 }, allergens: [], options: [],
    foodIngredients: [{ id: "birra", name: "Birra" }] };
  const box = { ...child, id: "box", name: "Box birre", productType: "box" as const, ingredients: {}, meal: { steps: [
    { id: "scelta", name: "Scegli due birre", min: 2, max: 2, allowRepeat: true, alternatives: [{ productId: "birra", priceCents: 50 }] }
  ] } };
  const { container } = renderDom(<MenuLineDetails product={box} products={[box, child]} line={{ productId: "box", quantity: 1, optionIds: [], notes: "", mealSelections: [
    { stepId: "scelta", productId: "birra", quantity: 2, removedIngredientIds: [], notes: "Fredde" }
  ] }} />);
  expect(container.textContent).not.toContain("Scegli due birre");
  expect(container.textContent).toContain("2 × Birra (+1,00");
  expect(container.querySelectorAll("small")).toHaveLength(1);
  expect(container.textContent).toContain("Note cucina: Fredde");
});
