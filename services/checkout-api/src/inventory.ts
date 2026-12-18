import { isMeasureUnit, isQuantity } from "@pizzaos/domain";
import { isDeepStrictEqual } from "node:util";
import { isIngredientPreparation, type IndividualIngredient, type InventoryExtraDetails, type InventoryMutation } from "@pizzaos/domain";
import { validateMenuFood } from "./menu-catalog";

type Reject = (message: string) => never;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function fields(value: unknown, allowed: string[], required: string[], invalid: Reject): asserts value is Record<string, unknown> {
  if (!record(value) || Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) invalid("Campi del Magazzino non validi.");
}
function id(value: unknown, invalid: Reject): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 200 || ["__proto__", "constructor", "prototype"].includes(value)) invalid("Identificatore ingrediente non valido.");
}
function name(value: unknown, invalid: Reject): void {
  if (typeof value !== "string" || !value.trim() || value.length > 200) invalid("Nome ingrediente non valido.");
}
function whole(value: unknown, minimum: number, invalid: Reject): void {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > 100000000) invalid("Valore del Magazzino non valido.");
}
function stock(value: unknown, invalid: Reject): void { if (value !== null && !isQuantity(value)) invalid("Scorta non valida."); }
export function validateProductDose(value: unknown, invalid: Reject): void {
  if (value !== null && (!isQuantity(value) || value <= 0)) invalid("Dose non valida.");
}
function extra(value: unknown, invalid: Reject, withOrder = false): void {
  if (value === null && !withOrder) return;
  fields(value, ["enabled", "priceCents", "dose", ...(withOrder ? ["order"] : [])], ["enabled", "priceCents", "dose"], invalid);
  if (typeof value.enabled !== "boolean") invalid("Configurazione extra non valida.");
  if (value.priceCents !== null) whole(value.priceCents, 0, invalid);
  if (value.dose !== null && (!isQuantity(value.dose) || value.dose <= 0)) invalid("Dose non valida.");
  if (Object.hasOwn(value, "order")) whole(value.order, 0, invalid);
}
function ingredient(value: unknown, invalid: Reject): void {
  fields(value, ["id", "name", "stock", "productDose", "food", "extra", "preparation", "unit"], ["id", "name", "stock"], invalid);
  if (Object.hasOwn(value, "productDose")) validateProductDose(value.productDose, invalid);
  if (value.unit !== undefined && !isMeasureUnit(value.unit)) invalid("Unità non valida.");
  id(value.id, invalid); name(value.name, invalid); stock(value.stock, invalid);
  if (Object.hasOwn(value, "food")) validateMenuFood(value.food, invalid);
  if (Object.hasOwn(value, "extra")) extra(value.extra, invalid, true);
  if (Object.hasOwn(value, "preparation") && !isIngredientPreparation(value.preparation)) invalid("Preparazione ingrediente non valida.");
}

/** Validates raw runtime values before HTTP schemas can strip or coerce them. */
export function validateInventoryMutation(value: unknown, invalid: Reject): asserts value is InventoryMutation {
  fields(value, ["updates", "creations", "extraOrder", "expectedRevision"], ["updates", "creations"], invalid);
  if (!Array.isArray(value.updates) || value.updates.length > 1000 || !Array.isArray(value.creations) || value.creations.length > 1000) invalid("Modifiche del Magazzino non valide.");
  const updated = new Set<string>(); const created = new Set<string>();
  for (const update of value.updates) {
    fields(update, ["ingredientId", "changes", "expectedUnit", "expectedName", "formats"], ["ingredientId", "changes"], invalid);
    if (Object.hasOwn(update, "expectedName")) name(update.expectedName, invalid);
    id(update.ingredientId, invalid);
    if (update.expectedUnit !== undefined && !isMeasureUnit(update.expectedUnit)) invalid("Unità non valida.");
    if (updated.has(update.ingredientId)) invalid("Ingrediente duplicato.");
    updated.add(update.ingredientId);
    fields(update.changes, ["name", "stock", "productDose", "food", "extra", "preparation", "unit"], [], invalid);
    if (update.formats !== undefined) {
      if (!Array.isArray(update.formats) || !update.changes.unit || !update.changes.productDose) invalid("Formati non validi.");
      for (const entry of update.formats) {
        const keys = ["menuId", "formatId", "expected", "value"];
        fields(entry, keys, keys, invalid);
        id(entry.menuId, invalid);
        id(entry.formatId, invalid);
        if (!isQuantity(entry.expected) || !entry.expected || !isQuantity(entry.value) || !entry.value) invalid("Dose non valida.");
      }
    }
    if (!Object.keys(update.changes).length) invalid("Nessun campo ingrediente da modificare.");
    for (const [key, change] of Object.entries(update.changes)) {
      fields(change, ["expected", "value"], ["expected", "value"], invalid);
      for (const item of [change.expected, change.value]) {
        if (key === "name") name(item, invalid);
        else if (key === "productDose") validateProductDose(item, invalid);
        else if (key === "stock") stock(item, invalid);
        else if (key === "unit") { if (!isMeasureUnit(item)) invalid("Unità non valida."); }
        else if (key === "food") validateMenuFood(item, invalid);
        else if (key === "preparation") { if (!isIngredientPreparation(item)) invalid("Preparazione ingrediente non valida."); }
        else extra(item, invalid);
      }
    }
  }
  for (const creation of value.creations) {
    ingredient(creation, invalid);
    const creationId = (creation as IndividualIngredient).id;
    if (created.has(creationId) || updated.has(creationId)) invalid("Ingrediente duplicato.");
    created.add(creationId);
  }
  if (Object.hasOwn(value, "extraOrder")) {
    if (!Array.isArray(value.extraOrder) || value.extraOrder.length > 1000) invalid("Ordine extra non valido.");
    const ordered = new Set<string>();
    for (const entry of value.extraOrder) {
      fields(entry, ["ingredientId", "expected", "value"], ["ingredientId", "expected", "value"], invalid);
      id(entry.ingredientId, invalid);
      if (ordered.has(entry.ingredientId)) invalid("Ingrediente duplicato nell'ordine extra.");
      ordered.add(entry.ingredientId);
      if (entry.expected !== null) whole(entry.expected, 0, invalid); whole(entry.value, 0, invalid);
    }
  }
}

function commercialExtra(value: IndividualIngredient["extra"]): InventoryExtraDetails | null {
  if (!value) return null;
  return { enabled: value.enabled, priceCents: value.priceCents, dose: value.dose };
}

export function applyInventoryMutation(current: IndividualIngredient[], mutation: InventoryMutation, invalid: Reject, conflict: Reject, missing: Reject): IndividualIngredient[] {
  const result = structuredClone(current);
  const get = (ingredientId: string) => result.find(item => item.id === ingredientId) ?? missing("Ingrediente non trovato.");
  for (const update of mutation.updates) {
    const item = get(update.ingredientId);
    if (update.expectedName !== undefined && item.name !== update.expectedName) conflict("Il nome dell'ingrediente è cambiato.");
    const changes = update.changes;
    if ((changes.stock || changes.productDose || changes.extra) && (item.unit ?? "pz") !== (update.expectedUnit ?? "pz")) conflict("Unità modificata.");
    if (changes.unit) {
      if ((item.unit ?? "pz") !== changes.unit.expected) conflict("Unità modificata.");
      item.unit = changes.unit.value;
    }
    if (changes.preparation) {
      if ((item.preparation ?? "in_cooking") !== changes.preparation.expected) conflict("La preparazione abituale è cambiata.");
      item.preparation = changes.preparation.value;
    }
    if (changes.name) {
      if (item.name !== changes.name.expected) conflict("Il nome dell'ingrediente è cambiato.");
      item.name = changes.name.value;
    }
    if (changes.productDose) {
      if ((item.productDose ?? null) !== changes.productDose.expected) conflict("La quantità necessaria per prodotto è cambiata.");
      item.productDose = changes.productDose.value;
    }
    if (changes.stock) {
      if (item.stock !== changes.stock.expected) conflict("La scorta dell'ingrediente è cambiata.");
      item.stock = changes.stock.value;
    }
    if (changes.food) {
      if (!isDeepStrictEqual(item.food ?? { contains: [], mayContain: [] }, changes.food.expected)) conflict("Le informazioni alimentari sono cambiate.");
      item.food = structuredClone(changes.food.value);
    }
    if (changes.extra) {
      if (!isDeepStrictEqual(commercialExtra(item.extra), changes.extra.expected)) conflict("La configurazione extra è cambiata.");
      if (changes.extra.value === null) delete item.extra;
      else item.extra = { ...structuredClone(changes.extra.value), ...(item.extra?.order !== undefined ? { order: item.extra.order } : {}) };
    }
  }
  for (const creation of mutation.creations) {
    if (result.some(item => item.id === creation.id)) conflict("L'identificatore ingrediente è già presente.");
    result.push(structuredClone(creation));
  }
  for (const entry of mutation.extraOrder ?? []) {
    const item = get(entry.ingredientId);
    const original = current.find(ingredient => ingredient.id === entry.ingredientId);
    if ((original?.extra?.order ?? null) !== entry.expected) conflict("L'ordine degli extra è cambiato.");
    if (!item.extra) invalid("L'ingrediente non è configurato come extra.");
    item.extra.order = entry.value;
  }
  if (result.length > 1000) invalid("Troppi ingredienti nel Magazzino.");
  return result;
}
