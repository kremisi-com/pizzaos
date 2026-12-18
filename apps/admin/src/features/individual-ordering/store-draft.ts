import type { IndividualStore } from "@pizzaos/domain";
import type { Reconciliation, SaveFailure } from "../autosave";
import { inventoryChanges, rebaseIngredients, rebaseStoreValue, storeConflict } from "./inventory-changes";
import { sameStoreValue } from "./store-comparison";

export function withIngredientFood(store: IndividualStore): IndividualStore {
  return { ...store, ingredients: store.ingredients.map(ingredient => ({ ...ingredient, food: ingredient.food ?? { contains: [], mayContain: [] } })) };
}

function metadata(key: keyof IndividualStore, store: IndividualStore): boolean {
  return ["reservedIngredients", "configurationRevision", "protectedOrderDates", "openingHours"].includes(key) || key === "slots" && Boolean(store.orderSchedule);
}

function field(store: IndividualStore, key: keyof IndividualStore): unknown {
  return key === "orderSchedule" ? store.orderSchedule?.services ?? store.orderSchedule?.days : store[key];
}

export function rebaseSavedStore(local: IndividualStore, submitted: IndividualStore, saved: IndividualStore): IndividualStore {
  const next = { ...saved };
  function apply<K extends keyof IndividualStore>(key: K) {
    if (key === "ingredients" || metadata(key, saved)) return;
    rebaseStoreValue(field(local, key), field(submitted, key), field(saved, key));
    if (!sameStoreValue(field(local, key), field(submitted, key))) next[key] = local[key];
  }
  (Object.keys({ ...local, ...submitted, ...saved }) as (keyof IndividualStore)[]).forEach(apply);
  next.ingredients = rebaseIngredients(local.ingredients, submitted.ingredients, saved.ingredients);
  if (next.orderSchedule && saved.orderSchedule) next.orderSchedule = { ...next.orderSchedule, revision: saved.orderSchedule.revision };
  return next;
}

export function classifyStoreFailure(failure: unknown): SaveFailure {
  if (failure && typeof failure === "object") {
    if ("code" in failure && failure.code === "revision_conflict") return "conflict";
    if ("uncertain" in failure && failure.uncertain === true || failure instanceof TypeError) return "uncertain";
  }
  return "failed";
}

/** A read only resolves the previous operation; it never replaces its preconditions. */
export function reconcileStoreChanges(current: IndividualStore, original: IndividualStore, draft: IndividualStore, inventory: boolean): Reconciliation<IndividualStore> {
  const checks: { expected: boolean; desired: boolean }[] = [];
  if (inventory) {
    const mutation = inventoryChanges(original, draft);
    for (const update of mutation.updates) {
      const item = current.ingredients.find(ingredient => ingredient.id === update.ingredientId);
      for (const key of ["name", "stock", "productDose", "unit", "preparation", "food", "extra"] as const) {
        const change = update.changes[key];
        if (!change) continue;
        let value: unknown = item?.[key];
        if (key === "productDose" && item) {
          if ((item.unit ?? "pz") !== (update.expectedUnit ?? "pz")) return { kind: "conflict", error: storeConflict() };
          value ??= null;
        }
        if (key === "unit" && item) value ??= "pz";
        if (key === "preparation" && item) value ??= "in_cooking";
        if (key === "food" && item) value ??= { contains: [], mayContain: [] };
        if (key === "extra" && item) value = item.extra ? { enabled: item.extra.enabled, priceCents: item.extra.priceCents, dose: item.extra.dose } : null;
        checks.push({ expected: Boolean(item) && sameStoreValue(value, change.expected), desired: Boolean(item) && sameStoreValue(value, change.value) });
      }
    }
    for (const creation of mutation.creations) {
      const item = current.ingredients.find(ingredient => ingredient.id === creation.id);
      checks.push({ expected: !item, desired: Boolean(item) && sameStoreValue(item, creation) });
    }
    for (const entry of mutation.extraOrder ?? []) {
      const item = current.ingredients.find(ingredient => ingredient.id === entry.ingredientId);
      checks.push({ expected: Boolean(item) && (item?.extra?.order ?? null) === entry.expected, desired: item?.extra?.order === entry.value });
    }
  } else {
    for (const key of Object.keys({ ...original, ...draft }) as (keyof IndividualStore)[]) {
      if (["ingredients", "products", "menu"].includes(key) || metadata(key, draft) || sameStoreValue(field(original, key), field(draft, key))) continue;
      checks.push({ expected: sameStoreValue(field(current, key), field(original, key)), desired: sameStoreValue(field(current, key), field(draft, key)) });
    }
  }
  if (checks.every(check => check.desired)) return { kind: "confirmed", value: current };
  if (checks.every(check => check.expected)) return { kind: "unapplied" };
  return { kind: "conflict", error: storeConflict() };
}
