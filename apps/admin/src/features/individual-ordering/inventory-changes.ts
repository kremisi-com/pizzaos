import type { ExpectedChange, IndividualIngredient, IndividualStore, IngredientChanges, InventoryExtraDetails, InventoryMutation } from "@pizzaos/domain";
import { sameStoreValue } from "./store-comparison";

const emptyFood = { contains: [], mayContain: [] };

export function storeConflict(): Error & { code: "revision_conflict" } {
  return Object.assign(new Error("La configurazione è cambiata. Ricarica la sede e ripeti la modifica."), { code: "revision_conflict" as const });
}

export function rebaseStoreValue<T>(local: T, submitted: T, saved: T): T {
  if (sameStoreValue(local, submitted)) return saved;
  if (!sameStoreValue(saved, submitted) && !sameStoreValue(saved, local)) throw storeConflict();
  return local;
}

function details(ingredient: IndividualIngredient): InventoryExtraDetails | null {
  return ingredient.extra ? {
    enabled: ingredient.extra.enabled, priceCents: ingredient.extra.priceCents, dose: ingredient.extra.dose
  } : null;
}

function difference<T>(expected: T, value: T): ExpectedChange<T> | undefined {
  return sameStoreValue(expected, value) ? undefined : { expected, value };
}

/** Describes only intentional edits; default food information is not a bulk edit. */
export function inventoryChanges(original: IndividualStore, draft: IndividualStore): InventoryMutation {
  const updates: InventoryMutation["updates"][number][] = [];
  const creations: IndividualIngredient[] = [];
  const extraOrder: NonNullable<InventoryMutation["extraOrder"]>[number][] = [];
  for (const ingredient of draft.ingredients) {
    const before = original.ingredients.find(item => item.id === ingredient.id);
    if (!before) { creations.push(ingredient); continue; }
    const changes: IngredientChanges = {};
    const name = difference(before.name, ingredient.name);
    const unit = difference(before.unit ?? "pz", ingredient.unit ?? "pz");
    if (unit) changes.unit = unit;
    const productDose = difference(before.productDose ?? null, ingredient.productDose ?? null);
    if (productDose) changes.productDose = productDose;
    const stock = difference(before.stock, ingredient.stock);
    const preparation = difference(before.preparation ?? "in_cooking", ingredient.preparation ?? "in_cooking");
    const food = difference(before.food ?? emptyFood, ingredient.food ?? emptyFood);
    const extra = difference(details(before), details(ingredient));
    if (name) changes.name = name;
    if (stock) changes.stock = stock;
    if (preparation) changes.preparation = preparation;
    if (food) changes.food = food;
    if (extra) changes.extra = extra;
    if (Object.keys(changes).length) updates.push({ ingredientId: ingredient.id, ...(before.unit && before.unit !== "pz" && (stock || productDose || extra) ? { expectedUnit: before.unit } : {}), changes });
    if (ingredient.extra?.order !== undefined && before.extra?.order !== ingredient.extra.order) {
      extraOrder.push({ ingredientId: ingredient.id, expected: before.extra?.order ?? null, value: ingredient.extra.order });
    }
  }
  return { updates, creations, ...(updates.some(item => item.changes.unit) ? { expectedRevision: original.configurationRevision } : {}), ...(extraOrder.length ? { extraOrder } : {}) };
}

/** Rebase each ingredient field so unrelated server consumption survives queued edits. */
export function rebaseIngredients(local: readonly IndividualIngredient[], submitted: readonly IndividualIngredient[], saved: readonly IndividualIngredient[]): IndividualIngredient[] {
  const result: IndividualIngredient[] = [];
  for (const ingredient of local) {
    const before = submitted.find(item => item.id === ingredient.id);
    const canonical = saved.find(item => item.id === ingredient.id);
    if (!canonical) {
      if (!before) result.push(ingredient);
      else if (!sameStoreValue(ingredient, before)) {
        // Keep the old baseline and draft; never turn a remote deletion into a creation.
        throw storeConflict();
      }
      continue;
    }
    if (!before) { result.push(ingredient); continue; }
    const next = { ...canonical };
    if (before.unit !== canonical.unit && (ingredient.stock !== before.stock || ingredient.productDose !== before.productDose || !sameStoreValue(ingredient.extra, before.extra))) throw storeConflict();
    const unit = rebaseStoreValue(ingredient.unit ?? "pz", before.unit ?? "pz", canonical.unit ?? "pz");
    if (unit !== (canonical.unit ?? "pz")) next.unit = unit;
    next.name = rebaseStoreValue(ingredient.name, before.name, canonical.name);
    const dose = rebaseStoreValue(ingredient.productDose ?? null, before.productDose ?? null, canonical.productDose ?? null);
    if (dose !== (canonical.productDose ?? null)) next.productDose = dose;
    next.stock = rebaseStoreValue(ingredient.stock, before.stock, canonical.stock);
    const preparation = rebaseStoreValue(ingredient.preparation ?? "in_cooking", before.preparation ?? "in_cooking", canonical.preparation ?? "in_cooking");
    if (preparation !== (canonical.preparation ?? "in_cooking")) next.preparation = preparation;
    rebaseStoreValue(ingredient.food ?? emptyFood, before.food ?? emptyFood, canonical.food ?? emptyFood);
    if (!sameStoreValue(ingredient.food ?? emptyFood, before.food ?? emptyFood)) next.food = ingredient.food;
    rebaseStoreValue(details(ingredient), details(before), details(canonical));
    rebaseStoreValue(ingredient.extra?.order ?? null, before.extra?.order ?? null, canonical.extra?.order ?? null);
    const extra = sameStoreValue(details(ingredient), details(before)) ? details(canonical) : details(ingredient);
    const order = ingredient.extra?.order === before.extra?.order ? canonical.extra?.order : ingredient.extra?.order;
    next.extra = extra === null ? undefined : { ...extra, ...(order === undefined ? {} : { order }) };
    result.push(next);
  }
  for (const ingredient of saved) {
    if (!local.some(item => item.id === ingredient.id) && !submitted.some(item => item.id === ingredient.id)) result.push(ingredient);
  }
  return result;
}
