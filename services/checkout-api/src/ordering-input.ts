import {
  isIngredientPreparation, isMeasureUnit, isQuantity, isStoreLogoCrop, productType, type IndividualActor,
  type IndividualCart, type IndividualErrorCode, type IndividualLine, type IndividualStore
} from "@pizzaos/domain";
import { priceTokenValid } from "./cart-prices";
import { preparationIngredientIds, validateIngredientPreparation } from "./ingredient-preparation";
import { validateProductDose } from "./inventory";
import { validateMenuFood, validateMenuSelections } from "./menu-catalog";
import { OrderingError } from "./ordering-error";
import { validateMealSelections } from "./product-types";
import { normalizePromotionSelection } from "./promotions/selection";
import { storeAddressLimit } from "./store-address";
import { isStoreClientPalette } from "./store-client-palette";

export function fail(code: IndividualErrorCode, message: string): never { throw new OrderingError(code, message); }
export function invalid(message: string): never { return fail("invalid_input", message); }
export function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
export function text(value: unknown, maximum = 200, allowEmpty = false): asserts value is string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || value.length > maximum) fail("invalid_input", "Testo mancante o non valido.");
}
export function identifier(value: unknown): asserts value is string {
  text(value);
  if (["__proto__", "constructor", "prototype"].includes(value)) fail("invalid_input", "Identificatore non valido.");
}
export function integer(value: unknown, minimum = 0): asserts value is number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) fail("invalid_input", "Numero non valido.");
}
function coordinate(value: unknown, limit: number): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) fail("invalid_input", "Coordinate non valide.");
}
export function unique(ids: string[]) { if (new Set(ids).size !== ids.length) fail("invalid_input", "Identificatori duplicati."); }
export function email(value: unknown): string {
  text(value, 320);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail("invalid_input", "Indirizzo email non valido.");
  return value.trim().toLowerCase();
}

export function authenticated(actor: IndividualActor | null): IndividualActor {
  if (!actor) fail("unauthorized", "Accedi per continuare.");
  text(actor.id); email(actor.email); text(actor.name, 300);
  return actor;
}

function recipeValid(recipe: unknown, ingredientIds: Set<string>): asserts recipe is Record<string, number | null> {
  if (!record(recipe)) fail("invalid_input", "Ricetta non valida.");
  for (const [id, quantity] of Object.entries(recipe)) {
    if (!ingredientIds.has(id)) fail("invalid_input", "Ingrediente della ricetta non presente.");
    if (quantity !== null && (!isQuantity(quantity) || quantity <= 0)) invalid("Dose non valida.");
  }
}
function validateStoreAppearance(store: IndividualStore) {
  if (store.headerImageId !== undefined && store.headerImageId !== null) identifier(store.headerImageId);
  if (store.logoImageId !== undefined && store.logoImageId !== null) identifier(store.logoImageId);
  if (store.clientPalette !== undefined && store.clientPalette !== null && !isStoreClientPalette(store.clientPalette)) invalid("Colori del client non validi.");
  if (store.logoBackgroundColor !== undefined && store.logoBackgroundColor !== null
    && (typeof store.logoBackgroundColor !== "string" || !/^#[a-f\d]{6}$/i.test(store.logoBackgroundColor))) invalid("Colore dello sfondo non valido.");
  if (store.logoCrop !== undefined && store.logoCrop !== null && !isStoreLogoCrop(store.logoCrop)) invalid("Ritaglio del logo non valido.");
}

function validateStoreContacts(store: IndividualStore) {
  if (store.contactEmail !== undefined && store.contactEmail !== "") email(store.contactEmail);
  if (store.contactPhone !== undefined) text(store.contactPhone, 100, true);
  if (store.publicInformation !== undefined) {
    const information = store.publicInformation;
    if (!record(information)) invalid("Informazioni pubbliche non valide.");
    for (const [key, value] of Object.entries(information)) {
      if (!["notice", "websiteUrl", "facebookUrl", "instagramUrl", "allergenNotice", "services", "paymentMethods"].includes(key)) {
        invalid("Campo delle informazioni pubbliche non valido.");
      }
      const link = key.endsWith("Url");
      text(value, link ? 2048 : 2000, true);
      if (link && value !== "") {
        let url: URL;
        try { url = new URL(value); } catch { invalid("Inserisci un link http o https valido."); }
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
          invalid("Inserisci un link http o https senza credenziali.");
        }
      }
    }
  }
}

function validateStockItem(ingredient: IndividualStore["ingredients"][number]) {
  if (!record(ingredient)) fail("invalid_input", "Ingrediente non valido.");
  identifier(ingredient.id); text(ingredient.name); if (ingredient.stock !== null && !isQuantity(ingredient.stock)) invalid("Scorta non valida.");
  if (ingredient.productDose !== undefined) validateProductDose(ingredient.productDose, invalid);
  if (ingredient.unit !== undefined && !isMeasureUnit(ingredient.unit)) invalid("Unità non valida.");
  if (ingredient.preparation !== undefined && !isIngredientPreparation(ingredient.preparation)) invalid("Preparazione ingrediente non valida.");
  if (ingredient.food !== undefined) validateMenuFood(ingredient.food, invalid);
  if (ingredient.extra !== undefined) {
    if (!record(ingredient.extra) || Object.keys(ingredient.extra).some(key => !["enabled", "priceCents", "dose", "order"].includes(key))
      || typeof ingredient.extra.enabled !== "boolean") invalid("Configurazione extra del Magazzino non valida.");
    if (ingredient.extra.priceCents !== null) integer(ingredient.extra.priceCents);
    if (ingredient.extra.dose !== null) { if (!isQuantity(ingredient.extra.dose) || ingredient.extra.dose <= 0) invalid("La dose extra deve essere positiva."); }
    if (ingredient.extra.order !== undefined) integer(ingredient.extra.order);
  }
}

function validateCatalogProduct(
  product: IndividualStore["products"][number], ids: Set<string>, allowIncompleteProductNames: boolean
) {
  if (!record(product)) fail("invalid_input", "Prodotto non valido.");
  if (Object.hasOwn(product, "standaloneAvailable")) invalid("La disponibilità di acquisto singolo è calcolata dalle categorie del menu.");
  if (product.sandwich?.mealIncludedDough !== undefined) invalid("Il prezzo del pane incluso è calcolato dalla configurazione dei panini.");
  if (product.pizza?.mealIncludedDough !== undefined) invalid("Il prezzo dell'impasto incluso è calcolato dal catalogo pizza.");
  identifier(product.id); text(product.name, 200, allowIncompleteProductNames); text(product.description, 2000, true); integer(product.priceCents);
  if (typeof product.available !== "boolean" || !Array.isArray(product.options) || !Array.isArray(product.allergens)) fail("invalid_input", "Prodotto incompleto.");
  product.allergens.forEach(allergen => text(allergen)); recipeValid(product.ingredients, ids);
  validateIngredientPreparation(product.ingredientPreparation, preparationIngredientIds(product), invalid);
  for (const option of product.options) {
    if (!record(option)) invalid("Opzione prodotto non valida.");
    identifier(option.id); text(option.name, 200, allowIncompleteProductNames); integer(option.priceCents, product.pizza || productType(product) === "sandwich" && product.sandwich && option.sandwich ? -Number.MAX_SAFE_INTEGER : 0); recipeValid(option.ingredients, ids);
  }
  unique(product.options.map(option => option.id));
}

function validateServiceBands(store: IndividualStore) {
  for (const slot of store.slots) {
    identifier(slot.id); text(slot.startsAt); integer(slot.capacity);
    if (!Number.isFinite(Date.parse(slot.startsAt))) fail("invalid_input", "Orario fascia non valido.");
  }
  let lastDistance = -1;
  for (const band of store.deliveryBands) {
    if (typeof band.upToKm !== "number" || !Number.isFinite(band.upToKm) || band.upToKm < 0 || band.upToKm <= lastDistance || band.upToKm > 1000) fail("invalid_input", "Fasce di distanza non valide o non ordinate.");
    integer(band.feeCents); integer(band.minimumCents); lastDistance = band.upToKm;
  }
}

export function validateStoreConfiguration(store: IndividualStore, allowIncompleteProductNames = false): void {
  if (!record(store)) fail("invalid_input", "Configurazione sede non valida.");
  identifier(store.id); text(store.name); coordinate(store.latitude, 90); coordinate(store.longitude, 180);
  if (store.address !== undefined) text(store.address, storeAddressLimit);
  validateStoreAppearance(store);
  if (store.timeZone !== undefined) {
    text(store.timeZone, 100);
    try { new Intl.DateTimeFormat("it-IT", { timeZone: store.timeZone }).format(); }
    catch { fail("invalid_input", "Fuso orario della sede non valido."); }
  }
  validateStoreContacts(store);
  if (store.outOfStockBehavior !== undefined && !["allow", "disable", "hide"].includes(store.outOfStockBehavior)) {
    invalid("Comportamento dei prodotti esauriti non valido.");
  }
  if (typeof store.acceptingOrders !== "boolean" || !Array.isArray(store.ingredients) || !Array.isArray(store.products)
    || !Array.isArray(store.slots) || !Array.isArray(store.deliveryBands)) fail("invalid_input", "Configurazione sede incompleta.");
  if (store.products.length > 500 || store.ingredients.length > 1000 || store.slots.length > 5000 || store.deliveryBands.length > 100) fail("invalid_input", "Configurazione troppo grande.");
  for (const ingredient of store.ingredients) validateStockItem(ingredient);
  unique(store.ingredients.map(item => item.id)); unique(store.products.map(item => item.id)); unique(store.slots.map(item => item.id));
  const ids = new Set(store.ingredients.map(item => item.id));
  for (const product of store.products) validateCatalogProduct(product, ids, allowIncompleteProductNames);
  validateServiceBands(store);
}

function validateCartLines(lines: IndividualLine[]) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100) fail("invalid_input", "Inserisci almeno un prodotto.");
  for (const line of lines) {
    if (!record(line)) fail("invalid_input", "Riga carrello non valida.");
    if (Object.keys(line).some(key => !["promotionActivationId", "kind", "productId", "quantity", "notes", "optionIds", "selections", "mealSelections"].includes(key))) fail("invalid_input", "Campi riga non validi.");
    if (line.promotionActivationId !== undefined) { identifier(line.promotionActivationId); if (line.quantity !== 1) invalid("Ogni promozione richiede una nuova attivazione."); }
    if (line.kind !== undefined && !["product", "pizza_taste", "pizza_formula"].includes(line.kind)) invalid("Tipo di riga non valido.");
    text(line.productId); integer(line.quantity, 1); text(line.notes, 1000, true);
    if (line.quantity > 100 || !Array.isArray(line.optionIds)) fail("invalid_input", "Quantità o opzioni non valide.");
    line.optionIds.forEach(id => text(id)); unique(line.optionIds);
    if (line.selections !== undefined) {
      if (line.optionIds.length) invalid("Usa un solo formato per le scelte prodotto.");
      validateMenuSelections(line.selections, invalid);
    }
    if (line.mealSelections !== undefined) {
      if (line.optionIds.length || line.selections?.length) invalid("Il Menu ammette solo le scelte delle proprie fasi.");
      validateMealSelections(line.mealSelections, invalid);
    }
  }
}

export function validCart(value: IndividualCart): void {
  if (!record(value)) fail("invalid_input", "Carrello non valido.");
  if (Object.keys(value).some(key => !["storeId", "notes", "deliveryInstructions", "mode", "slotId", "flexibleSlotId", "lines", "address", "benefits", "priceToken"].includes(key))) fail("invalid_input", "Campi carrello non validi.");
  if (value.priceToken !== undefined && !priceTokenValid(value.priceToken)) invalid("Sessione prezzi non valida.");
  if (value.benefits !== undefined) { try { normalizePromotionSelection(value.benefits); } catch { fail("invalid_input", "Selezione benefici non valida."); } }
  text(value.storeId); text(value.notes, 2000, true);
  if (value.deliveryInstructions !== undefined) {
    if (value.mode !== "delivery") fail("invalid_input", "Modalità non valida.");
    text(value.deliveryInstructions, 500, true);
  }
  if (value.mode !== "pickup" && value.mode !== "delivery") fail("invalid_input", "Modalità ordine non valida.");
  if (value.slotId !== null) text(value.slotId);
  if (value.flexibleSlotId !== undefined) {
    identifier(value.flexibleSlotId);
    if (value.slotId === null) invalid("Seleziona entrambe le fasce flessibili.");
  }
  validateCartLines(value.lines);
  if (value.mode === "delivery") {
    if (!record(value.address)) fail("invalid_input", "Inserisci l'indirizzo di consegna.");
    if (Object.keys(value.address).some(key => !["text", "latitude", "longitude", "coordinatesAt"].includes(key))) fail("invalid_input", "Indirizzo non valido.");
    if (value.address.coordinatesAt !== undefined && !Number.isSafeInteger(value.address.coordinatesAt)) fail("invalid_input", "Indirizzo non valido.");
    text(value.address.text, 1000); coordinate(value.address.latitude, 90); coordinate(value.address.longitude, 180);
  }
}

/** Shared strict row validation before a server-owned activation is created. */
export function validateIndividualLines(lines: IndividualLine[]): void {
  validateCartLines(lines);
}

export function cleanCart(cart: IndividualCart): IndividualCart {
  return {
    storeId: cart.storeId, mode: cart.mode, slotId: cart.slotId, notes: cart.notes,
    ...(cart.mode === "delivery" && cart.deliveryInstructions ? { deliveryInstructions: cart.deliveryInstructions } : {}),
    ...(cart.flexibleSlotId !== undefined ? { flexibleSlotId: cart.flexibleSlotId } : {}),
    lines: cart.lines.map(line => ({ ...(line.promotionActivationId ? { promotionActivationId: line.promotionActivationId } : {}), ...(line.kind ? { kind: line.kind } : {}), productId: line.productId, quantity: line.quantity, notes: line.notes, optionIds: [...line.optionIds].sort(),
      ...(line.selections !== undefined ? { selections: [...line.selections].sort((left, right) => left.optionId.localeCompare(right.optionId))
        .map(({ optionId, quantity }) => ({ optionId, quantity })) } : {}),
      ...(line.mealSelections !== undefined ? { mealSelections: [...line.mealSelections].sort((left, right) => left.stepId.localeCompare(right.stepId) || left.productId.localeCompare(right.productId))
        .map(({ stepId, productId, removedIngredientIds, notes, quantity, doughOptionId }) => ({ stepId, productId, removedIngredientIds: [...removedIngredientIds].sort(), notes,
          ...(doughOptionId !== undefined ? { doughOptionId } : {}),
          ...(quantity !== undefined ? { quantity } : {}) })) } : {}) })),
    ...(cart.benefits && (cart.benefits.couponCodes.length || cart.benefits.redeemReward) ? { benefits: normalizePromotionSelection(cart.benefits) } : {}),
    ...(cart.mode === "delivery" && cart.address ? { address: { text: cart.address.text, latitude: cart.address.latitude, longitude: cart.address.longitude, ...(cart.address.coordinatesAt === undefined ? {} : { coordinatesAt: cart.address.coordinatesAt }) } } : {})
  };
}
