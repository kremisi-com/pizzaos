import { catalogStepRules, isCatalogBundle, mealRemovableIngredientIds, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { GroupSnapshot, IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";

export interface GroupCartIssue {
  participantId: string; participantName: string; lineIndex: number;
  productId: string; productName: string; reasons: string[];
}
export interface GroupCartReadiness { pending: boolean; issues: GroupCartIssue[]; }

const locked = new Set(["processing", "requires_action", "paid", "refund_pending", "refund_failed"]);

function reasonsFor(line: IndividualLine, product: IndividualProduct | undefined, store: IndividualStore): string[] {
  if (!product) return ["Prodotto non più nel menu"];
  if (!product.available) return [product.soldOut ? "Prodotto esaurito" : "Prodotto non disponibile"];
  if (product.standaloneAvailable === false && !line.promotionActivationId) return ["Prodotto non acquistabile singolarmente"];
  const reasons: string[] = [];
  if (product.maxAvailable !== undefined && line.quantity > product.maxAvailable) reasons.push(`Disponibili al massimo ${product.maxAvailable} unità. Riduci la quantità.`);
  const kind = product.pizza ? product.pizza.kind === "taste" ? "pizza_taste" : "pizza_formula" : "product";
  if (line.kind !== undefined && line.kind !== kind) reasons.push("Il tipo di prodotto è cambiato. Controlla la composizione.");
  if (isCatalogBundle(product)) {
    const choices = line.mealSelections ?? [];
    for (const step of product.meal?.steps ?? []) {
      const selected = choices.filter(choice => choice.stepId === step.id);
      const count = selected.reduce((total, choice) => total + (choice.quantity ?? 1), 0);
      const rules = catalogStepRules(product, step);
      if (count < rules.min) reasons.push(`${step.name}: completa la scelta obbligatoria`);
      else if (count > rules.max) reasons.push(`${step.name}: riduci la quantità delle scelte`);
      for (const choice of selected) {
        const child = store.products.find(item => item.id === choice.productId);
        if (!step.alternatives.some(item => item.productId === choice.productId)) reasons.push(`${step.name}: scelta non più disponibile`);
        else if (!child?.available) reasons.push(`${step.name}: ${child?.name ?? "prodotto"} non più disponibile`);
        else {
          if (choice.removedIngredientIds.some(id => !mealRemovableIngredientIds(child).includes(id))) reasons.push(`${step.name}: controlla gli ingredienti rimossi da ${child.name}`);
          if (choice.doughOptionId && !child.options.some(option => option.id === choice.doughOptionId && option.available !== false)) reasons.push(`${step.name}: impasto di ${child.name} non più disponibile`);
        }
      }
    }
    for (const included of product.meal?.included ?? []) {
      const child = store.products.find(item => item.id === included.productId);
      if (!child?.available) reasons.push(`${child?.name ?? "Prodotto incluso"} non più disponibile`);
    }
    const resolved = resolveMealComposition(product, choices, store.products);
    if ((!resolved.valid || line.optionIds.length || line.selections?.length) && !reasons.length) reasons.push("Controlla le scelte di Menu e Box: la composizione non è più valida.");
  } else {
    const choices = line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 }));
    const seen = new Set<string>();
    for (const choice of choices) {
      const option = product.options.find(item => item.id === choice.optionId);
      const extraId = choice.optionId.startsWith("extra:inventory:") ? choice.optionId.slice("extra:inventory:".length) : undefined;
      const ingredient = extraId ? store.ingredients.find(item => item.id === extraId) : undefined;
      const name = option?.name ?? ingredient?.name;
      if (!option || option.available === false) reasons.push(name ? `${extraId ? "Extra " : ""}${name} non più disponibile` : "Scelta non più disponibile");
      else if (seen.has(choice.optionId) || !Number.isSafeInteger(choice.quantity) || choice.quantity < 1 || choice.quantity > 100) reasons.push(`${option.name}: controlla la quantità`);
      seen.add(choice.optionId);
    }
    for (const group of product.groups ?? []) {
      const count = choices.filter(choice => group.optionIds.includes(choice.optionId)).reduce((total, choice) => total + choice.quantity, 0);
      if (count < group.min) reasons.push(`${group.name}: completa la scelta obbligatoria`);
      else if (count > group.max) reasons.push(`${group.name}: riduci la quantità delle scelte`);
    }
    if ((!resolveMenuComposition(product, choices).valid || line.mealSelections !== undefined) && !reasons.length) reasons.push("Controlla la personalizzazione: la composizione non è più valida.");
  }
  return [...new Set(reasons)];
}

/** Read-only diagnostics of current unpaid lines; never substitutes or reserves a choice. */
export function inspectGroupCart(group: GroupSnapshot, store: IndividualStore | null,
  promotionCatalogs: Readonly<Record<string, IndividualStore>> = {}): GroupCartReadiness {
  if (!store || store.id !== group.storeId) return { pending: true, issues: [] };
  const result: GroupCartReadiness = { pending: false, issues: [] };
  for (const person of group.participants) {
    const payment = person.payment ?? group.payments?.find(item => item.participantId === person.id && locked.has(item.status));
    if (payment && locked.has(payment.status)) continue;
    person.lines.forEach((line, lineIndex) => {
      const catalog = line.promotionActivationId ? promotionCatalogs[line.promotionActivationId] : store;
      if (!catalog || catalog.id !== group.storeId) { result.pending = true; return; }
      const product = catalog.products.find(item => item.id === line.productId);
      const reasons = reasonsFor(line, product, catalog);
      if (reasons.length) result.issues.push({ participantId: person.id, participantName: person.name, lineIndex,
        productId: line.productId, productName: product?.name ?? "Prodotto non più nel menu", reasons });
    });
  }
  return result;
}
