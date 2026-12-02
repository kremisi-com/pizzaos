import type { MenuComposition } from "@pizzaos/domain";
import { menuMoney } from "../live-menu-model";

export function MealCompositionDetails({ composition }: { composition: MenuComposition | undefined }) {
  return <>{composition?.mealSteps?.map(step => <span key={`${step.stepId}:${step.productId}`} style={{ display: "block" }}>
    {step.name}: {(step.quantity ?? 1) > 1 && `${step.quantity} × `}{step.productName}{step.priceCents !== 0 && ` (${step.priceCents > 0 ? "+" : ""}${menuMoney(step.priceCents * (step.quantity ?? 1))})`}
    {step.composition.choices.length > 0 && <small style={{ display: "block" }}>{step.composition.choices.map(choice =>
      `${choice.name}${choice.subtotalCents > 0 ? ` (+${menuMoney(choice.subtotalCents)})` : ""}`).join(", ")}</small>}
    {step.composition.ingredients.length > 0 && <small style={{ display: "block" }}>{step.composition.ingredients.join(", ")}</small>}
    {step.notes && <small style={{ display: "block" }}>Note cucina: {step.notes}</small>}
  </span>)}</>;
}
