import type { MenuDraft, PublishedProductSuggestionsMutation } from "@pizzaos/domain";
import { isDeepStrictEqual } from "node:util";

type Reject = (message: string) => never;
function fields(value: unknown, allowed: readonly string[], required: readonly string[], invalid: Reject): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) invalid("Suggerimenti del prodotto non validi.");
}
function id(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim()) && value.length <= 200 && !["__proto__", "constructor", "prototype"].includes(value);
}
function pairing(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 20 && value.every(id) && new Set(value).size === value.length;
}

/** Raw validation precedes any schema coercion and includes both expected and desired values. */
export function validatePublishedSuggestions(value: unknown, invalid: Reject): asserts value is PublishedProductSuggestionsMutation {
  fields(value, ["menuId", "productId", "changes"], ["menuId", "productId", "changes"], invalid);
  if (!id(value.menuId) || !id(value.productId)) invalid("Identificatore del menu o prodotto non valido.");
  fields(value.changes, ["recommendedDoughId", "pairingProductIds"], [], invalid);
  if (!Object.keys(value.changes).length) invalid("Nessun suggerimento da modificare.");
  for (const [key, change] of Object.entries(value.changes)) {
    fields(change, ["expected", "value"], ["expected", "value"], invalid);
    for (const item of [change.expected, change.value]) {
      if (key === "pairingProductIds" ? !pairing(item) : item !== null && !id(item)) invalid("Valore del suggerimento non valido.");
    }
  }
}

/** Updates only submitted suggestions, preserving every other published value and the source. */
export function applyPublishedSuggestions(source: MenuDraft, mutation: PublishedProductSuggestionsMutation, invalid: Reject, conflict: Reject, missing: Reject): MenuDraft {
  const menu = structuredClone(source);
  const product = menu.products.find(item => item.id === mutation.productId) ?? missing("Prodotto pubblicato non trovato.");
  const entry = product.pizza && [...menu.pizzaCatalog?.tastes ?? [], ...menu.pizzaCatalog?.formulas ?? []]
    .find(item => item.id === product.pizza?.sourceId);
  const changes = mutation.changes;
  if (changes.recommendedDoughId) {
    if (menu.products.some(parent => parent.meal?.included?.some(item => item.productId === product.id)
      || parent.meal?.steps.some(step => step.alternatives.some(item => item.productId === product.id)))) {
      invalid("L’impasto consigliato di una pizza usata in Menu o Box può incidere sul prezzo: modificalo nella bozza.");
    }
    if (!product.pizza) invalid("L’impasto consigliato si configura soltanto per le pizze.");
    const options = product.options.filter(option => option.pizza?.kind === "dough");
    const current = entry?.recommendedDoughId
      ?? options.find(option => option.id === product.pizza?.recommendedDoughOptionId)?.pizza?.sourceId ?? null;
    if (current !== changes.recommendedDoughId.expected) conflict("L’impasto consigliato è cambiato.");
    const selected = changes.recommendedDoughId.value;
    const allowed = new Set(product.groups?.filter(group => group.kind === "dough").flatMap(group => group.optionIds));
    const option = selected === null ? undefined : options.find(option => option.pizza?.sourceId === selected
      && (!product.groups || allowed.has(option.id)));
    if (selected !== null && (!option || entry && (!entry.doughIds.includes(selected) || !menu.pizzaCatalog?.doughs.some(dough => dough.id === selected)))) {
      invalid("Scegli un impasto consigliato fra quelli ammessi dal prodotto.");
    }
    if (entry) {
      if (selected === null) delete entry.recommendedDoughId;
      else entry.recommendedDoughId = selected;
    }
    if (!product.pizza) invalid("Pizza non valida.");
    if (selected === null || entry?.standardDoughId === selected) delete product.pizza.recommendedDoughOptionId;
    else product.pizza.recommendedDoughOptionId = option!.id;
  }
  if (changes.pairingProductIds) {
    const current = entry?.pairingProductIds ?? product.pairingProductIds ?? [];
    if (!isDeepStrictEqual(current, changes.pairingProductIds.expected)) conflict("Gli abbinamenti consigliati sono cambiati.");
    const selected = changes.pairingProductIds.value;
    if (selected.some(id => id === product.id || !menu.products.some(item => item.id === id))) invalid("Scegli altri prodotti presenti nel menu pubblicato.");
    if (selected.length) {
      product.pairingProductIds = [...selected];
      if (entry) entry.pairingProductIds = [...selected];
    } else {
      delete product.pairingProductIds;
      if (entry) delete entry.pairingProductIds;
    }
  }
  return menu;
}
