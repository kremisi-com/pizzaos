import { getClientThemeStyleVariables } from "@pizzaos/brand";
import { catalogStepRules, materializePizzaMenu, materializeSandwich, PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX, type IndividualActor } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import { OrderingError } from "./ordering-service";
import type { ImageGenerationContext } from "./image-generation/contract";

/** Snapshot only the saved product's visual facts, never stock, price or optional extras. */
export async function loadMenuImageContext(service: Pick<OrderingService, "menu" | "catalog">, actor: IndividualActor | null,
  storeId: string, draftId: string, productId: string): Promise<ImageGenerationContext> {
  if (!service.menu) throw new OrderingError("service_unavailable", "Gestione menu non disponibile.");
  const workspace = await service.menu.workspace(actor, storeId);
  const published = draftId.startsWith(PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX);
  const saved = published
    ? (draftId === PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX + workspace.published.id ? workspace.published : undefined)
    : workspace.drafts.find(draft => draft.id === draftId);
  if (!saved) throw new OrderingError("not_found", published
    ? "Il menu pubblicato è cambiato. Riapri il prodotto prima di generare la foto."
    : "Apri una bozza salvata per generare la foto.");
  const draft = materializePizzaMenu(saved);
  const product = draft.products.find(item => item.id === productId);
  if (!product) throw new OrderingError("not_found", published
    ? "Prodotto non presente nel menu pubblicato."
    : "Prodotto non presente nella bozza salvata.");
  if (!product.name.trim()) throw new OrderingError("invalid_input", "Inserisci e salva il nome del prodotto prima di generare la foto.");
  const store = await service.catalog(storeId, actor);
  const theme = getClientThemeStyleVariables(store.clientPalette);
  const ingredientNames = new Map(store.ingredients.map(item => [item.id, item.name]));
  const details: string[] = [];
  const sandwich = materializeSandwich(product, store.ingredients, draft.sandwichBreadCatalog, draft.pizzaCatalog);
  for (const selection of sandwich.sandwich?.defaultSelections ?? []) {
    const bread = sandwich.options.find(option => option.id === selection.optionId);
    if (bread) details.push(`Pane o impasto incluso: ${bread.name}. ${bread.description ?? ""}`);
  }
  const taste = draft.pizzaCatalog?.tastes.find(item => item.id === productId)
    ?? draft.pizzaCatalog?.formulas.find(item => item.id === productId);
  if (taste) {
    const format = draft.pizzaCatalog?.formats.find(item => item.id === taste.standardFormatId);
    const dough = draft.pizzaCatalog?.doughs.find(item => item.id === taste.standardDoughId);
    if (format) details.push(`Formato incluso: ${format.name}. ${format.description}`);
    if (dough) details.push(`Impasto incluso: ${dough.name}. ${dough.description}`);
  }
  for (const included of product.meal?.included ?? []) {
    const child = draft.products.find(item => item.id === included.productId);
    if (child) details.push(`Sempre incluso: ${child.name}. ${child.description}`);
  }
  for (const step of product.meal?.steps ?? []) {
    const rules = catalogStepRules(product, step);
    details.push(`Scelta del cliente «${step.name}», quantità ${rules.min}–${rules.max}: ${step.alternatives
      .map(alternative => draft.products.find(item => item.id === alternative.productId)?.name).filter(Boolean).join(", ")}. Sono alternative, non tutte incluse.`);
  }
  return { title: product.name, description: product.description,
    ingredients: Object.keys(product.ingredients).map(id => ingredientNames.get(id)).filter((name): name is string => Boolean(name)),
    details, palette: { primary: theme["--pizzaos-color-primary"], secondary: theme["--pizzaos-color-secondary"] } };
}
