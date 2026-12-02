import type { MenuComposition } from "@pizzaos/domain";
import { menuMoney } from "../live-menu-model";

export function MealCompositionDetails({ composition, compactBox = false }: { composition: MenuComposition | undefined; compactBox?: boolean }) {
  return <>{composition?.mealSteps?.map(step => {
    const ingredients = step.composition.ingredients.filter(name => !compactBox || name.trim().toLocaleLowerCase("it") !== step.productName.trim().toLocaleLowerCase("it"));
    return <span key={`${step.stepId}:${step.productId}`} style={{ display: "block" }}>
      {!compactBox && `${step.name}: `}{(step.quantity ?? 1) > 1 && `${step.quantity} × `}{step.productName}{step.priceCents !== 0 && ` (${step.priceCents > 0 ? "+" : ""}${menuMoney(step.priceCents * (step.quantity ?? 1))})`}
      {step.composition.choices.length > 0 && <small style={{ display: "block" }}>{step.composition.choices.map(choice =>
        `${choice.quantity > 1 ? `${choice.quantity} × ` : ""}${choice.name}${choice.subtotalCents > 0 ? ` (+${menuMoney(choice.subtotalCents)})` : ""}`).join(", ")}</small>}
      {ingredients.length > 0 && <small style={{ display: "block" }}>{ingredients.join(", ")}</small>}
      {step.notes && <small style={{ display: "block" }}>Note cucina: {step.notes}</small>}
    </span>;
  })}</>;
}
