import { currentDeliveryCoordinates } from "@pizzaos/domain";
import { applyUnitChange } from "./inventory-unit";
import { inventoryPlan, type InventoryInput } from "./inventory-import";
import { addQuantity, compatibleUnits, convertQuantity, isQuantity, isMeasureUnit } from "@pizzaos/domain";
import { checkEdit, withoutOrder, extraProduction, editImpact, applyOperatorEdit } from "./operator-edit";
import type { OperatorOrderInput, OperatorOrderPreview } from "@pizzaos/domain";
import { requireCurrentDocuments } from "./customer-documents";
import { lookupOperatorContact } from "./operator-contact";
import { localTime as orderLocalTime } from "./planning-time";
import { ownsMenuImages } from "./menu-images";
import { localTime, nextShiftCheck } from "./planning-time";
import { validCoordinates } from "@pizzaos/routing";
import type { DeliveryOrderingState } from "./delivery/delivery-service";
import { rebalanceReady, assignReadyOrder, createOperationalBoardService, operationalOrderView } from "./operational-board";
import { isStoreClientPalette } from "./store-client-palette";
import { activationIn, activatedProducts, activePublicOffer, cartOfferPrincipals, offerCollection, offerPublicationImpact, promotionBasePrice, suspendInvalidOffers, validateOfferLines } from "./store-promotions/state";
import { applyInventoryMutation, validateInventoryMutation, validateProductDose } from "./inventory";
import { preparationIngredientIds, validateIngredientPreparation } from "./ingredient-preparation";
import { applyPublishedSuggestions, validatePublishedSuggestions } from "./published-product-suggestions";
import { ensureMenuChangesApplied, updateMenuSource } from "./published-menu";
import { validateStoreProfileInput } from "./store-profile";
import { ingredientRemovalPlan, ingredientRemovalSources, removeIngredientOffers } from "./ingredient-removal";
import { validStoredHeader } from "./store-header-image";
import { prepareSandwichMenu } from "./sandwich-bread";
import { preparePizzaMenu } from "./pizza-catalog";
import { assertIndividualCartState } from "./group/group-service";
import { applyPriceCatalog, linePrices, lockedLinePrice, newPriceWindow, priceTokenValid, priceView, priceWindowKey, PRICE_EXTENSION_MS, rememberFirstOffer, reviewPriceLine } from "./cart-prices";
import type { PriceCatalog, PriceWindow } from "./cart-prices";
import { applyOperatorDispatch, readOperatorDispatch } from "./delivery/delivery-service";
import { inventoryWithDoses, withProductDoses } from "./product-dose";
import { inventoryExtraProducts } from "./inventory-extras";
import { catalogBundleAvailable } from "./catalog-bundle-availability";
import { normalizeProductTypes, validateImmutableProductTypes, validateMealSelections, validateProductType } from "./product-types";
import { bypassStock, hasZeroStock, trackedRecipe } from "./stock-availability";
import { cartAvailabilityIssues, type PricedAvailabilityLine } from "./cart-availability";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { fulfillmentWindow, createDefaultWeeklyOrderSchedule, isCatalogBundle, isIngredientPreparation, isOrderingSubdomain, isStoreLogoCrop, mealIncludedDoughOptionId, productType, resolveMealComposition, resolveMenuComposition, syncPizzaInventory } from "@pizzaos/domain";
import type {
  IndividualActor, IndividualCart, IndividualCheckoutResult, IndividualErrorCode,
  IndividualOrder, IndividualProduct, IndividualQuote, IndividualSlot, IndividualStore, MenuDraft, MenuWorkspace, IndividualAction, IndividualAddition, IndividualAdditionQuote, IndividualLine
} from "@pizzaos/domain";
import type { SandboxOrderKey, RiderOrderingService, OrderingServiceOptions, OrderingState, ProviderPayment, ProviderRefund, GroupCanonicalContext, GroupOrderingCapability } from "./ordering-contract";
import { normalizePromotionSelection } from "./promotions/selection";
import { flexiblePricing } from "./flexible-pricing";
import { addressConfirmation, readAddressConfirmation, storeAddressLimit, storeLocationKey } from "./store-address";
import {
  initialMenuWorkspace, normalizeFoodPreferences, validateDraftHeader, validateMenuDraft, validateMenuFood, validateMenuSelections
} from "./menu-catalog";
import type { OperationalRoadTime } from "./operational-planning";
import { planner, windows } from "./delivery-planning";
import { operatorCapacity } from "./operator-capacity";
import {observeDemand,attachDemandOrder,requestedLoad} from "./checkout-demand";
import { manualFit, ovenUnits, snapshotOven } from "./oven-capacity";
import { isDeepStrictEqual } from "node:util";
import { activateOrderCalendar, normalizeOrderSchedule, protectCalendarChanges, protectedOrderDates, upcomingOrderSlots } from "./order-calendar";
import { storeConfigurationVersion } from "./store-configuration-version";
import { validStoredLogo } from "./store-logo-image";
import type { JobOutcome } from "./jobs/contract";
import { paymentRetryDelay } from "./jobs/retry";
import { duplicateStore } from "./store-duplication";
import { readOrdering } from "./ordering-read";
import { orderingCommercialRevision, scopedAvailability, selectionAt } from "./ordering-scope";
import { orderingSelectionError } from "./ordering-selection";
import type { OrderingReservationPlan, OrderingSelection } from "./ordering-selection";

interface Reservation { ingredients: Record<string, number>; slotId: string; }
interface State extends OrderingState {
  reservations?: Record<string, Reservation>;
  groupAdditionRefundRequests?: Record<string, { fingerprint: string; additionIds: string[] }>;
  groupCheckouts?: Record<string, GroupCanonicalContext>;
  additionIdempotency?: Record<string, { hash: string; orderId: string; additionId: string }>;
}

function providerCancellationConfirmed(state: Pick<OrderingState, "providerCancellationConfirmations">, intentId: string | null | undefined): boolean {
  return typeof intentId === "string" && state.providerCancellationConfirmations?.[intentId] === true;
}
function failedPaymentNeedsReconciliation(state: Pick<OrderingState, "providerCancellationConfirmations">, payment: Pick<IndividualOrder, "payment" | "providerIntentId">, forceRead = false): boolean {
  return payment.payment === "failed" && Boolean(payment.providerIntentId) && (forceRead || !providerCancellationConfirmed(state, payment.providerIntentId));
}
function observeProviderCancellation(state: OrderingState, payment: ProviderPayment): void {
  if (payment.status === "cancelled") (state.providerCancellationConfirmations ??= {})[payment.id] = true;
  else if (state.providerCancellationConfirmations) delete state.providerCancellationConfirmations[payment.id];
}

import { OrderingError } from "./ordering-error";
import { mcpFingerprint, mcpPreviewSignature, mcpStoreWrite } from "./mcp/write-context";
import type { MenuImportInput } from "./mcp/demo-contract";
export { OrderingError } from "./ordering-error";
import { requireRestaurantOrderAccess } from "./restaurant-order-access";
import { changeClassification, changeCustomerTag, classification, containsGoldenProduct, individualClassification, referencesGoldenProduct, restrictedLine } from "./customer-classification";

function fail(code: IndividualErrorCode, message: string): never { throw new OrderingError(code, message); }
function invalid(message: string): never { return fail("invalid_input", message); }
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function text(value: unknown, maximum = 200, allowEmpty = false): asserts value is string {
  if (typeof value !== "string" || (!allowEmpty && !value.trim()) || value.length > maximum) fail("invalid_input", "Testo mancante o non valido.");
}
function identifier(value: unknown): asserts value is string {
  text(value);
  if (["__proto__", "constructor", "prototype"].includes(value)) fail("invalid_input", "Identificatore non valido.");
}
function integer(value: unknown, minimum = 0): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < minimum) fail("invalid_input", "Numero non valido.");
}
function coordinate(value: unknown, limit: number): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > limit) fail("invalid_input", "Coordinate non valide.");
}
function unique(ids: string[]) { if (new Set(ids).size !== ids.length) fail("invalid_input", "Identificatori duplicati."); }
function email(value: unknown): string {
  text(value, 320);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail("invalid_input", "Indirizzo email non valido.");
  return value.trim().toLowerCase();
}
function hash(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
function copy<T>(value: T): T { return structuredClone(value); }
function getStore(state: OrderingState, id: string): OrderingState["stores"][string] {
  text(id);
  const store = Object.hasOwn(state.stores, id) ? state.stores[id] : undefined;
  if (!store) fail("not_found", "Sede non trovata.");
  return store;
}
function getOrder(state: OrderingState, id: string): OrderingState["orders"][string] {
  text(id);
  if (state.__context && !state.__context.loadedOrderIds.has(id) && !state.__context.createdOrderIds.has(id)) throw orderingSelectionError();
  const order = Object.hasOwn(state.orders, id) ? state.orders[id] : undefined;
  if (!order) fail("not_found", "Ordine non trovato.");
  return order;
}
function authenticated(actor: IndividualActor | null): IndividualActor {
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
export function validateStoreConfiguration(store: IndividualStore, allowIncompleteProductNames = false): void {
  if (!record(store)) fail("invalid_input", "Configurazione sede non valida.");
  identifier(store.id); text(store.name); coordinate(store.latitude, 90); coordinate(store.longitude, 180);
  if (store.address !== undefined) text(store.address, storeAddressLimit);
  if (store.headerImageId !== undefined && store.headerImageId !== null) identifier(store.headerImageId);
  if (store.logoImageId !== undefined && store.logoImageId !== null) identifier(store.logoImageId);
  if (store.clientPalette !== undefined && store.clientPalette !== null && !isStoreClientPalette(store.clientPalette)) invalid("Colori del client non validi.");
  if (store.logoBackgroundColor !== undefined && store.logoBackgroundColor !== null
    && (typeof store.logoBackgroundColor !== "string" || !/^#[a-f\d]{6}$/i.test(store.logoBackgroundColor))) invalid("Colore dello sfondo non valido.");
  if (store.logoCrop !== undefined && store.logoCrop !== null && !isStoreLogoCrop(store.logoCrop)) invalid("Ritaglio del logo non valido.");
  if (store.timeZone !== undefined) {
    text(store.timeZone, 100);
    try { new Intl.DateTimeFormat("it-IT", { timeZone: store.timeZone }).format(); }
    catch { fail("invalid_input", "Fuso orario della sede non valido."); }
  }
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
        try { url = new URL(value as string); } catch { invalid("Inserisci un link http o https valido."); }
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
          invalid("Inserisci un link http o https senza credenziali.");
        }
      }
    }
  }
  if (store.outOfStockBehavior !== undefined && !["allow", "disable", "hide"].includes(store.outOfStockBehavior)) {
    invalid("Comportamento dei prodotti esauriti non valido.");
  }
  if (typeof store.acceptingOrders !== "boolean" || !Array.isArray(store.ingredients) || !Array.isArray(store.products)
    || !Array.isArray(store.slots) || !Array.isArray(store.deliveryBands)) fail("invalid_input", "Configurazione sede incompleta.");
  if (store.products.length > 500 || store.ingredients.length > 1000 || store.slots.length > 5000 || store.deliveryBands.length > 100) fail("invalid_input", "Configurazione troppo grande.");
  for (const ingredient of store.ingredients) {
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
  unique(store.ingredients.map(item => item.id)); unique(store.products.map(item => item.id)); unique(store.slots.map(item => item.id));
  const ids = new Set(store.ingredients.map(item => item.id));
  for (const product of store.products) {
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
function validCart(value: IndividualCart): void {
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
  if (!Array.isArray(value.lines) || value.lines.length === 0 || value.lines.length > 100) fail("invalid_input", "Inserisci almeno un prodotto.");
  for (const line of value.lines) {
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
  if (value.mode === "delivery") {
    if (!record(value.address)) fail("invalid_input", "Inserisci l'indirizzo di consegna.");
    if (Object.keys(value.address).some(key => !["text", "latitude", "longitude", "coordinatesAt"].includes(key))) fail("invalid_input", "Indirizzo non valido.");
    if (value.address.coordinatesAt !== undefined && !Number.isSafeInteger(value.address.coordinatesAt)) fail("invalid_input", "Indirizzo non valido.");
    text(value.address.text, 1000); coordinate(value.address.latitude, 90); coordinate(value.address.longitude, 180);
  }
}
/** Shared strict row validation before a server-owned activation is created. */
export function validateIndividualLines(lines: IndividualLine[]): void {
  validCart({ storeId: "validation", lines, mode: "pickup", slotId: null, notes: "" });
}
function cleanCart(cart: IndividualCart): IndividualCart {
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
function describeFood(product: IndividualProduct, store: IndividualStore): IndividualProduct {
  const used = new Set([...Object.keys(product.ingredients), ...product.options.flatMap(option => Object.keys(option.ingredients))]);
  const preparation = Object.fromEntries([...preparationIngredientIds(product)].flatMap(id => {
    const mode = product.ingredientPreparation?.[id] ?? store.ingredients.find(item => item.id === id)?.preparation;
    return mode ? [[id, mode]] : [];
  }));
  return { ...product, ...(Object.keys(preparation).length ? { ingredientPreparation: preparation } : {}), foodIngredients: store.ingredients.filter(item => used.has(item.id))
    .map(({ id, name, food }) => ({ id, name, ...(food ? { food } : {}) })) };
}

/** Only the published category membership determines standalone sale; legacy stores have no restriction. */
function standaloneProductIds(store: IndividualStore): Set<string> | undefined {
  return store.menu ? new Set(store.menu.sections.filter(section => section.hidden !== true).flatMap(section => section.productIds)) : undefined;
}

export function publicProduct(product: IndividualProduct, store: IndividualStore, reserved: Record<string, number>): IndividualProduct {
  const remaining = new Map(store.ingredients.map(item => [item.id, bypassStock(item, store) ? Infinity : addQuantity(item.stock ?? 0, -(reserved[item.id] ?? 0))]));
  const removable = new Set(product.options.flatMap(option => option.removesIngredientIds ?? []));
  const specificRemovable = new Set(product.options.filter(option => !option.pizza).flatMap(option => option.removesIngredientIds ?? []));
  const ingredientPossible = (id: string, units: number | null) => remaining.has(id)
    && (units === null ? store.ingredients.some(item => item.id === id && (item.stock !== 0 || store.outOfStockBehavior === "allow")) : (remaining.get(id) ?? 0) >= units);
  const possible = (recipe: Record<string, number | null>, allowRemovals = false) => Object.entries(recipe).every(([id, units]) => ((allowRemovals && removable.has(id)) || ingredientPossible(id, units)));
  const base = Object.entries(product.ingredients).filter(([id]) => !removable.has(id));
  const managed = Boolean(store.menu || product.groups);
  const maxAvailable = managed && base.length ? Math.max(0, Math.min(...base.map(([id, units]) => units === null ? Infinity : Math.floor(Math.round((remaining.get(id) ?? 0) * 1000) / Math.round(units * 1000))))) : undefined;
  function optionPossible(option: IndividualProduct["options"][number]) {
    const component = option.pizza && ["dough", "base", "format"].includes(option.pizza.kind);
    if (product.pizza?.inventoryMode === "dough-format" && option.pizza?.kind === "dough") {
      return Object.keys(option.ingredients).every(id => product.options.some(candidate => {
        const format = candidate.pizza;
        if (format?.kind !== "format" || candidate.available === false) return false;
        const dose = format.doughQuantities && Object.hasOwn(format.doughQuantities, id) ? format.doughQuantities[id] : format.doughQuantity;
        return ingredientPossible(id, dose ?? null);
      }));
    }
    return Object.entries(option.ingredients).every(([id, units]) =>
      (component && specificRemovable.has(id) || ingredientPossible(id, units)));
  }
  const breadUnavailable = Boolean(product.sandwich && !product.options.some(option => option.sandwich && option.available !== false && optionPossible(option)));
  const zeroBlocked = store.outOfStockBehavior !== "allow" && hasZeroStock(product.ingredients, store);
  const soldOut = product.available && (breadUnavailable || zeroBlocked || base.some(([id, units]) => units !== null && (remaining.get(id) ?? 0) < units));
  const hiddenOptions = new Set(store.outOfStockBehavior === "hide"
    ? product.options.filter(option => hasZeroStock(option.ingredients, store)).map(option => option.id) : []);
  const includedDough = product.options.find(option => option.id === mealIncludedDoughOptionId(product));
  return { ...(managed ? describeFood(product, store) : product), available: product.available && !breadUnavailable && !zeroBlocked && possible(product.ingredients, true),
    ...(product.pizza && includedDough && hiddenOptions.has(includedDough.id) ? { pizza: { ...product.pizza,
      mealIncludedDough: { optionId: includedDough.id, priceCents: includedDough.priceCents } } } : {}),
    ...(product.sandwich && includedDough && hiddenOptions.has(includedDough.id) ? { sandwich: { ...product.sandwich,
      mealIncludedDough: { optionId: includedDough.id, priceCents: includedDough.priceCents } } } : {}),
    soldOut,
    ...(managed ? { baseIngredientIds: Object.keys(product.ingredients), ...(maxAvailable !== undefined && Number.isFinite(maxAvailable) ? { maxAvailable } : {}) } : {}),
    ...(product.groups ? { groups: product.groups.map(group => ({ ...group, optionIds: group.optionIds.filter(id => !hiddenOptions.has(id)) })) } : {}),
    pizzaRecipeSources: undefined, ingredients: {}, options: product.options.filter(option => !hiddenOptions.has(option.id)).map(option => ({ ...option,
      ...(option.pizza ? { pizza: { ...option.pizza, doughQuantity: undefined, doughQuantities: undefined } } : {}), ingredients: {},
      available: option.available !== false && optionPossible(option),
      ...(managed ? { ingredientIds: Object.keys(option.ingredients) } : {}) })) };
}

function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const radians = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * radians; const dLon = (b.longitude - a.longitude) * radians;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
function reservations(state: State): Record<string, Reservation> { return state.reservations ??= {}; }
function activeReservation(order: IndividualOrder): boolean { return !order.reservationReleased && order.status !== "completed" && order.status !== "cancelled"; }
function slotOccupied(order: IndividualOrder): boolean { return order.status !== "cancelled" && order.payment !== "failed"; }
function ingredientsReserved(state: State, storeId: string, excluded: string[] = []): Record<string, number> {
  const scoped = scopedAvailability(state, storeId);
  if (scoped) {
    const reserved = { ...scoped.reservedIngredients };
    for (const ownerId of excluded) for (const [ingredientId, quantity] of Object.entries(scoped.ownReservations[ownerId] ?? {})) {
      reserved[ingredientId] = addQuantity(reserved[ingredientId] ?? 0, -quantity);
      if (reserved[ingredientId] < 0) throw orderingSelectionError();
    }
    return reserved;
  }
  const result: Record<string, number> = {};
  const include = (recipe: Record<string, number>) => {
    for (const [id, quantity] of Object.entries(recipe)) result[id] = addQuantity(result[id] ?? 0, quantity);
  };
  for (const order of Object.values(state.orders)) {
    if (order.storeId !== storeId) continue;
    if (activeReservation(order)) include(reservations(state)[order.id]?.ingredients ?? {});
    for (const addition of order.additions ?? []) {
      if (!addition.applied && !addition.reservationReleased) include(reservations(state)[addition.id]?.ingredients ?? {});
    }
  }
  for (const [key, reservation] of Object.entries(state.groupReservations ?? {})) {
    if (reservation.storeId === storeId && !excluded.includes(key)) include(reservation.recipe);
  }
  return result;
}
function slotCount(state: State, storeId: string, slotId: string): number {
  const scoped = scopedAvailability(state, storeId);
  if (scoped) {
    if (!scoped.slotIds.has(slotId)) throw orderingSelectionError();
    return scoped.slotOccupancy[slotId] ?? 0;
  }
  return Object.values(state.orders).filter(order => order.storeId === storeId && fulfillmentWindow(order).slotId === slotId && slotOccupied(order)).length;
}
function changed(order: IndividualOrder): void { order.revision += 1; }
function release(order: IndividualOrder): void { order.reservationReleased = true; order.reservationExpiresAt = null; order.acceptanceDeadline = null; }

export function createOrderingService(options: OrderingServiceOptions): RiderOrderingService {
  const now = options.now ?? (() => new Date()); const id = options.id ?? randomUUID;
  const reservationMs = options.reservationMs ?? 10 * 60_000;
  if (!Number.isSafeInteger(reservationMs) || reservationMs <= 0) fail("invalid_input", "Durata riserva non valida.");
  const superadmins = new Set(options.superadminEmails.map(value => email(value)));
  const transact = <T>(work: (state: State) => T | Promise<T>, selection: OrderingSelection) => options.repository.transact(state => work(state), selectionAt(selection, now));
  const read = <T>(work: (state: State) => T | Promise<T>, selection: OrderingSelection) => readOrdering(options.repository, work, selectionAt(selection, now));
  function checkCoordinateAge(cart: IndividualCart) {
    if (cart.mode === "delivery" && cart.address && (options.requireCoordinateTime || cart.address.coordinatesAt !== undefined)
        && !currentDeliveryCoordinates(cart.address.coordinatesAt, now().getTime())) fail("invalid_input", "Indirizzo non valido.");
  }
  async function prepareRoads(cart:IndividualCart) {
    checkCoordinateAge(cart);
    if(!options.checkoutRoads || cart.mode!=="delivery" || !cart.address)return;
    const origin=await read(state=>{
      const store=getStore(state,cart.storeId);
      const access=state.__context?.restaurantAccess?.[store.id];
      if(!store.orderSchedule?.services || (access && (!access.published||!access.open)) ||
        !cart.lines.length || cart.lines.some(line=>!store.products.some(p=>p.id===line.productId && p.available)) ||
        !store.acceptingOrders || store.siteVisibility?.hidden || !store.operationalSettings?.planning?.enabled ||
        !store.deliveryBands.some(b=>distanceKm(store,cart.address!)<=b.upToKm))return;
      return {latitude:store.latitude,longitude:store.longitude};
    },{kind:"stores",operation:"catalogs",storeIds:[cart.storeId]});
    if(origin)return options.checkoutRoads(origin,cart.address);
  }
  async function readCatalog<T>(storeIds: string[] | undefined, work: (state: State) => T): Promise<T> {
    const selection: OrderingSelection = { kind: "stores", operation: "catalogs", storeIds };
    const result = await read(state => {
      const stores = storeIds ? storeIds.flatMap(storeId => Object.hasOwn(state.stores, storeId) ? [state.stores[storeId]] : []) : Object.values(state.stores);
      const missingCalendars = options.activateOrderCalendar ? stores.filter(store => !store.orderSchedule).map(store => store.id) : [];
      if (missingCalendars.length) return { requiresWrite: true, storeIds: missingCalendars } as const;
      return { requiresWrite: false, value: work(state) } as const;
    }, selection);
    if (!result.requiresWrite) return result.value;
    for (const storeId of result.storeIds) await transact(state => {
      ensureCalendar(state, getStore(state, storeId), now().getTime());
    }, { kind: "store", operation: "save", storeId });
    return read(work, selection);
  }
  const inFlight = new Map<string, Promise<IndividualCheckoutResult>>();
  const refundInFlight = new Map<string, Promise<void>>();
  const additionInFlight = new Map<string, Promise<IndividualCheckoutResult>>();
  const additionRefundInFlight = new Map<string, Promise<void>>();
  function isSuper(actor: IndividualActor | null | undefined) { return Boolean(actor && superadmins.has(actor.email.trim().toLowerCase())); }
  function member(state: State, actor: IndividualActor | null | undefined, storeId: string) {
    return isSuper(actor) || Boolean(actor && state.memberships.some(item => item.storeId === storeId && item.email.toLowerCase() === actor.email.trim().toLowerCase()));
  }
  function operator(state: State, actor: IndividualActor | null, storeId: string) {
    authenticated(actor); getStore(state, storeId);
    if (!member(state, actor, storeId)) fail("forbidden", "Non hai accesso a questa sede.");
  }
  function prepareDraft(store: IndividualStore, current: MenuWorkspace, input: MenuDraft) {
    validateDraftHeader(input, invalid);
    if (input.id === current.published.id) invalid("Duplica il menu pubblicato per modificarlo.");
    validateImmutableProductTypes(input, current, invalid);
    store = { ...store, ingredients: inventoryWithDoses(store) };
    let draft = preparePizzaMenu(input, new Set(store.ingredients.map(item => item.id)), invalid, false, store.ingredients);
    draft = prepareSandwichMenu(draft, store.ingredients, invalid);
    validateStoreConfiguration({ ...store, products: draft.products }, true);
    draft = normalizeProductTypes(draft, store.ingredients);
    validateStoreConfiguration({ ...store, products: draft.products }, true);
    validateMenuDraft(draft, store, invalid);
    return draft;
  }
  function preparePublishedDraft(store: IndividualStore, input: MenuDraft) {
    store = { ...store, ingredients: inventoryWithDoses(store) };
    let draft = preparePizzaMenu(input, new Set(store.ingredients.map(item => item.id)), invalid, true, store.ingredients);
    draft = prepareSandwichMenu(draft, store.ingredients, invalid, true);
    validateStoreConfiguration({ ...store, products: draft.products });
    if (draft.products.some(product => productType(product) === "sandwich")) for (const item of store.ingredients.filter(item => item.extra?.enabled)) {
      if (item.extra?.priceCents == null) invalid(`«${item.name}»: verifica il prezzo extra nel Magazzino prima di pubblicare.`);
    }
    draft = normalizeProductTypes(draft, store.ingredients);
    validateStoreConfiguration({ ...store, products: draft.products });
    validateMenuDraft(draft, store, invalid, true);
    return draft;
  }
  function planDemoMenu(state: State, input: MenuImportInput) {
    const store = getStore(state, input.storeId);
    const current = workspace(state, store);
    menuRevision(current, input.revision);
    if (input.configurationRevision !== storeConfigurationVersion(store)) {
      fail("revision_conflict", "Magazzino o profilo cambiati. Riapri l’anteprima del menu.");
    }
    if (current.drafts.some(item => item.id === input.draft.id) || current.drafts.length >= 20) {
      fail("revision_conflict", "La bozza esiste già o è stato raggiunto il limite di bozze.");
    }
    const ids = new Set(store.ingredients.map(item => item.id));
    for (const ingredient of input.ingredients) {
      if (ids.has(ingredient.id)) fail("revision_conflict", "Un ingrediente esiste già. Riusa il suo ID dalla sede.");
      ids.add(ingredient.id);
    }
    const next = { ...store, ingredients: [...store.ingredients, ...input.ingredients] };
    const draft = prepareDraft(next, current, input.draft);
    return { next, current, draft };
  }
  function inventorySelection(actor: IndividualActor, storeId: string, key: string): OrderingSelection {
    return { kind: "store", operation: "save", storeId, actorId: actor.id, actorEmail: actor.email,
      requests: [{ collection: "inventoryReceipts", key }] };
  }
  function previewInventory(state: State, actor: IndividualActor, input: InventoryInput) {
    operator(state, actor, input.storeId);
    const store = getStore(state, input.storeId);
    const receipt = inventoryPlan(store.ingredients, input, invalid);
    const reserved = ingredientsReserved(state, input.storeId);
    if (receipt.rows.some(row => row.after < (reserved[row.ingredientId] ?? 0))) {
      fail("inventory_changed", "Le nuove scorte non coprono gli ordini riservati.");
    }
    const fingerprint = mcpPreviewSignature(actor.id, mcpFingerprint(["inventory", input, receipt]), options.demoImportSecret);
    return { receipt, fingerprint };
  }

  function demoSelection(actor: IndividualActor, storeId: string, operation: "workspace" | "save-draft", requestId?: string): OrderingSelection {
    return { kind: "store", operation, storeId, actorId: actor.id, actorEmail: actor.email,
      ...(requestId ? { requests: [{ collection: "demoMenuReceipts", key: mcpFingerprint([actor.id, storeId, requestId]) }] } : {}) };
  }
  function viewer(state: State, actor: IndividualActor | null, order: IndividualOrder) {
    const user = authenticated(actor);
    if (order.customerId !== user.id && !member(state, user, order.storeId)) fail("forbidden", "Non hai accesso a questo ordine.");
  }
  function occupiedOrders(state: State, storeId: string) {
    return Object.values(state.orders).filter(order => order.storeId === storeId && slotOccupied(order));
  }
  function ensureCalendar(state: State, store: IndividualStore, instant: number) {
    if (options.activateOrderCalendar && !store.orderSchedule) {
      const scoped = scopedAvailability(state, store.id);
      activateOrderCalendar(state, store, instant, scoped ? scoped.occupiedSlots.map(slot => slot.startsAt) : occupiedOrders(state, store.id).map(order => fulfillmentWindow(order).slotStartsAt));
    }
  }
  function remainingSlots(state: State, store: IndividualStore, instant: number) {
    if(options.requireServiceCalendar&&!store.orderSchedule?.services)return [];
    if(store.orderSchedule?.services)return windows(store,upcomingOrderSlots(state,store,instant),instant).normal;
    const scoped = scopedAvailability(state, store.id);
    function virtualLoad(slot:IndividualSlot, counts:Readonly<Record<string,number>>) {
      const start=Date.parse(slot.startsAt), end=slot.endsAt?Date.parse(slot.endsAt):start+1;
      return Object.entries(counts).reduce((sum,[id,n])=>{
        const match=/^plan-[nf]-(\d+)-(\d+)$/.exec(id);
        return sum+(match && Number(match[1])<end && Number(match[2])>start?n:0);
      },0);
    }
    if (scoped) return upcomingOrderSlots(state, store, instant).map(slot => {
      const range = scoped.coveredSlotRange;
      const covered = range && Date.parse(slot.startsAt) >= Date.parse(range.from) && Date.parse(slot.startsAt) <= Date.parse(range.through);
      if (!scoped.slotIds.has(slot.id) && !covered) throw orderingSelectionError();
      return { ...slot, capacity: Math.max(0, slot.capacity - (scoped.slotOccupancy[slot.id] ?? 0) - virtualLoad(slot,scoped.slotOccupancy)) };
    });
    const occupied = new Map<string, number>();
    for (const order of occupiedOrders(state, store.id)) {
      const { slotId } = fulfillmentWindow(order);
      occupied.set(slotId, (occupied.get(slotId) ?? 0) + 1);
    }
    const counts=Object.fromEntries(occupied);
    return upcomingOrderSlots(state, store, instant).map(slot => ({
      ...slot, capacity: Math.max(0, slot.capacity - (occupied.get(slot.id) ?? 0) - virtualLoad(slot,counts))
    }));
  }
  function currentPriceCatalog(store: IndividualStore, goldenAllowed = false): PriceCatalog {
    const standalone = standaloneProductIds(store);
    return { managed: Boolean(store.menu), products: inventoryExtraProducts(store)
      .filter(product => goldenAllowed || !referencesGoldenProduct(product, store.products)).map(product => ({
      ...describeFood(product, store), ...(standalone && !standalone.has(product.id) ? { standaloneAvailable: false } : {})
    })) };
  }
  function priceDisplay(state: State, storeId: string, window?: PriceWindow, actor?: IndividualActor | null): IndividualStore {
    const catalog = visibleStore(state, getStore(state, storeId), actor, false, true);
    if (window && !window.firstOffer && now().getTime() < window.expiresAt) catalog.products = applyPriceCatalog(catalog.products, window.catalog);
    return catalog;
  }
  const priceReview = () => fail("price_changed", "I prezzi o le scelte sono cambiati. Ricontrolla il carrello prima di continuare.");
  function priceLinesIn(state: State, storeId: string, cartLines: IndividualLine[], context?: GroupCanonicalContext, guarantee?: PriceWindow, goldenAllowed = false) {
    const store = getStore(state, storeId);
    requireRestaurantOrderAccess(state, storeId);
    if (!store.acceptingOrders) fail("slot_unavailable", "La sede non accetta ordini in questo momento.");
    const recipe: Record<string, number> = {};
    let subtotalCents = 0;
    const products = inventoryExtraProducts(store);
    const window = context?.priceWindow ?? guarantee;
    const currentPrices = window ? currentPriceCatalog(store, goldenAllowed) : undefined;
    const standalone = standaloneProductIds(store);
    const availabilityLines: PricedAvailabilityLine[] = [];
    const lines = cartLines.map((line, index) => {
      const availabilityLine: PricedAvailabilityLine = { name: products.find(item => item.id === line.productId)?.name ?? "Prodotto non più presente nel menu", recipe: {} };
      availabilityLines.push(availabilityLine);
      const locked = context?.lockedLines.find(item => item.index === index);
      if (locked) {
        availabilityLine.name = locked.line.name;
        availabilityLine.recipe = { ...locked.recipe };
        availabilityLine.aggregate = true;
        for (const [key, quantity] of Object.entries(locked.recipe)) recipe[key] = addQuantity(recipe[key] ?? 0, quantity);
        subtotalCents += locked.line.unitCents * locked.line.quantity;
        return { ...copy(locked.line), notes: line.notes };
      }
      if (!goldenAllowed && restrictedLine(store, line)) {
        fail("product_unavailable", "Un prodotto del carrello non è disponibile. Controlla le tue scelte.");
      }
      const grant = activationIn(state, storeId, line);
      if (grant?.orderId) fail("invalid_transition", "La promozione è già stata usata in un ordine.");
      if (grant && containsGoldenProduct(store.products, grant.products.map(product => product.id))) {
        fail("product_unavailable", "Un prodotto del carrello non è disponibile. Controlla le tue scelte.");
      }
      const configuredProducts = grant ? withProductDoses(store, activatedProducts(state, storeId, line, products)) : products;
      const product = configuredProducts.find(item => item.id === line.productId);
      if (!product?.available || !grant && standalone && !standalone.has(product.id)) {
        availabilityLine.unavailable = true;
        return { productId: line.productId, name: availabilityLine.name, quantity: line.quantity, unitCents: 0, optionIds: [...line.optionIds], notes: line.notes };
      }
      const expectedKind = product.pizza ? product.pizza.kind === "taste" ? "pizza_taste" : "pizza_formula" : "product";
      if (line.kind !== undefined && line.kind !== expectedKind) fail("customization_changed", "Il tipo di pizza è cambiato: scegli nuovamente la composizione.");
      const addRecipe = (requirements: Record<string, number | null>) => {
        availabilityLine.recipe = requirements;
        for (const [ingredientId, units] of Object.entries(requirements)) {
          if (units === null) continue;
          const next = addQuantity(recipe[ingredientId] ?? 0, units, line.quantity);
          if (!isQuantity(next)) fail("invalid_input", "Quantità troppo grande.");
          recipe[ingredientId] = next;
        }
      };
      const optionIds = [...line.optionIds].sort();
      const result = { productId: product.id, name: product.name, quantity: line.quantity, unitCents: product.priceCents, optionIds, notes: line.notes };
      const guaranteed = window && currentPrices && !grant
        ? lockedLinePrice(window, currentPrices, { line, lineIndex: index, participantId: context?.priceParticipants?.[index] })
        : undefined;
      if (window && !grant && (!guaranteed || window.firstOffer || now().getTime() >= window.expiresAt)) priceReview();
      const promoted = (unitCents: number) => {
        if (!grant) return { unitCents: guaranteed?.unitCents ?? unitCents };
        const discountCents = Math.min(unitCents, product.priceCents - promotionBasePrice(product.priceCents, grant.promotion.offer));
        return { unitCents: unitCents - discountCents, promotion: { activationId: grant.id, title: grant.promotion.title, originalUnitCents: unitCents, discountCents } };
      };
      if (isCatalogBundle(product)) {
        if (line.optionIds.length || line.selections?.length) invalid("Menu e Box ammettono solo le scelte dei propri prodotti del catalogo.");
        const childIds = [...(product.meal?.included ?? []).map(item => item.productId), ...(line.mealSelections ?? []).map(item => item.productId)];
        if (childIds.some(id => !products.find(item => item.id === id)?.available)) {
          availabilityLine.unavailable = true;
          return result;
        }
        const resolved = resolveMealComposition(describeFood(product, store), line.mealSelections ?? [], configuredProducts.map(item => describeFood(item, store)));
        if (!resolved.valid) fail("customization_changed", "Controlla prodotti, quantità e personalizzazioni di Menu e Box.");
        addRecipe(resolved.recipe);
        subtotalCents += promoted(resolved.unitCents).unitCents * line.quantity;
        if (!Number.isSafeInteger(subtotalCents)) invalid("Totale non valido.");
        return { ...result, ...promoted(resolved.unitCents), composition: guaranteed?.composition ?? resolved.composition };
      }
      if (line.mealSelections !== undefined) invalid("Le scelte di catalogo sono disponibili soltanto per Menu e Box.");
      if (store.menu || product.groups) {
        const selections = line.selections ?? optionIds.map(optionId => ({ optionId, quantity: 1 }));
        const ordered = [...selections].sort((left, right) => left.optionId.localeCompare(right.optionId));
        const resolved = resolveMenuComposition(describeFood(product, store), ordered);
        if (!resolved.valid) fail("customization_changed", "Controlla le scelte di un prodotto nel carrello.");
        addRecipe(resolved.recipe);
        subtotalCents += promoted(resolved.unitCents).unitCents * line.quantity;
        if (!Number.isSafeInteger(subtotalCents)) invalid("Totale non valido.");
        return { ...result, ...promoted(resolved.unitCents), composition: guaranteed?.composition ?? resolved.composition };
      }
      if (line.selections?.length) fail("customization_changed", "Personalizzazione non più disponibile.");
      const requirements = { ...product.ingredients };
      for (const optionId of line.optionIds) {
        const option = product.options.find(item => item.id === optionId);
        if (!option || option.available === false) fail("invalid_input", "Personalizzazione non più disponibile.");
        result.unitCents += option.priceCents;
        for (const [id, units] of Object.entries(option.ingredients)) {
          const previous = requirements[id];
          requirements[id] = units === null || previous === null ? null : addQuantity(previous ?? 0, units);
        }
      }
      addRecipe(requirements);
      subtotalCents += promoted(result.unitCents).unitCents * line.quantity;
      if (!Number.isSafeInteger(subtotalCents) || !Number.isSafeInteger(result.unitCents)) invalid("Totale non valido.");
      return { ...result, ...promoted(result.unitCents), ...(guaranteed?.composition ? { composition: guaranteed.composition } : {}) };
    });
    const reserved = ingredientsReserved(state, store.id, context?.reservationIds);
    const scoped = scopedAvailability(state, store.id);
    for (const item of availabilityLines) for (const ingredientId of Object.keys(item.recipe)) {
      if (scoped && !scoped.ingredientIds.has(ingredientId)) throw orderingSelectionError();
    }
    const issues = cartAvailabilityIssues(store, cartLines, availabilityLines, reserved);
    if (issues.length) {
      const error = new OrderingError(issues.some(issue => issue.reason === "unavailable") ? "product_unavailable" : "inventory_changed",
        "Alcuni prodotti superano la disponibilità. Correggi le quantità indicate.");
      error.availability = { storeId: store.id, lines: copy(cartLines), issues };
      throw error;
    }
    return { lines:store.orderSchedule?.services?snapshotOven(store,lines):lines, subtotalCents, recipe: trackedRecipe(recipe, store) };
  }
  function quoteIn(state: State, cart: IndividualCart, reservedSlot?: Omit<IndividualSlot, "capacity">, context?: GroupCanonicalContext, actorId?: string, advise = false, roads?:OperationalRoadTime, operatorPreview = false, frozen?: {quote: IndividualQuote; recipe: Record<string, number>}): { quote: IndividualQuote; recipe: Record<string, number> } {
    validCart(cart);
    if (!reservedSlot) checkCoordinateAge(cart);
    const store = getStore(state, cart.storeId);
    if(!reservedSlot && options.requireServiceCalendar && !store.orderSchedule?.services)fail("slot_unavailable","La sede deve configurare gli orari di servizio.");
    const individualWindow = cart.priceToken ? state.cartPriceWindows?.[priceWindowKey(cart.storeId, cart.priceToken)] : undefined;
    if (cart.priceToken && !individualWindow) priceReview();
    const rules = individualClassification(state, store.id, actorId);
    const { lines, subtotalCents, recipe } = frozen ? { ...frozen.quote, recipe: frozen.recipe } : priceLinesIn(state, cart.storeId, cart.lines, context, individualWindow, !context && rules.goldenlist);
    const instant = now().getTime();
    ensureCalendar(state, store, instant);
    const slots = reservedSlot ? [] : remainingSlots(state, store, instant).filter(slot=>!slot.service || slot.service===cart.mode);
    const load=ovenUnits(store,lines);
    let candidates = slots;
    let operatorWindows = slots;
    let operatorFit: ReturnType<typeof planner> | undefined;
    let advice: IndividualQuote["planningAdvice"];
    if (!reservedSlot && store.operationalSettings?.planning?.enabled) {
      const options = windows(store, upcomingOrderSlots(state,store,instant),instant);
      const flexible = cart.flexibleSlotId !== undefined;
      if (flexible && cart.flexibleSlotId !== cart.slotId) fail("slot_unavailable","Verifica la fascia flessibile.");
      const fit = planner(state,store,instant,undefined,roads);
      const offered = flexible ? options.flexible : options.normal;
      operatorWindows = offered;
      operatorFit = fit;
      if (advise) {
        const available: string[] = [];
        const best = new Map<string,{cost:number;id:string}>();
        for (const choice of [...options.normal,...options.flexible]) {
          const cost = fit(choice,cart,lines);
          if (cost === undefined) continue;
          available.push(choice.id);
          const key = choice.id.slice(0,6)+new Date(choice.startsAt).toLocaleDateString("sv-SE",{timeZone:store.timeZone??"Europe/Rome"});
          if (cost < (best.get(key)?.cost ?? Infinity)) best.set(key,{cost,id:choice.id});
        }
        advice = {available, suggested:cart.slotId && available.includes(cart.slotId)?[]:cart.mode==="delivery"?[...best.values()].map(item=>item.id):[]};
        const allowed = new Set(available);
        candidates = offered.filter(item=>allowed.has(item.id));
      } else {
        const selected = offered.find(item=>(cart.slotId===null || item.id===cart.slotId) && fit(item,cart,lines)!==undefined);
        candidates = selected?[selected]:[];
      }
      if (flexible) candidates = candidates.filter(item=>item.id===cart.slotId);
    } else if(!reservedSlot && store.orderSchedule?.services){
      if(cart.flexibleSlotId!==undefined)fail("slot_unavailable","Verifica la fascia selezionata.");
      const fits=manualFit(state,store,instant);
      candidates=slots.filter(slot=>fits(slot,cart.mode,load));
      if(advise)advice={available:candidates.map(s=>s.id),suggested:[]};
    } else if (!reservedSlot && cart.flexibleSlotId !== undefined) {
      const first = slots.find(item => item.id === cart.slotId);
      const second = slots.find(item => item.id === cart.flexibleSlotId);
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: store.timeZone ?? "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" });
      if (!first?.endsAt || !second?.endsAt || first.id === second.id
        || !Number.isFinite(Date.parse(first.endsAt)) || !Number.isFinite(Date.parse(second.endsAt))
        || Date.parse(first.startsAt) >= Date.parse(first.endsAt) || Date.parse(second.startsAt) >= Date.parse(second.endsAt)
        || Date.parse(first.endsAt) !== Date.parse(second.startsAt)
        || day.format(new Date(first.startsAt)) !== day.format(new Date(second.startsAt))) {
        fail("slot_unavailable", "Le fasce flessibili non sono più disponibili: scegli un nuovo orario.");
      }
      candidates = [first, second];
    }
    const regular = reservedSlot ?? candidates.find(item => item.capacity > 0 && (cart.flexibleSlotId !== undefined || cart.slotId === null || item.id === cart.slotId));
    const override = operatorPreview && !regular && cart.slotId && cart.flexibleSlotId === undefined
      ? operatorCapacity(state, store, instant, cart, lines, load,
        operatorFit || store.orderSchedule?.services ? operatorWindows : upcomingOrderSlots(state, store, instant),
        candidates, operatorFit) : undefined;
    const slot = regular ?? override?.slot;
    if(!operatorPreview && !reservedSlot && options.demand && store.orderSchedule?.services){
      const requested=cart.slotId?slots.find(s=>s.id===cart.slotId)??(cart.flexibleSlotId?
        windows(store,upcomingOrderSlots(state,store,instant),instant).flexible.find(s=>s.id===cart.slotId):undefined):undefined;
      observeDemand(options.demand.save,cart,store.timeZone,instant,requested,slot,
        !slot && !!advice?.available.length,!!store.operationalSettings?.planning?.enabled,
        () => requestedLoad(store,lines,load));
    }
    if(!slot){
      const error=new OrderingError("slot_unavailable","La fascia non è più disponibile: scegli un nuovo orario.");
      if(advice){
        const valid=new Set(advice.available);
        const first=slots.find(s=>s.id===cart.slotId);
        const nearest=slots.filter(s=>valid.has(s.id)).sort((a,b)=>first?
          Math.abs(Date.parse(a.startsAt)-Date.parse(first.startsAt))-Math.abs(Date.parse(b.startsAt)-Date.parse(first.startsAt)):0)[0];
        error.planningAdvice={...advice,suggested:nearest?[nearest.id]:advice.suggested};
      }
      throw error;
    }
    let deliveryCents = 0;
    if (cart.mode === "delivery" && cart.address) {
      const distance = distanceKm(store, cart.address);
      const band = store.deliveryBands.find(item => distance <= item.upToKm);
      if (!band) fail("outside_delivery_area", "Indirizzo fuori copertura: puoi scegliere il ritiro.");
      if (subtotalCents < band.minimumCents) fail("minimum_not_met", "Il carrello non raggiunge il minimo per la consegna.");
      deliveryCents = band.feeCents;
    }
    const totalCents = subtotalCents + deliveryCents;
    if (!Number.isSafeInteger(totalCents)) fail("invalid_input", "Totale non valido.");
    const recipeRevision = hash(JSON.parse(JSON.stringify([store.menu?.id, store.products]), (_key, value: unknown) =>
      record(value) ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b))) : value));
    const details = { ...(override ? { operatorWarning: override.warning } : {}), ...(store.orderSchedule?.services?{ovenUnits:load}:{}), subtotalCents, deliveryCents, totalCents, slotId: slot.id, slotStartsAt: slot.startsAt,
      ...(slot.endsAt ? { slotEndsAt: slot.endsAt, ...(slot.timeZone !== undefined ? { slotTimeZone: slot.timeZone } : {}) } : {}), lines };
    const guarantee = individualWindow ?? context?.priceWindow;
    return { quote: { ...details, recipeRevision, ...(advice ? { planningAdvice: advice } : {}), ...(rules.blacklist || store.cashAllowed === false ? { cashAllowed: false } : {}), fingerprint: hash({ cart: cleanCart(cart), details, recipe, ...(store.menu && !guarantee ? { menu: store.menu.id } : {}),
      ...(override ? { impact: override.impact } : {}), ...(guarantee ? { priceWindow: [guarantee.expiresAt, guarantee.extended, guarantee.reviewed] } : {}) }) }, recipe: trackedRecipe(recipe, store) };
  }
  function submitted(order: IndividualOrder) {
    const instant = now().getTime(); const minutes = (Date.parse(order.quote.slotStartsAt) - instant) / 60_000;
    const timeout = order.cart.slotId === null || minutes <= 30 ? 5 : minutes <= 90 ? 10 : 15;
    order.status = "awaiting_acceptance"; order.submittedAt = new Date(instant).toISOString();
    order.acceptanceDeadline = new Date(instant + timeout * 60_000).toISOString(); order.reservationExpiresAt = null;
  }
  function cancelOrder(state: State, order: IndividualOrder) {
    if (order.status === "cancelled") return;
    order.status = "cancelled"; release(order);
    if (order.settlement) { order.settlement.cashDueCents = 0; if (order.settlement.paidCents > 0) { order.payment = "refund_pending"; order.refundAttempt = Math.max(1, order.refundAttempt); } }
    if (order.simulatedCard && order.payment === "paid" && !order.providerIntentId) {
      order.payment = "refunded";
      order.refundAttempt = 1;
    }
    if (order.method === "card" && order.payment === "paid" && order.providerIntentId) { order.payment = "refund_pending"; order.refundAttempt = Math.max(1, order.refundAttempt); }
    for (const addition of order.additions ?? []) {
      if (addition.method === "card" && addition.payment === "paid") { addition.payment = "refund_pending"; addition.refundAttempt = Math.max(1, addition.refundAttempt); }
    }
    changed(order);
  }
  function deadlineExpired(order: IndividualOrder) {
    return order.status === "awaiting_acceptance" && order.acceptanceDeadline !== null && Date.parse(order.acceptanceDeadline) <= now().getTime();
  }
  function customerBeforePreparation(actor: IndividualActor | null, order: IndividualOrder) {
    const user = authenticated(actor);
    if (user.id !== order.customerId) fail("forbidden", "Solo il cliente può aggiungere prodotti al proprio ordine.");
    if (!["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status)) fail("invalid_transition", "Puoi aggiungere prodotti solo fino all'inizio della preparazione.");
    return user;
  }
  function unresolvedAddition(addition: IndividualAddition) {
    return !addition.applied && ["processing", "requires_action"].includes(addition.payment);
  }
  function additionQuoteIn(state: State, order: IndividualOrder, lines: IndividualLine[]): { result: IndividualAdditionQuote; recipe: Record<string, number> } {
    if(options.requireServiceCalendar&&!getStore(state,order.storeId).orderSchedule?.services)
      fail("slot_unavailable","La sede deve configurare gli orari di servizio.");
    if (order.method === "cash" && individualClassification(state, order.storeId, order.customerId).blacklist) {
      fail("online_payment_required", "Per questo ordine non è più possibile aggiungere prodotti.");
    }
    const window = fulfillmentWindow(order);
    const deltaCart: IndividualCart = { storeId: order.storeId, lines, mode: "pickup", slotId: window.slotId, notes: "" };
    const { quote: delta, recipe } = quoteIn(state, deltaCart, {
      id: window.slotId, startsAt: window.slotStartsAt, endsAt: window.slotEndsAt, timeZone: window.slotTimeZone
    }, undefined, order.settlement ? undefined : order.customerId);
    const subtotalCents = order.quote.subtotalCents + delta.subtotalCents;
    const totalCents = order.quote.totalCents + delta.subtotalCents;
    if (!Number.isSafeInteger(totalCents) || !Number.isSafeInteger(subtotalCents)) fail("invalid_input", "Totale non valido.");
    const fingerprint = hash({ orderId: order.id, original: order.quote, delta });
    const quote: IndividualQuote = { ...copy(order.quote), fingerprint, subtotalCents, totalCents, lines: [...copy(order.quote.lines), ...delta.lines] };
    const store = getStore(state,order.storeId);
    if(store.orderSchedule?.services){
      quote.ovenUnits=(order.quote.ovenUnits??ovenUnits(store,order.quote.lines))+(delta.ovenUnits??0);
      if(!store.operationalSettings?.planning?.enabled && !manualFit(state,store,now().getTime(),order.id)(
        {id:window.slotId,startsAt:window.slotStartsAt,endsAt:window.slotEndsAt,capacity:1},order.cart.mode,quote.ovenUnits))
        fail("slot_unavailable","La fascia non può accogliere altri prodotti.");
    }
    if (store.operationalSettings?.planning?.enabled && planner(state,store,now().getTime(),order.id)(
      {id:window.slotId,startsAt:window.slotStartsAt,endsAt:window.slotEndsAt,capacity:1},order.cart,quote.lines)===undefined) {
      fail("slot_unavailable","La fascia non può accogliere altri prodotti.");
    }
    if (quote.promotions) {
      quote.promotions.originalSubtotalCents += delta.subtotalCents;
      quote.promotions.netSubtotalCents = subtotalCents;
      quote.promotions.lines.push(...delta.lines.map(line => ({ productId: line.productId, grossCents: line.quantity * line.unitCents, discountCents: 0, netCents: line.quantity * line.unitCents })));
    }
    return { result: { fingerprint, deltaCents: delta.subtotalCents, quote }, recipe };
  }
  function getAddition(order: IndividualOrder, additionId: string): IndividualAddition {
    const addition = order.additions?.find(item => item.id === additionId);
    if (!addition) fail("not_found", "Aggiunta non trovata.");
    return addition;
  }
  function mergeAddition(state: State, order: IndividualOrder, addition: IndividualAddition) {
    if (addition.applied) return;
    order.cart.lines.push(...copy(addition.lines)); order.quote = copy(addition.quote);
    const base = reservations(state)[order.id] ?? { slotId: fulfillmentWindow(order).slotId, ingredients: {} };
    for (const [ingredientId, quantity] of Object.entries(reservations(state)[addition.id]?.ingredients ?? {})) {
      base.ingredients[ingredientId] = addQuantity(base.ingredients[ingredientId] ?? 0, quantity);
    }
    reservations(state)[order.id] = base;
    if (order.settlement) { if (addition.method === "cash") order.settlement.cashDueCents += addition.deltaCents; else order.settlement.paidCents += addition.deltaCents; }
    addition.applied = true; addition.reservationReleased = true; addition.reservationExpiresAt = null;
  }
  async function refundAddition(orderId: string, additionId: string): Promise<void> {
    const existing = additionRefundInFlight.get(additionId); if (existing) return existing;
    const task = (async () => {
      const original = await transact(state => copy(getAddition(getOrder(state, orderId), additionId)), { kind: "order", operation: "refund", orderId, additionId });
      if (original.payment !== "refund_pending" || !original.providerIntentId) return;
      let remote: ProviderRefund;
      try {
        remote = original.refundId ? await options.payments.readRefund(original.refundId)
          : await options.payments.refund({ intentId: original.providerIntentId, key: `refund-addition:${original.id}:${original.refundAttempt}` });
      } catch (error) {
        options.diagnostics?.report(error, { operation: "addition_refund", orderId, additionId, provider: "stripe", code: "refund_failed", category: record(error) && error.definitive === true ? "operational" : "dependency" });
        if (!original.refundId && record(error) && error.definitive === true) {
          await transact(state => {
            const order = getOrder(state, orderId); const addition = getAddition(order, additionId);
            if (addition.payment === "refund_pending" && addition.refundAttempt === original.refundAttempt && addition.refundId === null) {
              addition.payment = "refund_failed"; changed(order);
            }
          }, { kind: "order", operation: "refund", orderId, additionId });
        }
        return;
      }
      await transact(state => {
        const order = getOrder(state, orderId); const addition = getAddition(order, additionId);
        if (addition.payment !== "refund_pending" || addition.refundAttempt !== original.refundAttempt) return;
        const status = remote.status === "succeeded" ? "refunded" : remote.status === "failed" ? "refund_failed" : "refund_pending";
        if (addition.refundId !== remote.id || addition.payment !== status) { addition.refundId = remote.id; addition.payment = status; changed(order); }
      }, { kind: "order", operation: "refund", orderId, additionId });
      if (remote.status === "failed") options.diagnostics?.report(new Error(), { operation: "addition_refund", orderId, additionId, provider: "stripe", code: "refund_failed", category: "operational" });
    })();
    additionRefundInFlight.set(additionId, task);
    try { await task; } finally { if (additionRefundInFlight.get(additionId) === task) additionRefundInFlight.delete(additionId); }
  }
  async function additionPayment(orderId: string, additionId: string, forceRead = false): Promise<IndividualCheckoutResult> {
    const existing = additionInFlight.get(additionId); if (existing) return existing;
    const task = (async () => {
      const original = await transact(state => {
        const order = getOrder(state, orderId); const addition = getAddition(order, additionId);
        return { order: copy(order), addition: copy(addition), cancellationConfirmed: providerCancellationConfirmed(state, addition.providerIntentId) };
      }, { kind: "order", operation: "reconcile", orderId, additionId });
      const addition = original.addition;
      if (addition.payment === "refund_pending") {
        await refundAddition(orderId, additionId); return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId, additionId }) };
      }
      if (addition.method === "cash" || ["refunded", "refund_failed"].includes(addition.payment)
        || (addition.payment === "failed" && (!addition.providerIntentId || original.cancellationConfirmed && !forceRead))
        || (addition.applied && original.order.status !== "cancelled")) return { order: original.order };
      const handleProviderFailure = async (error: unknown): Promise<IndividualCheckoutResult> => {
        options.diagnostics?.report(error, { operation: "addition_payment", orderId, additionId, storeId: original.order.storeId, provider: "stripe", code: record(error) && error.definitive === true ? "payment_declined" : "payment_uncertain", category: record(error) && error.definitive === true ? "expected" : "dependency" });
        if (!addition.providerIntentId && record(error) && error.definitive === true) {
          await transact(state => {
            const order = getOrder(state, orderId); const current = getAddition(order, additionId);
            if (!current.providerIntentId && unresolvedAddition(current)) { current.payment = "failed"; current.reservationReleased = true; current.reservationExpiresAt = null; changed(order); }
          }, { kind: "order", operation: "reconcile", orderId, additionId });
        }
        return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId, additionId }) };
      };
      let remote: ProviderPayment;
      try {
        remote = addition.providerIntentId ? await options.payments.read(addition.providerIntentId)
          : await options.payments.create({ orderId: original.order.id, totalCents: addition.deltaCents, key: `addition:${addition.id}`, reservedAt: addition.createdAt, ...(addition.stripeAccount ? { stripeAccount: addition.stripeAccount } : {}) });
      } catch (error) { return handleProviderFailure(error); }
      if ((original.order.status === "cancelled" || (addition.reservationExpiresAt && Date.parse(addition.reservationExpiresAt) <= now().getTime())) && ["processing", "requires_action"].includes(remote.status)) {
        if (forceRead && original.cancellationConfirmed) {
          const observed = remote;
          await transact(state => {
            const current = getAddition(getOrder(state, orderId), additionId);
            if (current.providerIntentId !== observed.id) fail("service_unavailable", "Tentativo aggiunta incoerente.");
            observeProviderCancellation(state, observed);
          }, { kind: "order", operation: "reconcile", orderId, additionId });
        }
        try { remote = await options.payments.cancel(remote.id); }
        catch (error) { return handleProviderFailure(error); }
      }
      const result = await transact(state => {
        const order = getOrder(state, orderId); const current = getAddition(order, additionId); const before = JSON.stringify(order);
        if (current.providerIntentId && current.providerIntentId !== remote.id) fail("service_unavailable", "Tentativo aggiunta incoerente.");
        current.providerIntentId = remote.id;
        observeProviderCancellation(state, remote);
        if (deadlineExpired(order)) cancelOrder(state, order);
        if (remote.status === "paid") {
          if (order.status === "cancelled") {
            if (!["refund_pending", "refunded", "refund_failed"].includes(current.payment)) { current.payment = "refund_pending"; current.refundAttempt = Math.max(1, current.refundAttempt); }
            current.reservationReleased = true; current.reservationExpiresAt = null;
          } else if (!current.applied && !["refund_pending", "refunded", "refund_failed"].includes(current.payment)) {
            current.payment = "paid"; mergeAddition(state, order, current);
          }
        } else if (!current.applied && !["refund_pending", "refunded", "refund_failed"].includes(current.payment)) {
          if (remote.status === "failed" || remote.status === "cancelled") {
            current.payment = "failed"; current.reservationReleased = true; current.reservationExpiresAt = null;
          } else current.payment = remote.status;
        }
        if (JSON.stringify(order) !== before) changed(order);
        return { order: copy(order), ...(current.payment === "requires_action" && order.status !== "cancelled" && remote.clientSecret ? { clientSecret: remote.clientSecret, ...(remote.stripeAccount ? { stripeAccount: remote.stripeAccount } : {}), ...(remote.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) };
      }, { kind: "order", operation: "reconcile", orderId, additionId });
      if (result.order.payment === "refund_pending") await refundOrder(orderId);
      await refundAddition(orderId, additionId);
      return { ...result, order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId, additionId }) };
    })();
    additionInFlight.set(additionId, task);
    try { return await task; } finally { if (additionInFlight.get(additionId) === task) additionInFlight.delete(additionId); }
  }
  async function settleAdditions(orderId: string, forceRead = false): Promise<IndividualCheckoutResult> {
    const additionIds = await transact(state => {
      const order = getOrder(state, orderId);
      return (order.additions ?? []).filter(addition => unresolvedAddition(addition) || addition.payment === "refund_pending"
        || (order.status === "cancelled" && failedPaymentNeedsReconciliation(state, addition, forceRead))).map(addition => addition.id);
    }, { kind: "order", operation: "reconcile", orderId });
    let pendingPayment: Pick<IndividualCheckoutResult, "clientSecret" | "stripeAccount" | "authenticationRequired"> | undefined;
    for (const additionId of additionIds) {
      const { clientSecret, stripeAccount, authenticationRequired } = await additionPayment(orderId, additionId, forceRead);
      if (clientSecret && !pendingPayment) pendingPayment = { clientSecret, ...(stripeAccount ? { stripeAccount } : {}), ...(authenticationRequired ? { authenticationRequired: true } : {}) };
    }
    const settled = await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId });
    if (settled.settlement && settled.status === "cancelled") await groupCallbacks.refundOrder?.(orderId);
    return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId }), ...pendingPayment };
  }
  async function applyPayment(orderId: string, payment: ProviderPayment): Promise<IndividualCheckoutResult> {
    return transact(state => {
      const order = getOrder(state, orderId); const before = JSON.stringify(order);
      if (order.providerIntentId && order.providerIntentId !== payment.id) fail("service_unavailable", "Tentativo pagamento incoerente.");
      order.providerIntentId = payment.id;
      observeProviderCancellation(state, payment);
      if (payment.status === "paid") {
        if (order.status === "cancelled") {
          if (!["refund_pending", "refunded", "refund_failed"].includes(order.payment)) {
            order.payment = "refund_pending"; order.refundAttempt = Math.max(1, order.refundAttempt);
          }
        } else if (order.status === "pending_payment") { order.payment = "paid"; if (order.settlement) order.settlement.paidCents = order.quote.totalCents; submitted(order); }
      } else if (order.status === "pending_payment") {
        if (payment.status === "failed" || payment.status === "cancelled") {
          order.payment = "failed"; order.status = "cancelled"; if (order.settlement) restorePrepaid(state, order); release(order);
        } else { order.payment = payment.status; }
      }
      if (JSON.stringify(order) !== before) changed(order);
      return { order: copy(order), ...(order.status === "pending_payment" && order.payment === "requires_action" && payment.clientSecret ? { clientSecret: payment.clientSecret, ...(payment.stripeAccount ? { stripeAccount: payment.stripeAccount } : {}), ...(payment.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) };
    }, { kind: "order", operation: "reconcile", orderId, providerIds: [payment.id] });
  }
  async function refundOrder(orderId: string): Promise<void> {
    const existing = refundInFlight.get(orderId); if (existing) return existing;
    const task = (async () => {
      const original = await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "refund", orderId });
      if (original.settlement) { await groupCallbacks.refundOrder?.(orderId); return; }
      if (original.payment !== "refund_pending" || !original.providerIntentId) return;
      let result: ProviderRefund;
      try {
        result = original.refundId ? await options.payments.readRefund(original.refundId)
          : await options.payments.refund({ intentId: original.providerIntentId, key: `refund:${original.id}:${original.refundAttempt}` });
      } catch (error) {
        options.diagnostics?.report(error, { operation: "refund", orderId, storeId: original.storeId, provider: "stripe", code: "refund_failed", category: record(error) && error.definitive === true ? "operational" : "dependency" });
        if (!original.refundId && record(error) && error.definitive === true) {
          await transact(state => {
            const order = getOrder(state, orderId);
            if (order.payment === "refund_pending" && order.refundAttempt === original.refundAttempt && order.refundId === null) {
              order.payment = "refund_failed"; changed(order);
            }
          }, { kind: "order", operation: "refund", orderId });
        }
        return;
      }
      await transact(state => {
        const order = getOrder(state, orderId);
        if (order.payment !== "refund_pending" || order.refundAttempt !== original.refundAttempt) return;
        const payment = result.status === "succeeded" ? "refunded" : result.status === "failed" ? "refund_failed" : "refund_pending";
        if (order.refundId !== result.id || order.payment !== payment) { order.refundId = result.id; order.payment = payment; changed(order); }
      }, { kind: "order", operation: "refund", orderId });
      if (result.status === "failed") options.diagnostics?.report(new Error(), { operation: "refund", orderId, provider: "stripe", code: "refund_failed", category: "operational" });
    })();
    refundInFlight.set(orderId, task);
    try { await task; } finally { if (refundInFlight.get(orderId) === task) refundInFlight.delete(orderId); }
  }
  async function paymentOrder(orderId: string, forceRead = false): Promise<IndividualCheckoutResult> {
    const existing = inFlight.get(orderId); if (existing) return existing;
    const task = (async () => {
      const snapshot = await transact(state => {
        const order = getOrder(state, orderId);
        return { order: copy(order), cancellationConfirmed: providerCancellationConfirmed(state, order.providerIntentId) };
      }, { kind: "order", operation: "reconcile", orderId });
      const original = snapshot.order;
      if (original.simulatedCard || original.method === "cash" || (original.payment === "paid" && !original.providerIntentId) || ((original.settlement?.remainingCents ?? original.quote.totalCents) === 0 && !original.providerIntentId) || ["refunded", "refund_failed"].includes(original.payment)) return { order: original };
      if (original.payment === "failed" && snapshot.cancellationConfirmed && !forceRead) return { order: original };
      if (original.payment === "refund_pending") {
        await refundOrder(orderId); return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId }) };
      }
      let remote: ProviderPayment;
      try {
        remote = original.providerIntentId ? await options.payments.read(original.providerIntentId)
          : await options.payments.create({ orderId: original.id, totalCents: original.settlement?.remainingCents ?? original.quote.totalCents, key: `payment:${original.id}`, ...(original.wallet ? { wallet: original.wallet } : {}), reservedAt: original.createdAt, ...(original.stripeAccount ? { stripeAccount: original.stripeAccount } : {}) });
      } catch (error) {
        options.diagnostics?.report(error, { operation: "payment", orderId, storeId: original.storeId, provider: "stripe", code: record(error) && error.definitive === true ? "payment_declined" : "payment_uncertain", category: record(error) && error.definitive === true ? "expected" : "dependency" });
        if (!original.providerIntentId && record(error) && error.definitive === true) {
          return transact(state => {
            const order = getOrder(state, orderId);
            if (order.status === "pending_payment" && order.providerIntentId === null) {
              order.status = "cancelled"; order.payment = "failed"; if (order.settlement) restorePrepaid(state, order); release(order); changed(order);
            }
            return { order: copy(order) };
          }, { kind: "order", operation: "reconcile", orderId });
        }
        return { order: original };
      }
      const result = await applyPayment(orderId, remote);
      if (result.order.payment === "refund_pending") {
        await refundOrder(orderId); return { order: await transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "reconcile", orderId }) };
      }
      return result;
    })();
    inFlight.set(orderId, task);
    try { return await task; } finally { if (inFlight.get(orderId) === task) inFlight.delete(orderId); }
  }
  async function expireOrder(orderId: string): Promise<void> {
    const original = await transact(state => {
      const order = getOrder(state, orderId);
      if (deadlineExpired(order)) cancelOrder(state, order);
      return copy(order);
    }, { kind: "order", operation: "reconcile", orderId });
    if (original.payment === "refund_pending") await refundOrder(orderId);
    if (original.status === "pending_payment" && original.reservationExpiresAt && Date.parse(original.reservationExpiresAt) <= now().getTime()) {
      // Never release a reservation while the provider can still settle the charge.
      const reconciled = await paymentOrder(orderId);
      if (reconciled.order.status !== "pending_payment" || !reconciled.order.providerIntentId) return;
      try {
        const remote = await options.payments.cancel(reconciled.order.providerIntentId);
        const result = await applyPayment(orderId, remote);
        if (result.order.payment === "refund_pending") await refundOrder(orderId);
      } catch (error) {
        options.diagnostics?.report(error, { operation: "cancel_payment", orderId, provider: "stripe", code: "payment_uncertain", category: "dependency" });
        // Keep reservation and recover on the next tick.
      }
    }
  }
  async function paymentAvailability(store: IndividualStore) {
    if (store.acceptingCards && store.checkoutCard && await options.payments.acceptsSatispay?.(store.checkoutCard)) store.acceptsSatispay = true;
    return store;
  }

  function visibleStore(state: State, store: OrderingState["stores"][string], actor?: IndividualActor | null, initializeCalendar = true, customerSurface = false): IndividualStore {
    const instant = now().getTime();
    if (initializeCalendar) ensureCalendar(state, store, instant);
    const operatorView = !customerSurface && member(state, actor, store.id);
    const { siteVisibility, operationalSettings, pendingCopySetup, ...visible } = copy(store);
    void pendingCopySetup;
    void operationalSettings;
    if (operatorView) {
      const operatorStore = { ...visible, ingredients: inventoryWithDoses(visible), reservedIngredients: ingredientsReserved(state, store.id), openingHours: store.orderSchedule?.days.map(day => ({
        weekday: day.weekday, windows: day.windows.map(({ startMinute, endMinute }) => ({ startMinute, endMinute }))
      })), configurationRevision: storeConfigurationVersion(store) };
      return store.orderSchedule ? {
        ...operatorStore, slots: remainingSlots(state, store, instant), protectedOrderDates: protectedOrderDates(state, store, instant)
      } : operatorStore;
    }
    if (siteVisibility?.hidden) fail("not_found", "Sede non disponibile.");
    const reserved = ingredientsReserved(state, store.id);
    const publicStore = visible;
    const rules = individualClassification(state, store.id, actor?.id);
    if (rules.blacklist) publicStore.cashAllowed = false;
    const restaurantAccess = state.__context?.restaurantAccess?.[store.id];
    if (restaurantAccess) {
      if (!restaurantAccess.published) fail("not_found", "Sede non disponibile.");
      publicStore.acceptingOrders &&= restaurantAccess.open;
      delete publicStore.acceptsSatispay;
      publicStore.checkoutCard = restaurantAccess.stripeAccount;
      publicStore.acceptingCards = restaurantAccess.open && restaurantAccess.card;
    }
    delete publicStore.simulatedCard;
    if (state.__context?.simulatedCardStores?.has(store.id)) {
      if (restaurantAccess?.open !== false) publicStore.simulatedCard = true;
      publicStore.acceptingCards = false;
      delete publicStore.acceptsSatispay;
      delete publicStore.checkoutCard;
    }
    delete publicStore.configurationRevision;
    publicStore.openingHours = store.orderSchedule?.days.map(day => ({
      weekday: day.weekday, windows: day.windows.map(({ startMinute, endMinute }) => ({ startMinute, endMinute }))
    }));
    delete publicStore.orderSchedule;
    delete publicStore.protectedOrderDates;
    if (publicStore.menu) { delete publicStore.menu.pizzaCatalog; delete publicStore.menu.sandwichBreadCatalog; }
    publicStore.ingredients = [];
    const products = inventoryExtraProducts(store);
    const standalone = standaloneProductIds(store);
    const hiddenProductIds = new Set(products.filter(product => !rules.goldenlist && referencesGoldenProduct(product, products)
      || store.outOfStockBehavior === "hide" && hasZeroStock(product.ingredients, store)).map(product => product.id));
    publicStore.products = products
      .filter(product => !hiddenProductIds.has(product.id))
      .map(product => publicProduct(product, store, reserved));
    if (store.outOfStockBehavior === "hide") for (const product of publicStore.products) {
      if (product.sandwich && product.soldOut) hiddenProductIds.add(product.id);
    }
    const described = products.map(product => describeFood(product, store));
    for (const meal of publicStore.products.filter(isCatalogBundle)) {
      const source = products.find(product => product.id === meal.id)!;
      const available = catalogBundleAvailable(source, described, store, reserved, hiddenProductIds);
      meal.available = meal.available && available;
      meal.soldOut = source.available && !available;
      if (store.outOfStockBehavior === "hide" && meal.soldOut) hiddenProductIds.add(meal.id);
      if (meal.meal) meal.meal = { ...meal.meal, steps: meal.meal.steps.map(step => ({ ...step,
        alternatives: step.alternatives.filter(alternative => !hiddenProductIds.has(alternative.productId)) })) };
    }
    publicStore.products = publicStore.products.filter(product => !hiddenProductIds.has(product.id));
    for (const product of publicStore.products) {
      if (standalone && !standalone.has(product.id)) product.standaloneAvailable = false;
      else delete product.standaloneAvailable;
      if (product.pairingProductIds) product.pairingProductIds = product.pairingProductIds.filter(id => !hiddenProductIds.has(id) && (!standalone || standalone.has(id)));
    }
    if (publicStore.menu) publicStore.menu.sections = publicStore.menu.sections.filter(section => section.hidden !== true)
      .map(section => ({ ...section, productIds: section.productIds.filter(id => !hiddenProductIds.has(id)) }))
      .filter(section => hiddenProductIds.size === 0 || section.productIds.length > 0);
    delete publicStore.plannedWindows;
    if(options.requireServiceCalendar&&!store.orderSchedule?.services){
      publicStore.slots=[]; publicStore.acceptingOrders=false; publicStore.openingHours=[];
      return publicStore;
    }
    if (store.operationalSettings?.planning?.enabled) {
      const proposed = windows(store,upcomingOrderSlots(state,store,instant),instant);
      publicStore.slots = proposed.normal;
      publicStore.plannedWindows = { flexible: proposed.flexible, discount: store.operationalSettings.planning.discount };
    } else {
      publicStore.slots = remainingSlots(state, store, instant);
      if(store.orderSchedule?.services)publicStore.plannedWindows={flexible:[],discount:0};
    }
    return publicStore;
  }
  const sandboxOrderSecret = options.demoImportSecret ?? randomBytes(32);
  function sandboxOrderRequest(caller: IndividualActor, key: SandboxOrderKey) {
    return createHmac("sha256", sandboxOrderSecret).update(JSON.stringify(["sandbox-order", caller.id, key.storeId, key.requestId])).digest("hex");
  }
  function authorizeSandboxCustomer(state: State, caller: IndividualActor, customer: IndividualActor, storeId: string) {
    if (options.environment !== "test") fail("forbidden", "Il collaudo ordini richiede l’ambiente test.");
    operator(state, caller, storeId);
    if (caller.id === customer.id || member(state, customer, storeId)) fail("forbidden", "Serve un cliente di prova distinto dagli operatori della sede.");
  }
  function sandboxOrder(caller: IndividualActor, customer: IndividualActor, key: SandboxOrderKey) {
    const request = JSON.stringify([customer.id, sandboxOrderRequest(caller, key)]);
    return read(state => {
      authorizeSandboxCustomer(state, caller, customer, key.storeId);
      const receipt = state.idempotency[request];
      if (!receipt) return null;
      const order = getOrder(state, receipt.orderId);
      if (order.storeId !== key.storeId || order.customerId !== customer.id) fail("not_found", "Prova ordine non trovata.");
      return copy(order);
    }, { kind: "checkout", operation: "lookup", storeId: key.storeId, actorId: customer.id, actorEmail: customer.email,
      requests: [{ collection: "idempotency", key: request }] });
  }

  async function performAction(actor: IndividualActor | null, orderId: string, input: IndividualAction | { action: "dispatch" }, surface?: "rider" | "customer",
    sandbox?: { caller: IndividualActor; customer: IndividualActor; storeId: string; revision: number }, expectedRevision?: number): Promise<IndividualOrder> {
      const user = authenticated(actor);
      if (!record(input)) fail("invalid_input", "Azione non valida.");
      const permittedActions = ["accept", "wait_for_customer", "cancel", "prepare", "ready", "dispatch", "complete", "retry_refund"];
      if (!permittedActions.includes(input.action)) fail("invalid_input", "Azione sconosciuta.");
      const returned = "externalReturn" in input ? input.externalReturn : undefined;
      if (returned !== undefined && (input.action !== "cancel" || !record(returned) || returned.confirmed !== true ||
        !Number.isSafeInteger(returned.amountCents) || returned.amountCents <= 0 || !Number.isSafeInteger(returned.expectedRevision))) {
        fail("invalid_input", "Conferma la restituzione dell'intero importo.");
      }
      const collection = "collection" in input ? input.collection : undefined;
      if (collection !== undefined && (input.action !== "complete" || !record(collection) ||
        !["cash", "external"].includes(collection.method) || !Number.isSafeInteger(collection.expectedRevision))) {
        fail("invalid_input", "Pagamento non valido.");
      }
      const operatorDispatch = input.action === "dispatch" && surface !== "rider";
      const dispatchRiderIds = operatorDispatch
        ? ["riderId" in input ? input.riderId : null,
            "expectedAssignment" in input && record(input.expectedAssignment) ? input.expectedAssignment.riderId : null]
          .filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 200)
        : undefined;
      const result = await transact(state => {
        const order = getOrder(state, orderId);
      if (sandbox) {
        authorizeSandboxCustomer(state, sandbox.caller, sandbox.customer, sandbox.storeId);
        if (order.storeId !== sandbox.storeId || order.customerId !== sandbox.customer.id) fail("not_found", "Prova ordine non trovata.");
        if (order.revision !== sandbox.revision) fail("revision_conflict", "Lo stato dell’ordine è cambiato. Rileggi la prova.");
        if (surface === "rider" && (user.id === sandbox.customer.id || member(state, user, order.storeId))) fail("forbidden", "Serve un rider di prova distinto.");
      }
      const isOperator = surface !== "customer" && member(state, user, order.storeId);
      if (surface === "rider") {
          if ((input.action !== "dispatch" && input.action !== "complete") || !options.authorizeRiderProgress?.(state, user, order, input.action)) {
            fail("forbidden", "Non puoi aggiornare questa consegna.");
          }
        } else {
        if (surface === "customer" && order.customerId !== user.id) fail("not_found", "Ordine non disponibile.");
          viewer(state, user, order);
          if (input.action !== "cancel" && !isOperator) fail("forbidden", "Questa azione è riservata agli operatori della sede.");
        }
        if (input.action === "complete") {
          if (order.operator && order.payment === "cash_due" && !collection) fail("invalid_input", "Conferma il pagamento.");
          if (collection) {
            if (!order.operator || order.settlement) fail("invalid_input", "Pagamento non disponibile.");
            if (order.status === "completed" && order.method === collection.method && order.revision === collection.expectedRevision + 1) {
              return { expired: false, order: copy(order) };
            }
            if (order.revision !== collection.expectedRevision || order.payment !== "cash_due" || order.method !== "cash") {
              fail("revision_conflict", "Ordine modificato. Verifica il pagamento.");
            }
          }
        }
        const dispatch = operatorDispatch ? readOperatorDispatch(input) : null;
        if (!sandbox && dispatch && dispatch.riderId !== null) fail("forbidden", "Non puoi aggiornare questa consegna.");
        if (deadlineExpired(order)) { cancelOrder(state, order); return { expired: true, order: copy(order) }; }
        if (input.action === "cancel") {
          if (returned && (!isOperator || !order.operator || order.method !== "external")) {
            fail("invalid_input", "Questo ordine non prevede la restituzione esterna.");
          }
          if (order.method === "external" && order.quote.totalCents > 0) {
            if (!returned) fail("invalid_input", "Conferma la restituzione dell'intero importo.");
            if (order.status === "cancelled" && order.payment === "refunded" &&
                order.externalReturn?.actorId === user.id && order.externalReturn.expectedRevision === returned.expectedRevision &&
                order.externalReturn.amountCents === returned.amountCents) return { expired: false, order: copy(order) };
            if (order.status === "cancelled" || order.payment !== "paid" || order.revision !== returned.expectedRevision ||
                order.quote.totalCents !== returned.amountCents) fail("revision_conflict", "Ordine modificato. Verifica la restituzione.");
          } else if (returned) fail("invalid_input", "Importo non dovuto.");
          if (order.status === "cancelled") return { expired: false, order: copy(order) };
          if (expectedRevision !== undefined && order.revision !== expectedRevision) fail("revision_conflict", "Lo stato dell’ordine è cambiato.");
          if (order.status === "completed" || order.status === "pending_payment" || (!isOperator && !["awaiting_acceptance", "awaiting_customer"].includes(order.status))) fail("invalid_transition", "Per annullare dopo l'accettazione contatta il ristorante.");
          if (returned) {
            order.payment = "refunded";
            order.externalReturn = { actorId: user.id, returnedAt: now().toISOString(),
              amountCents: returned.amountCents, expectedRevision: returned.expectedRevision };
          }
          cancelOrder(state, order);
        } else if (input.action === "retry_refund") {
          const failedAdditions = (order.additions ?? []).filter(addition => addition.payment === "refund_failed");
          if (order.status !== "cancelled") fail("invalid_transition", "Nessun rimborso fallito da ripetere.");
          if (order.payment !== "refund_failed" && failedAdditions.length === 0) {
            if (["refunded", "refund_pending"].includes(order.payment) || (order.additions ?? []).some(addition => ["refunded", "refund_pending"].includes(addition.payment))) return { expired: false, order: copy(order) };
            fail("invalid_transition", "Nessun rimborso fallito da ripetere.");
          }
          if (order.payment === "refund_failed") { order.refundAttempt += 1; order.refundId = null; order.payment = "refund_pending"; }
          for (const addition of failedAdditions) { addition.refundAttempt += 1; addition.refundId = null; addition.payment = "refund_pending"; }
          changed(order);
        } else if (input.action === "wait_for_customer") {
          if (!Array.isArray(input.unavailableProductIds) || input.unavailableProductIds.length === 0 || input.unavailableProductIds.some(productId => !order.cart.lines.some(line => line.productId === productId))) fail("invalid_input", "Seleziona un prodotto dell'ordine non disponibile.");
          unique(input.unavailableProductIds);
          if (!["awaiting_acceptance", "awaiting_customer"].includes(order.status)) fail("invalid_transition", "Non puoi sospendere questo ordine.");
          const ids = [...input.unavailableProductIds].sort();
          if (order.status !== "awaiting_customer" || JSON.stringify(ids) !== JSON.stringify(order.unavailableProductIds)) {
            order.status = "awaiting_customer"; order.unavailableProductIds = ids; order.acceptanceDeadline = null; order.reservationExpiresAt = null; changed(order);
          }
        } else {
          if (["accept", "prepare"].includes(input.action) && order.additions?.some(unresolvedAddition)) fail("payment_unresolved", "L'aggiunta del cliente ha un pagamento in verifica: attendi l'esito prima di accettare o avviare la preparazione.");
          if (input.action === "prepare" && order.status === "accepted" && getStore(state, order.storeId).operationalSettings?.departments.length) {
            fail("invalid_transition", "Avvia il reparto dalla Visualizzazione Operativa.");
          }
          if (input.action === "ready" && order.production?.work.some(item => item.state !== "ready")) {
            fail("invalid_transition", "Conferma i reparti dalla Visualizzazione Operativa.");
          }
          const transition: Record<string, { from: string[]; to: IndividualOrder["status"] }> = {
            accept: { from: ["awaiting_acceptance", "awaiting_customer"], to: "accepted" },
            prepare: { from: ["accepted"], to: "preparing" }, ready: { from: ["preparing"], to: "ready" },
            dispatch: { from: order.cart.mode === "delivery" ? ["ready"] : [], to: "out_for_delivery" },
            complete: { from: order.cart.mode === "delivery" ? ["out_for_delivery"] : ["ready"], to: "completed" }
          };
          const rule = transition[input.action];
          if (order.status === rule.to && !dispatch) return { expired: false, order: copy(order) };
          if (!rule.from.includes(order.status)) fail("invalid_transition", "Questo passaggio non è disponibile per l'ordine.");
          if (dispatch) applyOperatorDispatch(state, order, dispatch, now());
          order.status = rule.to; order.acceptanceDeadline = null;
          if (rule.to === "ready") assignReadyOrder(state, order, now());
          if (rule.to === "completed") {
            const store = getStore(state, order.storeId); const recipe = reservations(state)[order.id]?.ingredients ?? {};
            for (const [ingredientId, quantity] of Object.entries(recipe)) {
              const ingredient = store.ingredients.find(item => item.id === ingredientId);
              if (ingredient?.stock === null) continue;
              if (!ingredient || ingredient.stock === null || ingredient.stock < quantity) fail("inventory_changed", "Scorte incoerenti con le riserve dell'ordine.");
              ingredient.stock = addQuantity(ingredient.stock, -quantity);
            }
            const delivery = (state as DeliveryOrderingState).delivery;
            const assignment = delivery?.assignments?.[order.id];
            const assignee = assignment && delivery?.riders?.[assignment.riderId];
            if (assignee && assignee.storeId === order.storeId) {
              const date = localTime(now().getTime(), store.timeZone).date;
              const address = order.cart.address;
              if (assignee.returningFrom && address && validCoordinates(address) && validCoordinates(store)) {
                const minutes = order.riderMinutes?.back ?? distanceKm(address, store) * 60 / (store.operationalSettings?.fallbackSpeedKmH ?? 15);
                assignee.estimatedReturnAt = new Date(now().getTime() + minutes * 60_000).toISOString();
              }
              const previous = assignee.dailyDeliveries;
              assignee.dailyDeliveries = { date, count: (previous?.date === date ? previous.count : 0) + 1 };
            }
            release(order);
            if (collection?.method === "external") {
              order.method = "external";
              order.payment = "paid";
            }
            if (order.method === "cash" && (!order.operator || order.payment === "cash_due")) { if (order.settlement) { order.settlement.paidCents += order.settlement.cashDueCents; order.settlement.cashDueCents = 0; } order.payment = "cash_paid"; for (const addition of order.additions ?? []) if (addition.applied) addition.payment = "cash_paid"; }
          }
          changed(order);
        }
        return { expired: false, order: copy(order) };
      }, { kind: "order", operation: "transition", orderId, action: input.action, dispatchRiderIds, actorId: user.id, actorEmail: user.email });
      if (result.order.payment === "refund_pending") await refundOrder(orderId);
      await settleAdditions(orderId);
      if (result.expired && input.action !== "cancel") fail("invalid_transition", "L'ordine è scaduto ed è stato annullato.");
      if (operatorDispatch) return read(state => copy(getOrder(state, orderId)), { kind: "order", operation: "read", orderId, actorId: user.id, actorEmail: user.email });
      return transact(state => copy(getOrder(state, orderId)), { kind: "order", operation: "transition", orderId, action: input.action, actorId: user.id, actorEmail: user.email });
  }
  const groupCallbacks: Partial<Parameters<GroupOrderingCapability["attach"]>[0]> = {};
  function groupCashAllowed(state: State, storeId: string, context: GroupCanonicalContext, quote: IndividualQuote, actor: IndividualActor): boolean {
    if (individualClassification(state, storeId, actor.id).blacklist) return false;
    return !context.lineCustomerIds?.some((customerId, index) => {
      if (!customerId || context.lockedLines.some(item => item.index === index)) return false;
      const line = quote.lines[index];
      const due = quote.promotions?.lines[index]?.netCents ?? (line ? line.unitCents * line.quantity : 0);
      return due > 0 && individualClassification(state, storeId, customerId).blacklist;
    });
  }
  function discountFor(state:State, cart:IndividualCart) {
    const policy = getStore(state,cart.storeId).operationalSettings?.planning;
    return policy?.enabled ? policy.discount : 3;
  }
  function groupQuoteIn(state: State, cart: IndividualCart, context: GroupCanonicalContext, actor: IndividualActor, advise = false, roads?:OperationalRoadTime) {
    const result = quoteIn(state, cart, undefined, context, undefined, advise,roads);
    if (!options.priceQuote && cart.flexibleSlotId === undefined) {
      if (!groupCashAllowed(state, cart.storeId, context, result.quote, actor)) result.quote.cashAllowed = false;
      return result;
    }
    const unpaidIndexes = result.quote.lines.flatMap((_, index) => context.lockedLines.some(item => item.index === index) ? [] : [index]);
    const unpaidLines = unpaidIndexes.map(index => result.quote.lines[index]);
    const subtotalCents = unpaidLines.reduce((sum, line) => sum + line.unitCents * line.quantity, 0);
    const unpaidCart = { ...cart, lines: unpaidIndexes.map(index => cart.lines[index]) };
    const unpaidQuote = { ...result.quote, lines: unpaidLines, subtotalCents, totalCents: subtotalCents + result.quote.deliveryCents };
    const priced = flexiblePricing(unpaidCart, options.priceQuote ? options.priceQuote(state, unpaidCart, unpaidQuote, actor) : unpaidQuote, discountFor(state,cart));
    const prepaidSubtotal = result.quote.subtotalCents - subtotalCents;
    const promotions = priced.promotions ? { ...priced.promotions, originalSubtotalCents: priced.promotions.originalSubtotalCents + prepaidSubtotal, netSubtotalCents: priced.promotions.netSubtotalCents + prepaidSubtotal,
      lines: result.quote.lines.map((line, index) => { const unpaid = unpaidIndexes.indexOf(index); return unpaid >= 0 ? priced.promotions!.lines[unpaid] : { productId: line.productId, grossCents: line.unitCents * line.quantity, discountCents: 0, netCents: line.unitCents * line.quantity }; }) } : undefined;
    const quote = { ...result.quote, subtotalCents: priced.subtotalCents + prepaidSubtotal, totalCents: priced.totalCents + prepaidSubtotal, ...(priced.flexibleDiscountCents !== undefined ? { flexibleDiscountCents: priced.flexibleDiscountCents, flexiblePercent: priced.flexiblePercent } : {}), ...(promotions ? { promotions } : {}), fingerprint: hash({ base: result.quote.fingerprint, priced: priced.fingerprint }) };
    if (!groupCashAllowed(state, cart.storeId, context, quote, actor)) quote.cashAllowed = false;
    return { ...result, quote };
  }
  function restorePrepaid(state: State, order: IndividualOrder) {
    const context = state.groupCheckouts?.[order.id];
    if (!context) return;
    // Restore only prepaid ingredients atomically before the failed final reservation is released.
    state.groupReservations ??= {};
    const recipe: Record<string, number> = {};
    for (const locked of context.lockedLines) for (const [key, quantity] of Object.entries(locked.recipe)) recipe[key] = addQuantity(recipe[key] ?? 0, quantity);
    if (context.reservationIds.length) state.groupReservations[context.reservationIds[0]] = { storeId: order.storeId, recipe };
  }
  function verifyReservationPlan(state: State, recipe: Record<string, number>, slotId?: string): void {
    const plan = state.__context?.selection.plan;
    if (!plan) return;
    if (Object.keys(recipe).some(ingredientId => !plan.ingredientIds.includes(ingredientId))
      || slotId !== undefined && !plan.slotIds.includes(slotId)) {
      fail("price_changed", "La disponibilità è cambiata: controlla e conferma nuovamente.");
    }
  }
  function priceRequests(storeId: string, token?: string) {
    return token ? [{ collection: "cartPriceWindows" as const, key: priceWindowKey(storeId, token) }] : [];
  }
  async function checkoutPlan(cart: IndividualCart, user: IndividualActor, context?: GroupCanonicalContext,roads?:OperationalRoadTime): Promise<OrderingReservationPlan> {
    return read(state => {
      if (!context) validateOfferLines(state, cart.storeId, cart.lines, [`actor:${user.id}`, ...cartOfferPrincipals(cart)]);
      if (!context) assertIndividualCartState(state, { actor: user }, cart.storeId);
      const selectedBenefits = cart.benefits && (cart.benefits.couponCodes.length > 0 || cart.benefits.redeemReward);
      const pending = state.__context ? (state.__context.pendingCheckoutOrderIds ?? []).length > 0
        : Object.values(state.orders).some(order => order.customerId === user.id && order.storeId === cart.storeId && order.status === "pending_payment");
      if (pending && !(options.priceQuote && selectedBenefits)) fail("payment_unresolved", "Un pagamento è ancora in verifica. Recupera il tentativo esistente.");
      const canonical = context ? groupQuoteIn(state, cart, context, user,false,roads) : quoteIn(state, cart, undefined, undefined, user.id,false,roads);
      const quote = context ? canonical.quote : flexiblePricing(cart, options.priceQuote ? options.priceQuote(state, cart, canonical.quote, user) : canonical.quote, discountFor(state,cart));
      const priceProtected = Boolean(cart.priceToken || context?.priceWindow);
      return { configurationRevision: orderingCommercialRevision(getStore(state, cart.storeId), priceProtected), priceProtected, ingredientIds: Object.keys(canonical.recipe), slotIds: [quote.slotId],
        reservationOwnerIds: context?.reservationIds, couponIds: quote.promotions?.coupons.map(coupon => coupon.id),
        walletCustomerId: quote.promotions?.redeemedPoints ? user.id : undefined };
    }, { kind: "pricing", operation: "preflight", storeId: cart.storeId, cart, actorId: user.id, actorEmail: user.email, principals: [`actor:${user.id}`, ...cartOfferPrincipals(cart)], groupId: context?.groupId, requests: priceRequests(cart.storeId, cart.priceToken) });
  }
  async function checkoutCanonical(actor: IndividualActor | null, input: import("@pizzaos/domain").IndividualCheckout, context?: GroupCanonicalContext, sandboxCaller?: IndividualActor,
    expected?: Parameters<RiderOrderingService["checkout"]>[2]): Promise<IndividualCheckoutResult> {
      const user = authenticated(actor);
      if (!record(input)) fail("invalid_input", "Checkout non valido.");
      validCart(input.cart); text(input.phone, 100); text(input.fingerprint, 200); text(input.idempotencyKey, 200);
      if ((input.method !== "card" && input.method !== "cash") || (input.wallet !== undefined && (input.wallet !== "satispay" || input.method !== "card" || context))) fail("invalid_input", "Metodo pagamento non valido.");
      if (input.simulation !== undefined && (input.method !== "card" || input.wallet || sandboxCaller
        || !["paid", "declined"].includes(input.simulation))) invalid("Metodo pagamento non valido.");
      if (Object.keys(input).some(key => options.priceQuote ? !["cart", "phone", "fingerprint", "method", "wallet", "simulation", "idempotencyKey"].includes(key) : /coupon|reward|subscription|group/i.test(key))) fail("invalid_input", "Campi checkout non validi.");
      const request = { cart: cleanCart(input.cart), phone: input.phone.trim(), fingerprint: input.fingerprint, method: input.method, ...(input.simulation ? { simulation: input.simulation } : {}), ...(input.wallet ? { wallet: input.wallet } : {}) };
      const requestHash = hash(request); const key = JSON.stringify([user.id, input.idempotencyKey]);
      const lookupSelection: OrderingSelection = { kind: "checkout", operation: "lookup", storeId: input.cart.storeId,
        actorId: user.id, actorEmail: user.email, requests: [{ collection: "idempotency", key }] };
      const original = () => read(state => {
        if (sandboxCaller) authorizeSandboxCustomer(state, sandboxCaller, user, input.cart.storeId);
        const previous = state.idempotency[key];
        if (!previous) return undefined;
        if (previous.hash !== requestHash) fail("idempotency_conflict", "Questa chiave è già stata usata per un ordine diverso.");
        return copy(getOrder(state, previous.orderId));
      }, lookupSelection);
      const previous = await original();
      if (previous) return previous.method === "card" && previous.status === "pending_payment" ? paymentOrder(previous.id) : { order: previous };
      if (!sandboxCaller && options.customerDocuments) requireCurrentDocuments(await options.customerDocuments.read(user.id));
      let plan: OrderingReservationPlan;
      const roads=await prepareRoads(input.cart);
      try { plan = await checkoutPlan(input.cart, user, context,roads); }
      catch (error) {
        const recovered = await original();
        if (recovered) return recovered.method === "card" && recovered.status === "pending_payment" ? paymentOrder(recovered.id) : { order: recovered };
        throw error;
      }
      const createdOrderId = id();
      const checkoutSelection: OrderingSelection = { ...lookupSelection, kind: "checkout", operation: "reserve", cart: input.cart,
        requests: [...lookupSelection.requests ?? [], ...priceRequests(input.cart.storeId, input.cart.priceToken)],
        groupId: context?.groupId, principals: [`actor:${user.id}`, ...cartOfferPrincipals(input.cart)], plan, creates: [{ collection: "orders", id: createdOrderId }] };
      const order = await transact(state => {
        if (sandboxCaller) authorizeSandboxCustomer(state, sandboxCaller, user, input.cart.storeId);
        const previous = state.idempotency[key];
        if (previous) {
          if (previous.hash !== requestHash) fail("idempotency_conflict", "Questa chiave è già stata usata per un ordine diverso.");
          return copy(getOrder(state, previous.orderId));
        }
        if (context && !groupCallbacks.currentAttempt?.(state, context.groupId, input.idempotencyKey)) {
          fail("invalid_transition", "Recupera il tentativo già in corso.");
        }
        if (!context) {
          validateOfferLines(state, input.cart.storeId, input.cart.lines, [`actor:${user.id}`, ...cartOfferPrincipals(input.cart)]);
          assertIndividualCartState(state, { actor: user }, input.cart.storeId);
        }
        const pending = state.__context ? (state.__context.pendingCheckoutOrderIds ?? []).length > 0
          : Object.values(state.orders).some(item => item.customerId === user.id && item.storeId === input.cart.storeId && item.status === "pending_payment");
        const selectedBenefits = input.cart.benefits && (input.cart.benefits.couponCodes.length > 0 || input.cart.benefits.redeemReward);
        if (pending && !(options.priceQuote && selectedBenefits)) fail("payment_unresolved", "Un pagamento è ancora in verifica. Recupera il tentativo esistente.");
        const canonical = context ? groupQuoteIn(state, input.cart, context, user,false,roads) : quoteIn(state, input.cart, undefined, undefined, user.id,false,roads);
        const recipe = canonical.recipe;
        const quote = context ? canonical.quote : flexiblePricing(input.cart, options.priceQuote ? options.priceQuote(state, input.cart, canonical.quote, user) : canonical.quote, discountFor(state,input.cart));
        verifyReservationPlan(state, recipe, quote.slotId);
        const remainingCents = quote.totalCents - (context?.prepaidCents ?? 0);
        const onlineRequired = canonical.quote.cashAllowed === false;
        if (input.method === "cash" && onlineRequired && remainingCents > 0) fail("online_payment_required", "Per questo ordine è richiesto il pagamento online.");
        const demo = !sandboxCaller && state.__context?.simulatedCardStores?.has(input.cart.storeId) === true;
        const simulate = demo && input.method === "card" && remainingCents > 0;
        if (context && (context.simulatedPrepaidCents ?? 0) !== (demo ? context.prepaidCents : 0)) {
          fail("invalid_transition", "Riconcilia le quote già pagate prima di incassare il saldo sul conto della sede.");
        }
        if (simulate !== Boolean(input.simulation)) fail("payment_method_unavailable", "Il pagamento con carta non è disponibile per questa sede.");
        const stripeAccount = requireRestaurantOrderAccess(state, input.cart.storeId, !simulate && remainingCents > 0 ? input.method : undefined);
        if (expected && (expected.expiresAt <= now().getTime() || expected.seller !== getStore(state, input.cart.storeId).name
          || (input.method === "card" && remainingCents > 0 && (stripeAccount ?? null) !== expected.account))) {
          fail("price_changed", "Il riepilogo è cambiato. Richiedi un nuovo preventivo.");
        }
        if (input.wallet && (!stripeAccount || remainingCents < 50 || remainingCents > 99_999_999)) invalid("Metodo pagamento non valido.");
        if (input.method === "card" && remainingCents > 0 && context?.prepaidStripeAccounts?.some(account => account !== (stripeAccount ?? null))) {
          fail("invalid_transition", "Riconcilia le quote già pagate prima di incassare il saldo sul conto della sede.");
        }
        if (remainingCents < 0 || (input.method === "card" && remainingCents > 0 && remainingCents < 50)) invalid(onlineRequired
          ? "Il pagamento online richiede almeno 0,50 euro."
          : "Il residuo inferiore a 0,50 euro può essere saldato in contanti.");
        if (pending) fail("payment_unresolved", "Un pagamento è ancora in verifica. Recupera il tentativo esistente.");
        if (quote.fingerprint !== input.fingerprint) fail("price_changed", "Il riepilogo è cambiato: controlla e conferma nuovamente.");
        const createdAt = now().toISOString();
        const created: IndividualOrder = {
          id: createdOrderId, storeId: input.cart.storeId, customerId: user.id, cart: request.cart, quote,
          contact: { name: user.name, email: user.email, phone: request.phone },
          status: "pending_payment", payment: input.method === "cash" && remainingCents > 0 ? "cash_due" : "processing", method: input.method, ...(input.wallet ? { wallet: input.wallet } : {}),
          ...(context ? { settlement: { groupId: context.groupId, prepaidCents: context.prepaidCents, remainingCents, paidCents: context.prepaidCents, cashDueCents: input.method === "cash" ? remainingCents : 0, refundedCents: 0, refundPendingCents: 0, refundFailedCents: 0 } } : {}),
          notes: input.cart.notes, createdAt, submittedAt: null, acceptanceDeadline: null,
          reservationExpiresAt: new Date(now().getTime() + reservationMs).toISOString(), reservationReleased: false,
          unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 0,
          ...(stripeAccount ? { stripeAccount } : {})
        };
        identifier(created.id);
        if (Object.hasOwn(state.orders, created.id)) fail("service_unavailable", "Identificatore ordine già esistente.");
        const origin=getStore(state,created.storeId);
        const point=created.cart.mode==="delivery"?created.cart.address:undefined;
        const riderMinutes=point && roads ? {
          out:Math.ceil(roads(origin,point,"car")??0), back:Math.ceil(roads(point,origin,"car")??0)
        }:undefined;
        if(riderMinutes)Object.assign(created,{riderMinutes});
        state.orders[created.id] = created; reservations(state)[created.id] = { ingredients: recipe, slotId: quote.slotId };
        state.idempotency[key] = { hash: requestHash, orderId: created.id };
        if (context) { state.groupCheckouts ??= {}; state.groupCheckouts[created.id] = copy(context); for (const reservationId of context.reservationIds) delete state.groupReservations?.[reservationId]; }
        if (simulate || context?.simulatedPrepaidCents) created.simulatedCard = true;
        if (simulate) {
          if (input.simulation === "paid") {
            created.payment = "paid";
            if (created.settlement) created.settlement.paidCents += remainingCents;
            submitted(created);
          } else {
            created.payment = "failed";
            created.status = "cancelled";
            if (created.settlement) restorePrepaid(state, created);
            release(created);
          }
        } else if (input.method === "cash" || remainingCents === 0) { if (remainingCents === 0 || input.method === "card") created.payment = "paid"; if (created.settlement && input.method === "card") created.settlement.paidCents += remainingCents; submitted(created); }
        changed(created);
        return copy(created);
      }, checkoutSelection);
      if(options.demand)attachDemandOrder(options.demand,order.storeId,order.id,order.createdAt);
      return order.method === "card" && order.status === "pending_payment" ? paymentOrder(order.id) : { order };
  }
  const groupCapability: GroupOrderingCapability = {
    customerDocuments: options.customerDocuments,
    price: (state, storeId, lines, reservationIds, priceWindow, participantId) => priceLinesIn(state, storeId, lines, {
      groupId: "", lockedLines: [], prepaidCents: 0, reservationIds: reservationIds ?? [], priceWindow,
      priceParticipants: participantId ? lines.map(() => participantId) : undefined
    }),
    priceCatalog: (state, storeId) => currentPriceCatalog(getStore(state, storeId)),
    priceDisplay,
    prepareRoads:options.checkoutRoads?prepareRoads:undefined,
    quote: (state, cart, context, actor,roads) => groupQuoteIn(state, cart, context, actor, true,roads),
    checkout: async (actor,input,context)=>{
      const result=await checkoutCanonical(actor,input,context);
      return {...result,order:operationalOrderView(result.order)};
    },
    authorizeOperator: (state, actor, storeId) => operator(state, actor, storeId),
    async refundAdditions(actor, orderId, cashReturned, idempotencyKey) {
      const ids = await transact(state => {
        const order = getOrder(state, orderId); operator(state, actor, order.storeId);
        const requests = state.groupAdditionRefundRequests ??= {}; const key = hash([actor.id, idempotencyKey]); const fingerprint = hash([orderId, cashReturned]); const previous = requests[key];
        if (previous) { if (previous.fingerprint !== fingerprint) fail("idempotency_conflict", "Questa richiesta riguarda già un altro rimborso."); return previous.additionIds; }
        const additions = (order.additions ?? []).filter(addition => addition.applied && ["paid", "cash_paid", "refund_failed", "refund_pending"].includes(addition.payment));
        if (!cashReturned && additions.some(addition => addition.method === "cash" && addition.payment === "cash_paid")) invalid("Conferma la restituzione dei contanti incassati.");
        for (const addition of additions) {
          if (addition.payment === "refund_pending") continue;
          addition.refundAttempt = Math.max(1, addition.refundAttempt + 1); addition.refundId = null;
          addition.payment = addition.method === "cash" ? "refunded" : "refund_pending";
        }
        if (additions.length) changed(order); const additionIds = additions.map(addition => addition.id); requests[key] = { fingerprint, additionIds }; return additionIds;
      }, { kind: "order", operation: "refund", orderId, actorId: actor.id, actorEmail: actor.email, requests: [{ collection: "groupAdditionRefundRequests", key: hash([actor.id, idempotencyKey]) }] });
      for (const additionId of ids) await refundAddition(orderId, additionId);
    },
    attach: callbacks => { Object.assign(groupCallbacks, callbacks); }
  };
  function workspace(state: State, store: IndividualStore): MenuWorkspace {
    const saved = state.menuDrafts?.[store.id];
    const initial = initialMenuWorkspace(store);
    return { revision: saved?.revision ?? 0, drafts: saved?.drafts ?? [],
      published: store.menu ? { ...store.menu, products: store.products } : initial.published };
  }
  function menuRevision(current: MenuWorkspace, revision: number) {
    integer(revision);
    if (revision !== current.revision) fail("revision_conflict", "Il menu è cambiato. Ricarica prima di salvare.");
  }
  function saveMenuWorkspace(state: State, storeId: string, current: MenuWorkspace, drafts: MenuDraft[]) {
    (state.menuDrafts ??= {})[storeId] = { revision: current.revision + 1, drafts };
  }

  function incompleteCopy(store: IndividualStore) {
    return !store.address || (!options.operationalSandbox && !store.orderingSubdomain);
  }
  function rejectIncompleteCopy(): never {
    return fail("invalid_input", options.operationalSandbox ? "Conferma l’indirizzo prima di aprire gli ordini."
      : "Conferma indirizzo e sottodominio prima di aprire gli ordini.");
  }
  async function saveStoreConfiguration(actor: IndividualActor | null, submitted: IndividualStore | import("@pizzaos/domain").StoreProfileInput, confirmation?: string, profileOnly = false): Promise<IndividualStore> {
      let input = submitted as IndividualStore;
      const user = authenticated(actor);
      if (!record(input)) fail("invalid_input", "Configurazione sede non valida.");
      text(input.id);
      if (input.logoImageId !== undefined && input.logoImageId !== null) {
        identifier(input.logoImageId);
        await transact(state => {
          if (Object.hasOwn(state.stores, input.id)) operator(state, user, input.id);
          else if (!isSuper(user)) fail("forbidden", "Solo il superadmin può creare una sede.");
        }, { kind: "store", operation: "save", storeId: input.id, actorId: user.id, actorEmail: user.email });
        // Media are immutable. Release the ordering lock before using another pool connection.
        const image = await options.storeImages?.get(input.id, input.logoImageId);
        if (!image) invalid("Il logo selezionato non appartiene a questa sede.");
        if (!await validStoredLogo(image)) invalid("Il logo selezionato non è valido. Caricalo dal Profilo.");
      }
      if (input.headerImageId !== undefined && input.headerImageId !== null) {
        identifier(input.headerImageId);
        await transact(state => {
          if (Object.hasOwn(state.stores, input.id)) operator(state, user, input.id);
          else if (!isSuper(user)) fail("forbidden", "Solo il superadmin può creare una sede.");
        }, { kind: "store", operation: "save", storeId: input.id, actorId: user.id, actorEmail: user.email });
        // Media are immutable. Release the ordering lock before using another pool connection.
        const image = await options.storeImages?.get(input.id, input.headerImageId);
        if (!image) invalid("L’immagine header selezionata non appartiene a questa sede.");
        if (!await validStoredHeader(image)) invalid("L’immagine header selezionata non è valida. Caricala dal Profilo.");
      }
      return transact(state => {
        const existing = Object.hasOwn(state.stores, input.id) ? state.stores[input.id] : undefined;
        if (profileOnly) {
          if (!existing) fail("not_found", "Sede non trovata.");
          input = { ...input, ingredients: existing.ingredients, products: existing.products, ...(existing.menu ? { menu: existing.menu } : {}) };
        }
        if (!existing && !isSuper(user)) fail("forbidden", "Solo il superadmin può creare una sede.");
        if (existing) operator(state, user, input.id);
        mcpStoreWrite(existing, input.id, user.id);
        if (Array.isArray(input.products) && input.products.some(product => record(product) && Object.hasOwn(product, "standaloneAvailable"))) {
          invalid("La disponibilità di acquisto singolo è calcolata dalle categorie del menu.");
        }
        if (input.configurationRevision !== undefined) {
          text(input.configurationRevision, 200);
          if (!/^[a-f0-9]{64}$/.test(input.configurationRevision)) invalid("Versione della configurazione non valida.");
        }
        if (existing && input.configurationRevision !== storeConfigurationVersion(existing)) {
          fail("revision_conflict", "La configurazione è cambiata. Ricarica la sede e ripeti la modifica.");
        }
        const subdomain = input.orderingSubdomain;
        const currentSubdomain = existing?.orderingSubdomain;
        if (subdomain !== undefined && subdomain !== currentSubdomain) {
          if (!isSuper(user)) fail("forbidden", "Solo il superadmin può assegnare il sottodominio.");
          if (!isOrderingSubdomain(subdomain)) fail("invalid_input", "Sottodominio non valido o riservato.");
          if (currentSubdomain || Object.values(state.stores).some(store => store.orderingSubdomain === subdomain)) {
            fail("revision_conflict", "Il sottodominio è già assegnato. Scegli un indirizzo disponibile per una sede senza sottodominio.");
          }
        }
        let next = input.outOfStockBehavior === undefined && existing?.outOfStockBehavior !== undefined
          ? { ...input, outOfStockBehavior: existing.outOfStockBehavior } : input;
        if (input.publicInformation === undefined && existing?.publicInformation !== undefined) {
          next = { ...next, publicInformation: existing.publicInformation };
        }
        if (input.headerImageId === undefined && existing?.headerImageId !== undefined) {
          next = { ...next, headerImageId: existing.headerImageId };
        }
        if (input.logoImageId === undefined && existing?.logoImageId !== undefined) {
          next = { ...next, logoImageId: existing.logoImageId };
        }
        if (input.clientPalette === undefined && existing?.clientPalette !== undefined) {
          next = { ...next, clientPalette: existing.clientPalette };
        }
        if (input.logoBackgroundColor === undefined && existing?.logoBackgroundColor !== undefined) {
          next = { ...next, logoBackgroundColor: existing.logoBackgroundColor };
        }
        if (input.logoCrop === undefined) {
          if (input.logoImageId !== undefined && input.logoImageId !== existing?.logoImageId) next = { ...next, logoCrop: null };
          else if (existing?.logoCrop !== undefined) next = { ...next, logoCrop: existing.logoCrop };
        }
        if (confirmation !== undefined) {
          const geocoding = options.storeGeocoding;
          const confirmed = geocoding && readAddressConfirmation(confirmation, user.id, input.id, now().getTime(), geocoding.signingSecret);
          if (!confirmed) fail("invalid_input", "La conferma dell’indirizzo non è valida o è scaduta. Cerca di nuovo l’indirizzo.");
          const currentLocation = storeLocationKey(existing);
          if (currentLocation !== confirmed.previous && currentLocation !== storeLocationKey(confirmed.location)) {
            fail("revision_conflict", "L’indirizzo della sede è cambiato. Ricarica la sede e cerca di nuovo l’indirizzo.");
          }
          next = { ...next, ...confirmed.location };
        } else if (existing?.address) {
          if ((input.address !== undefined && input.address !== existing.address) ||
            input.latitude !== existing.latitude || input.longitude !== existing.longitude) {
            fail("invalid_input", "Cerca e conferma l’indirizzo prima di modificare la posizione.");
          }
          next = { ...next, address: existing.address };
        } else if (input.address !== undefined) {
          fail("invalid_input", "Cerca e conferma l’indirizzo prima di salvarlo.");
        }
        if (!Array.isArray(input.ingredients) || !Array.isArray(input.slots)) fail("invalid_input", "Configurazione sede incompleta.");
        if (existing && input.ingredients.some(item => {
          const previous = existing.ingredients.find(entry => entry.id === item.id);
          return previous && (previous.unit ?? "pz") !== (item.unit ?? "pz");
        })) invalid("Modifica le unità dal Magazzino.");
        const reserved = ingredientsReserved(state, input.id);
        for (const [ingredientId, quantity] of Object.entries(reserved)) {
          const ingredient = input.ingredients.find(item => item.id === ingredientId);
          if (quantity <= 0) continue;
          if (!ingredient || ingredient.stock === null || ingredient.stock < quantity) fail("inventory_changed", "Le nuove scorte non coprono gli ordini riservati.");
        }
        const instant = now().getTime();
        const availability = scopedAvailability(state, input.id);
        const occupied = availability ? [] : occupiedOrders(state, input.id);
        const occupiedStartsAt = availability ? availability.occupiedSlots.map(slot => slot.startsAt) : occupied.map(order => fulfillmentWindow(order).slotStartsAt);
        if (existing) ensureCalendar(state, existing, instant);
        const currentSchedule = existing?.orderSchedule;
        if (input.orderSchedule !== undefined || currentSchedule || options.activateOrderCalendar) {
          const submittedSchedule = input.orderSchedule === undefined ? undefined : normalizeOrderSchedule({
            ...input.orderSchedule, services:input.orderSchedule.services??currentSchedule?.services
          });
          if (input.orderSchedule !== undefined && !submittedSchedule) fail("invalid_input", "Orari settimanali non validi o sovrapposti.");
          let schedule = currentSchedule ?? createDefaultWeeklyOrderSchedule();
          if (submittedSchedule && (!isDeepStrictEqual(submittedSchedule.days, schedule.days) ||
              !isDeepStrictEqual(submittedSchedule.services, schedule.services))) {
            if (submittedSchedule.revision !== schedule.revision) fail("revision_conflict", "Il calendario è cambiato. Ricarica la sede e ripeti la modifica.");
            schedule = { ...submittedSchedule, revision: schedule.revision + 1 };
          }
          if (existing && !currentSchedule) activateOrderCalendar(state, existing, instant, occupiedStartsAt);
          next = { ...next, orderSchedule: schedule, slots: existing?.slots ?? [] };
        } else {
          for (const occupiedSlot of availability?.occupiedSlots ?? []) {
            const slot = input.slots.find(item => item.id === occupiedSlot.slotId);
            if (!slot && occupiedSlot.activeCount > 0) fail("slot_unavailable", "Non puoi eliminare una fascia con ordini attivi.");
            if (slot && (slot.capacity < occupiedSlot.count || occupiedSlot.activeCount > 0 && Date.parse(slot.startsAt) !== Date.parse(occupiedSlot.startsAt))) fail("slot_unavailable", "La nuova fascia non copre gli ordini già ricevuti.");
          }
          for (const order of occupied) {
            const window = fulfillmentWindow(order);
            const slot = input.slots.find(item => item.id === window.slotId);
            const active = activeReservation(order);
            if (!slot && active) fail("slot_unavailable", "Non puoi eliminare una fascia con ordini attivi.");
            if (slot && (slot.capacity < slotCount(state, input.id, slot.id) || (active && Date.parse(slot.startsAt) !== Date.parse(window.slotStartsAt)))) fail("slot_unavailable", "La nuova fascia non copre gli ordini già ricevuti.");
          }
        }
        if (existing?.menu) {
          next = { ...next, menu: existing.menu, products: existing.products };
        } else if (next.menu) {
          next = { ...next };
          delete next.menu;
        }
        validateStoreConfiguration(next);
        if (!existing?.menu && !profileOnly) {
          if (existing) validateImmutableProductTypes(initialMenuWorkspace(next).published, initialMenuWorkspace(existing), invalid);
          next = { ...next, products: normalizeProductTypes(initialMenuWorkspace(next).published, next.ingredients).products };
          for (const product of next.products) validateProductType(product, next.products, invalid, true);
        }
        if (next.menu) {
          prepareSandwichMenu({ ...next.menu, products: next.products }, next.ingredients, invalid, true);
          validateMenuDraft({ ...next.menu, products: next.products }, next, invalid, true, false);
        }
        if (existing) for (const draft of workspace(state, existing).drafts) {
          prepareSandwichMenu(draft, next.ingredients, invalid);
        }
        if (existing) protectCalendarChanges(state, existing, next, instant, occupiedStartsAt);
        const saved: OrderingState["stores"][string] = copy(next);
        // Cash eligibility is not writable through store or profile configuration.
        if (existing?.cashAllowed === undefined) delete saved.cashAllowed;
        else saved.cashAllowed = existing.cashAllowed;
        delete saved.siteVisibility;
        delete saved.plannedWindows;
        delete saved.operationalSettings;
        if (existing?.operationalSettings) saved.operationalSettings = existing.operationalSettings;
        if (existing?.siteVisibility) saved.siteVisibility = existing.siteVisibility;
        if (currentSubdomain) saved.orderingSubdomain = currentSubdomain;
        delete saved.pendingCopySetup;
        if (existing?.pendingCopySetup && incompleteCopy(saved)) {
          if (saved.acceptingOrders) rejectIncompleteCopy();
          saved.pendingCopySetup = true;
        }
        delete saved.protectedOrderDates;
        delete saved.configurationRevision;
        delete saved.reservedIngredients;
        delete saved.openingHours;
        state.stores[input.id] = saved;
        if (existing && !existing.menu && JSON.stringify(existing.products) !== JSON.stringify(saved.products)) {
          const current = workspace(state, existing);
          saveMenuWorkspace(state, input.id, current, current.drafts);
        }
        return visibleStore(state, saved, user);
      }, { kind: "store", operation: "save", storeId: input.id, actorId: user.id, actorEmail: user.email });
      }

  function operatorRequest(user: IndividualActor, storeId: string, token: string) {
    identifier(storeId);
    text(token, 200);
    const key = JSON.stringify(["operator", storeId, user.id, token]);
    const selection: OrderingSelection = {
      kind: "checkout", operation: "lookup", storeId, actorId: user.id, actorEmail: user.email,
      requests: [{ collection: "idempotency", key }]
    };
    function lookup(state: State, expected?: string) {
      operator(state, user, storeId);
      const prior = state.idempotency[key];
      if (!prior) return null;
      if (expected !== undefined && prior.hash !== expected)
        fail("idempotency_conflict", "Questa chiave è già stata usata per un ordine diverso.");
      return operationalOrderView(copy(getOrder(state, prior.orderId)));
    }
    return { key, selection, lookup };
  }

  async function prepareOperatorOrder(user: IndividualActor, input: OperatorOrderPreview) {
    const { cart, surface, edit } = input;
    if (edit) { identifier(edit.orderId); integer(edit.expectedRevision); }
    validCart(cart);
    if ((surface !== "orders" && surface !== "board") || cart.priceToken !== undefined ||
        cart.benefits !== undefined || (!edit && cart.lines.some(line => line.promotionActivationId !== undefined)))
      fail("invalid_input", "Controlla i dati inseriti.");
    const storeId = cart.storeId;
    const selection: OrderingSelection = { kind: "pricing", operation: "preflight", storeId, cart, orderId: edit?.orderId,
      actorId: user.id, actorEmail: user.email, principals: [] };
    await read(state => operator(state, user, storeId), selection);
    const roads = await prepareRoads(cart);
    function calculate(state: State) {
      operator(state, user, storeId);
      requireRestaurantOrderAccess(state, storeId);
      const store = getStore(state, storeId);
      const original = edit ? getOrder(state, edit.orderId) : undefined;
      if (original) checkEdit(original, input);
      const context = original ? withoutOrder(state, original) : state;
      const before = original && cleanCart(original.cart);
      const after = cleanCart(cart);
      const sameBasket = before && hash([before.lines, before.address]) === hash([after.lines, after.address]);
      if (original && !sameBasket && (original.settlement || original.quote.promotions?.coupons.length ||
          original.quote.promotions?.redeemedPoints || [...original.cart.lines, ...cart.lines].some(line => line.promotionActivationId)))
        fail("invalid_transition", "Per questa comanda puoi modificare solo orario e note.");
      const frozen = original && sameBasket ? {quote: original.quote, recipe: state.reservations?.[original.id]?.ingredients ?? {}} : undefined;
      const window = original && fulfillmentWindow(original);
      if (original && cart.flexibleSlotId && (cart.flexibleSlotId !== original.cart.flexibleSlotId || window?.slotId !== cart.slotId))
        fail("invalid_input", "Verifica la fascia flessibile.");
      // Keep an existing promise during service even when the calendar no longer sells it.
      const retained = window && window.slotId === cart.slotId && Date.parse(window.slotStartsAt) <= now().getTime()
        ? { id: window.slotId, startsAt: window.slotStartsAt, endsAt: window.slotEndsAt, timeZone: window.slotTimeZone }
        : undefined;
      const { quote: base, recipe } = quoteIn(context, cart, retained, undefined, undefined, true, roads, true, frozen);
      if (retained && !sameBasket) {
        const current = orderLocalTime(now().getTime(), store.timeZone);
        const initial = orderLocalTime(Date.parse(retained.startsAt), store.timeZone);
        const calendar = store.orderSchedule?.services;
        const day = calendar?.exceptions[current.date] ?? calendar?.week[(new Date(current.date).getUTCDay()+6)%7];
        if (!store.acceptingOrders || initial.date !== current.date || (day &&
            !day[cart.mode].some(range => range.from <= current.time && current.time < range.until)))
          fail("slot_unavailable", "Il servizio è chiuso.");
        const availability = scopedAvailability(context, storeId);
        const impact = (availability?.planningOrders ?? Object.values(context.orders))
          .filter(order => order.storeId === storeId && order.status !== "cancelled")
          .map(order => [order.id, order.revision]).sort();
        base.operatorWarning = { kitchen: true, riders: cart.mode === "delivery", ovenUnits: base.ovenUnits ?? 0 };
        base.fingerprint = hash([base.fingerprint, base.operatorWarning, store.operationalSettings, impact,
          availability?.slotOccupancy[retained.id]]);
      }
      let quote = flexiblePricing(cart, base, discountFor(state, cart));
      if (original) {
        if (sameBasket) {
          const { operatorWarning: priorWarning, ...snapshot } = original.quote;
          void priorWarning;
          quote = { ...snapshot, slotId: base.slotId, slotStartsAt: base.slotStartsAt, ...(base.slotEndsAt ? {slotEndsAt:base.slotEndsAt} : {}),
            ...(base.slotTimeZone ? {slotTimeZone:base.slotTimeZone} : {}), ...(base.operatorWarning ? {operatorWarning:base.operatorWarning} : {}), fingerprint: base.fingerprint };
        }
        if (!sameBasket) {
          if (original.production?.work.some(work => work.state === "ready") ||
              original.operatorEdits?.some(edit => edit.production?.work.some(work => work.state === "ready"))) {
            const previous = priceLinesIn(context, storeId, [...original.cart.lines, ...extraProduction(original, original.cart.lines)]);
            if (original.quote.recipeRevision !== base.recipeRevision ||
                !isDeepStrictEqual(previous.recipe, state.reservations?.[original.id]?.ingredients))
              fail("inventory_changed", "Le ricette delle lavorazioni sono cambiate. Verifica le scorte.");
          }
          const extra = extraProduction(original, after.lines);
          if (extra.length) {
            const combined = priceLinesIn(context, storeId, [...cart.lines, ...extra]);
            Object.assign(recipe, combined.recipe);
            quote.fingerprint = hash([quote.fingerprint, recipe]);
          }
        }
        if (original.method === "cash" && quote.totalCents > original.quote.totalCents &&
            (store.cashAllowed === false || individualClassification(state, storeId, original.customerId).blacklist))
          fail("online_payment_required", "Per questo ordine è richiesto il pagamento online.");
        quote.editImpact = editImpact(original, quote);
        quote.fingerprint = hash([original.id, original.revision, quote.fingerprint, quote.editImpact]);
      }
      if (surface === "board" && orderLocalTime(Date.parse(quote.slotStartsAt), store.timeZone).date
        !== orderLocalTime(now().getTime(), store.timeZone).date)
        fail("slot_unavailable", "Seleziona un orario di oggi.");
      const plan: OrderingReservationPlan = { configurationRevision: orderingCommercialRevision(store, false),
        priceProtected: false, ingredientIds: Object.keys(recipe), slotIds: [quote.slotId] };
      return { quote, recipe, plan };
    }
    return { selection, calculate, roads };
  }

  async function operatorOrder(actor: IndividualActor | null, input: OperatorOrderInput) {
    const user = authenticated(actor);
    validCart(input.cart);
    text(input.fingerprint, 200);
    if (input.name !== undefined) text(input.name, 200, true);
    if (input.phone !== undefined) text(input.phone, 100, true);
    if ((input.confirmOverride !== undefined && typeof input.confirmOverride !== "boolean") ||
        (input.collectedExternally !== undefined && typeof input.collectedExternally !== "boolean") ||
        !["phone", "counter", "other", ...(input.edit ? ["online"] : [])].includes(input.channel)) fail("invalid_input", "Controlla i dati inseriti.");
    const cart = cleanCart(input.cart);
    const { storeId } = cart;
    const request = operatorRequest(user, storeId, input.idempotencyKey);
    const contact = { name: input.name?.trim() ?? "", phone: input.phone?.trim() ?? "", email: "" };
    const external = input.collectedExternally === true;
    const confirmOverride = input.confirmOverride === true;
    const digest = hash({ cart, contact, external, confirmOverride,
      edit: input.edit && [input.edit.orderId, input.edit.expectedRevision, input.confirmWork, input.settledDifferenceCents], channel: input.channel, surface: input.surface, fingerprint: input.fingerprint });
    const recover = () => read(state => request.lookup(state, digest), request.selection);
    const existing = await recover();
    if (existing) return existing;
    try {
      const { selection, calculate, roads } = await prepareOperatorOrder(user, input);
      const { plan } = await read(calculate, selection);
      const orderId = input.edit?.orderId ?? id();
      identifier(orderId);
      return await transact(state => {
        const previous = request.lookup(state, digest);
        if (previous) return previous;
        const { quote, recipe } = calculate(state);
        verifyReservationPlan(state, recipe, quote.slotId);
        if (quote.fingerprint !== input.fingerprint) fail("price_changed", "Il riepilogo è cambiato: controlla e conferma nuovamente.");
        if (quote.operatorWarning && !confirmOverride) fail("slot_unavailable", "Conferma la deroga per questo orario.");
        if (!quote.operatorWarning && confirmOverride) fail("invalid_input", "Controlla i dati inseriti.");
        if (input.edit) {
          const original = getOrder(state, orderId);
          applyOperatorEdit(state, original, { ...input, cart: { ...cart, ...(original.cart.benefits ? { benefits: original.cart.benefits } : {}) } }, quote, user.id, now().toISOString());
          if (cart.mode === "delivery" && cart.address && roads) {
            const store = getStore(state, storeId);
            original.riderMinutes = { out: Math.ceil(roads(store, cart.address, "car") ?? 0),
              back: Math.ceil(roads(cart.address, store, "car") ?? 0) };
          } else delete original.riderMinutes;
          if (original.status === "ready") assignReadyOrder(state, original, now());
          reservations(state)[orderId] = { ingredients: recipe, slotId: quote.slotId };
          state.idempotency[request.key] = { hash: digest, orderId };
          return operationalOrderView(copy(original));
        }
        if (!external && quote.totalCents > 0) requireRestaurantOrderAccess(state, storeId, "cash");
        if (Object.hasOwn(state.orders, orderId)) fail("service_unavailable", "Identificatore ordine già esistente.");
        const createdAt = now().toISOString();
        const order: IndividualOrder = {
          id: orderId, storeId, customerId: "guest:" + orderId, operator: { actorId: user.id, channel: input.channel, ...(confirmOverride ? { confirmOverride: true } : {}) },
          cart, contact, quote, notes: cart.notes, status: "accepted", createdAt, submittedAt: createdAt,
          method: external ? "external" : "cash", payment: external || quote.totalCents === 0 ? "paid" : "cash_due",
          acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
          unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1
        };
        if (cart.mode === "delivery" && cart.address && roads) {
          const store = getStore(state, storeId);
          Object.assign(order, { riderMinutes: { out: Math.ceil(roads(store, cart.address, "car") ?? 0),
            back: Math.ceil(roads(cart.address, store, "car") ?? 0) } });
        }
        state.orders[orderId] = order;
        reservations(state)[orderId] = { ingredients: recipe, slotId: quote.slotId };
        state.idempotency[request.key] = { hash: digest, orderId };
        return operationalOrderView(copy(order));
      }, { ...request.selection, kind: "checkout", operation: "reserve", cart, principals: [], plan,
        orderId: input.edit?.orderId, creates: input.edit ? [] : [{ collection: "orders", id: orderId }] });
    } catch (error) {
      const recovered = await recover();
      if (recovered) return recovered;
      throw error;
    }
  }

  const service: RiderOrderingService = {
    operatorOrder,
    async operatorQuote(actor, input) {
      const { selection, calculate } = await prepareOperatorOrder(authenticated(actor), input);
      return (await read(calculate, selection)).quote;
    },
    async operatorContact(actor, storeId, phone) {
      const user = authenticated(actor);
      identifier(storeId);
      text(phone, 100);
      return read(state => {
        operator(state, user, storeId);
        return lookupOperatorContact(Object.values(state.orders), storeId, phone, now(), options.requireCoordinateTime);
      }, { kind: "orders", operation: "history", storeId, actorId: user.id, actorEmail: user.email });
    },
    async recoverOperatorOrder(actor, storeId, token) {
      const request = operatorRequest(authenticated(actor), storeId, token);
      return read(state => request.lookup(state), request.selection);
    },
    operationalBoard: createOperationalBoardService({
      demand:options.demand, read, transact, now, authorize: operator, slots: (state,store,instant)=> options.requireServiceCalendar&&!store.orderSchedule?.services?[]:store.operationalSettings?.planning?.enabled
        ? windows(store,upcomingOrderSlots(state,store,instant),instant).normal
        : remainingSlots(state,store,instant), roadTimes: options.operationalRoadTimes
    }),
    customerClassification: {
      classification(actor, storeId) {
        return read(state => {
          operator(state, actor, storeId);
          return copy(classification(state, storeId));
        }, { kind: "classification", operation: "read", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      saveClassification(actor, storeId, customerId, input) {
        identifier(customerId);
        return transact(state => {
          operator(state, actor, storeId);
          const current = classification(state, storeId);
          const linked = state.__context?.classificationCustomerLinked
            ?? Object.values(state.orders).some(order => !order.operator && order.storeId === storeId && order.customerId === customerId);
          if (!linked && !Object.hasOwn(current.customers, customerId)) fail("forbidden", "Il cliente non appartiene a questa sede.");
          return changeClassification(state, storeId, customerId, input);
        }, { kind: "classification", operation: "write", storeId, targetCustomerId: customerId, actorId: actor?.id, actorEmail: actor?.email });
      },
      saveTag(actor, storeId, tagId, input) {
        identifier(tagId);
        return transact(state => {
          operator(state, actor, storeId);
          return changeCustomerTag(state, storeId, tagId, input);
        }, { kind: "classification", operation: "write", storeId, actorId: actor?.id, actorEmail: actor?.email });
      }
    },
    inventoryImport: {
      preview(actor, input) {
        return read(state => {
          const { receipt, fingerprint } = previewInventory(state, actor, input);
          return { ...receipt, fingerprint };
        }, inventorySelection(actor, input.storeId, mcpFingerprint([actor.id, input.storeId, input.requestId])));
      },
      apply(actor, input, signature) {
        const { storeId, requestId } = input;
        const key = mcpFingerprint([actor.id, storeId, requestId]);
        return transact(state => {
          operator(state, actor, storeId);
          const previous = state.inventoryReceipts?.[key];
          const hash = mcpFingerprint([input, signature]);
          if (previous && previous.fingerprint !== hash) fail("idempotency_conflict", "Richiesta già utilizzata.");
          if (previous) return copy(previous.receipt);
          const { receipt, fingerprint } = previewInventory(state, actor, input);
          if (signature !== fingerprint) fail("revision_conflict", "Rileggi il magazzino e conferma la nuova anteprima.");
          const store = getStore(state, storeId);
          for (const row of receipt.rows) {
            if (row.create) store.ingredients.push({ id: row.ingredientId, name: row.name, stock: row.after, unit: row.unit });
            else store.ingredients.find(item => item.id === row.ingredientId)!.stock = row.after;
          }
          (state.inventoryReceipts ??= {})[key] = { storeId, fingerprint: hash, receipt };
          return copy(receipt);
        }, inventorySelection(actor, storeId, key));
      },
      status(actor, storeId, requestId) {
        const key = mcpFingerprint([actor.id, storeId, requestId]);
        return read(state => {
          operator(state, actor, storeId);
          return copy(state.inventoryReceipts?.[key]?.receipt ?? null);
        }, inventorySelection(actor, storeId, key));
      }
    },
    inventory: {
      async names(actor, storeId, ids) {
        const user = authenticated(actor);
        identifier(storeId);
        if (!Array.isArray(ids) || !ids.length || ids.length > 20 || new Set(ids).size !== ids.length) invalid("Selezione non valida.");
        for (const id of ids) identifier(id);
        return read(state => {
          operator(state, user, storeId);
          const store = getStore(state, storeId);
          return ids.map(id => store.ingredients.find(item => item.id === id)?.name ?? fail("not_found", "Ingrediente non trovato."));
        }, { kind: "stores", operation: "catalogs", storeIds: [storeId] });
      },
      async save(actor, storeId, mutation) {
        const user = authenticated(actor);
        identifier(storeId);
        validateInventoryMutation(mutation, invalid);
        return transact(state => {
          const store = getStore(state, storeId);
          operator(state, user, storeId);
          const ingredients = applyInventoryMutation(inventoryWithDoses(store), mutation, invalid,
            message => fail("revision_conflict", message), message => fail("not_found", message));
          const reserved = ingredientsReserved(state, storeId);
          for (const ingredient of ingredients) {
            if ((ingredient.stock ?? 0) < (reserved[ingredient.id] ?? 0)) {
              fail("inventory_changed", "Le nuove scorte non coprono gli ordini riservati.");
            }
          }
          const saved = { ...store, ingredients };
          const changes = mutation.updates.filter(update => update.changes.unit);
          if (changes.length) {
            if (mutation.expectedRevision !== storeConfigurationVersion(store)) fail("revision_conflict", "Magazzino modificato. Rileggi prima di cambiare unità.");
            const current = copy(workspace(state, store));
            for (const update of changes) {
              if (reserved[update.ingredientId] > 0) fail("inventory_changed", "Ingrediente riservato da ordini in corso.");
              applyUnitChange(ingredients.find(item => item.id === update.ingredientId)!, update, [current.published, ...current.drafts], invalid);
            }
            const { products, ...published } = current.published;
            saved.products = products;
            if (store.menu) saved.menu = published;
            saveMenuWorkspace(state, storeId, current, current.drafts);
          }
          state.stores[storeId] = saved;
          return visibleStore(state, saved, user);
        }, { kind: "store", operation: "save", storeId, actorId: user.id, actorEmail: user.email });
      }
    },
    ...(options.environment === "test" ? {
      sandbox: {
        order: sandboxOrder,
        async checkout(caller: IndividualActor, customer: IndividualActor, key: SandboxOrderKey,
          input: Omit<import("@pizzaos/domain").IndividualCheckout, "idempotencyKey">) {
          if (input.cart.storeId !== key.storeId) invalid("Il carrello deve appartenere alla sede della prova.");
          const { order } = await checkoutCanonical(customer, { ...input, idempotencyKey: sandboxOrderRequest(caller, key) }, undefined, caller);
          return order;
        },
        async advance(caller: IndividualActor, customer: IndividualActor, key: SandboxOrderKey, revision: number,
          input: IndividualAction, rider?: IndividualActor) {
          const order = await sandboxOrder(caller, customer, key);
          if (!order) fail("not_found", "Prova ordine non trovata.");
          const scope = { caller, customer, storeId: key.storeId, revision };
          if (order.cart.mode === "delivery" && input.action === "complete") {
            if (!rider) fail("forbidden", "Serve il rider assegnato alla prova.");
            return performAction(rider, order.id, input, "rider", scope);
          }
          return performAction(caller, order.id, input, undefined, scope);
        },
        activate(actor: IndividualActor, input: import("./ordering-contract").SandboxActivation) {
          const user = authenticated(actor);
          return transact(state => {
            const store = getStore(state, input.storeId);
            operator(state, user, store.id);
            if (store.pendingCopySetup && (!options.operationalSandbox || !store.address)) rejectIncompleteCopy();
            if (store.acceptingOrders || storeConfigurationVersion(store) !== input.configurationRevision || store.menu?.id !== input.menuId) {
              fail("revision_conflict", "La configurazione o il menu pubblicato è cambiato. Ripeti la verifica anonima.");
            }
            const promotions = offerCollection(state, store.id).items;
            const at = now();
            if (!input.promotionIds.every(id => promotions.some(item => item.id === id && item.published?.inHome && activePublicOffer(item, at)))) {
              fail("revision_conflict", "I banner pubblicati sono cambiati. Ripeti la verifica anonima.");
            }
            requireRestaurantOrderAccess(state, store.id);
            const publicStore = visibleStore(state, store);
            if (!publicStore.slots.some(slot => slot.capacity > 0)) fail("slot_unavailable", "Configura almeno una fascia prenotabile.");
            if (!publicStore.products.some(product => product.available && product.standaloneAvailable !== false && !product.soldOut)) {
              fail("product_unavailable", "Rendi disponibile almeno un prodotto del menu pubblicato.");
            }
            store.acceptingOrders = true;
            return visibleStore(state, store, user);
          }, { kind: "store", operation: "save", sandboxActivation: true, storeId: input.storeId, actorId: user.id, actorEmail: user.email });
        }
      }
    } : {}),
    profile: {
      async save(actor, input, confirmation) {
        authenticated(actor);
        validateStoreProfileInput(input, invalid);
        validateStoreConfiguration({ ...input, ingredients: [], products: [] });
        if (confirmation !== undefined) text(confirmation, 4044);
        return saveStoreConfiguration(actor, input, confirmation, true);
      }
    },
    ingredients: {
      preview(actor, storeId, ingredientId) {
        return read(state => {
          operator(state, actor, storeId);
          identifier(ingredientId);
          const store = getStore(state, storeId);
          const plan = ingredientRemovalPlan(store, workspace(state, store), ingredientId);
          if (!plan) fail("not_found", "Ingrediente non trovato.");
          return plan;
        }, { kind: "store", operation: "ingredient-preview", storeId, ingredientId, actorId: actor?.id, actorEmail: actor?.email });
      },
      remove(actor, storeId, ingredientId, request) {
        return transact(state => {
          operator(state, actor, storeId);
          identifier(ingredientId);
          const store = getStore(state, storeId);
          const current = workspace(state, store);
          const plan = ingredientRemovalPlan(store, current, ingredientId);
          if (!plan) fail("not_found", "Ingrediente non trovato.");
          if (!record(request) || Object.keys(request).some(key => !["revision", "choices"].includes(key))
            || typeof request.revision !== "string" || !Array.isArray(request.choices)) invalid("Scelte di eliminazione non valide.");
          if (request.revision !== plan.revision) fail("revision_conflict", "Menu o magazzino modificati. Ricarica il piano di eliminazione.");
          if ((ingredientsReserved(state, storeId)[ingredientId] ?? 0) > 0) {
            fail("inventory_changed", "L’ingrediente è impegnato in ordini in corso. Completa o annulla gli ordini prima di eliminarlo.");
          }
          const inventory = inventoryWithDoses(store);
          const sources = ingredientRemovalSources(current, ingredientId, (value, replacementId, dough) => {
            const from = plan.ingredient.unit ?? "pz";
            const replacement = inventory.find(item => item.id === replacementId);
            const to = replacement?.unit ?? "pz";
            if (!dough && compatibleUnits(from, to)) return replacement?.productDose ?? null;
            return convertQuantity(value, from, to) ?? invalid("Scegli un sostituto con unità compatibile e dose rappresentabile.");
          });
          const choices = new Map<string, string | null>();
          const replacements = new Set(plan.replacements.map(item => item.id));
          for (const choice of request.choices) {
            if (!record(choice) || Object.keys(choice).some(key => !["targetId", "replacementId"].includes(key))
              || typeof choice.targetId !== "string" || choices.has(choice.targetId)
              || choice.replacementId !== null && (typeof choice.replacementId !== "string" || !replacements.has(choice.replacementId))) {
              invalid("Scegli una rimozione o un ingrediente sostitutivo valido per ogni voce.");
            }
            choices.set(choice.targetId, choice.replacementId);
          }
          if (choices.size !== sources.targets.length || sources.targets.some(target => !choices.has(target.view.id))) {
            invalid("Completa le scelte per tutti i prodotti e componenti coinvolti.");
          }
          for (const target of sources.targets) {
            const replacementId = choices.get(target.view.id)!;
            if (replacementId === null && target.view.replacementOnly) invalid("Gli impasti richiedono un ingrediente sostitutivo.");
            target.apply(replacementId);
          }
          const ingredients = inventory.filter(item => item.id !== ingredientId);
          const ids = new Set(ingredients.map(item => item.id));
          const next = { ...store, ingredients };
          const menus = sources.menus.map((menu, index) => {
            removeIngredientOffers(menu, ingredientId);
            let prepared = preparePizzaMenu(menu, ids, invalid, false, ingredients);
            if (index === 0) prepared = preparePizzaMenu(prepared, ids, invalid, true);
            prepared = prepareSandwichMenu(prepared, ingredients, invalid, index === 0);
            prepared = normalizeProductTypes(prepared, ingredients);
            validateStoreConfiguration({ ...next, products: prepared.products }, index !== 0);
            if (index !== 0 || store.menu) validateMenuDraft(prepared, next, invalid, index === 0, false);
            return prepared;
          });
          const { products, ...published } = menus[0];
          next.products = products;
          if (store.menu) next.menu = published;
          state.stores[storeId] = next;
          saveMenuWorkspace(state, storeId, current, menus.slice(1));
          return visibleStore(state, next, actor);
        }, { kind: "store", operation: "ingredient-remove", storeId, ingredientId, actorId: actor?.id, actorEmail: actor?.email });
      }
    },
    demo: {
      preview(actor, input) {
        return read(state => {
          operator(state, actor, input.storeId);
          if (getStore(state, input.storeId).acceptingOrders) fail("forbidden", "Disattiva gli ordini prima di importare il menu.");
          const { draft } = planDemoMenu(state, input);
          return { fingerprint: mcpPreviewSignature(actor.id, mcpFingerprint(input), options.demoImportSecret), draft: copy(draft), ingredients: copy(input.ingredients) };
        }, demoSelection(actor, input.storeId, "workspace"));
      },
      apply(actor, input, fingerprint) {
        return transact(state => {
          operator(state, actor, input.storeId);
          if (getStore(state, input.storeId).acceptingOrders) fail("forbidden", "Disattiva gli ordini prima di importare il menu.");
          const hash = mcpFingerprint(input);
          const key = mcpFingerprint([actor.id, input.storeId, input.requestId]);
          const previous = state.demoMenuReceipts?.[key];
          if (previous && previous.fingerprint !== hash) fail("idempotency_conflict", "Questa chiave identifica un altro import.");
          if (previous) return copy(previous.receipt);
          if (mcpPreviewSignature(actor.id, hash, options.demoImportSecret) !== fingerprint) {
            fail("revision_conflict", "I dati non corrispondono all’anteprima dell’import.");
          }
          const { next, current, draft } = planDemoMenu(state, input);
          state.stores[input.storeId] = next;
          saveMenuWorkspace(state, input.storeId, current, [...current.drafts, copy(draft)]);
          const receipt = { draftId: draft.id, revision: workspace(state, next).revision, configurationRevision: storeConfigurationVersion(next) };
          (state.demoMenuReceipts ??= {})[key] = { storeId: input.storeId, fingerprint: hash, receipt };
          return copy(receipt);
        }, demoSelection(actor, input.storeId, "save-draft", input.requestId));
      },
      status(actor, storeId, requestId) {
        return read(state => {
          operator(state, actor, storeId);
          return copy(state.demoMenuReceipts?.[mcpFingerprint([actor.id, storeId, requestId])]?.receipt ?? null);
        }, demoSelection(actor, storeId, "workspace", requestId));
      },
      withStore(actor, storeId, action) {
        return transact(state => {
          operator(state, actor, storeId);
          mcpStoreWrite(getStore(state, storeId), storeId, actor.id);
          return action();
        }, { kind: "store", operation: "access", storeId, actorId: actor.id, actorEmail: actor.email });
      }
    },
    group: groupCapability,
    menu: {
      updatePublishedSuggestions(actor, storeId, mutation) {
        return transact(state => {
          operator(state, actor, storeId);
          validatePublishedSuggestions(mutation, invalid);
          const store = getStore(state, storeId);
          const current = workspace(state, store);
          if (current.published.id !== mutation.menuId) fail("revision_conflict", "Il menu pubblicato è cambiato. Ricarica prima di modificare i suggerimenti.");
          const next = applyPublishedSuggestions(current.published, mutation, invalid,
            message => fail("revision_conflict", message), message => fail("not_found", message));
          const { products, ...published } = next;
          store.products = products;
          if (store.menu) store.menu = published;
          saveMenuWorkspace(state, storeId, current, current.drafts);
          return copy(workspace(state, store));
        }, { kind: "store", operation: "update-suggestions", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      workspace(actor, storeId) {
        return read(state => { operator(state, actor, storeId); return copy(workspace(state, getStore(state, storeId))); }, { kind: "store", operation: "menu-read", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      updatePublished(actor, storeId, mutation) {
        return transact(async state => {
          operator(state, actor, storeId);
          const store = getStore(state, storeId);
          mcpStoreWrite(store, storeId, actor?.id, "update-published");
          const current = workspace(state, store);
          const source = updateMenuSource(current.published, mutation);
          validateDraftHeader(source, invalid);
          validateImmutableProductTypes(source, current, invalid);
          const synchronized = preparePizzaMenu(source, new Set(store.ingredients.map(item => item.id)), invalid, false, inventoryWithDoses(store));
          const next = preparePublishedDraft(store, synchronized);
          ensureMenuChangesApplied(next, mutation);
          const previousCatalog = current.published.pizzaCatalog;
          const previousImages = new Set([...current.published.products, ...previousCatalog?.tastes ?? [], ...previousCatalog?.formulas ?? []].flatMap(product => product.imageId ?? []));
          const nextImages = new Set([...next.products, ...next.pizzaCatalog?.tastes ?? [], ...next.pizzaCatalog?.formulas ?? []].flatMap(product => product.imageId ?? []));
          const addedImages = [...nextImages].filter(imageId => !previousImages.has(imageId));
          if (!await ownsMenuImages(options.storeImages, storeId, addedImages)) invalid("La foto selezionata non appartiene a questa sede.");
          const { products, ...published } = next;
          const impact = offerPublicationImpact(state, storeId, published.id, { menu: published, products });
          if (impact.promotions.length) invalid(`Correggi o sospendi le promozioni prima di salvare il menu: ${impact.promotions.map(item => item.title).join(", ")}.`);
          store.ingredients = inventoryWithDoses(store);
          store.menu = copy(published);
          store.products = copy(products);
          store.ingredients = inventoryWithDoses(store);
          saveMenuWorkspace(state, storeId, current, current.drafts);
          return copy(workspace(state, store));
        }, { kind: "store", operation: "update-published", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      saveDraft(actor, storeId, revision, draft) {
        return transact(state => {
          operator(state, actor, storeId);
          const store = getStore(state, storeId);
          mcpStoreWrite(store, storeId, actor?.id);
          const current = workspace(state, store);
          menuRevision(current, revision);
          draft = prepareDraft(store, current, draft);
          const previous = current.drafts.findIndex(item => item.id === draft.id);
          if (previous < 0 && current.drafts.length >= 20) invalid("Hai raggiunto il numero massimo di bozze.");
          const drafts = previous < 0 ? [...current.drafts, copy(draft)] : current.drafts.map(item => item.id === draft.id ? copy(draft) : item);
          saveMenuWorkspace(state, storeId, current, drafts);
          return copy(workspace(state, store));
        }, { kind: "store", operation: "save-draft", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      removeDraft(actor, storeId, revision, draftId) {
        return transact(state => {
          operator(state, actor, storeId);
          identifier(draftId);
          const store = getStore(state, storeId);
          const current = workspace(state, store);
          menuRevision(current, revision);
          const drafts = current.drafts.filter(item => item.id !== draftId);
          if (drafts.length === current.drafts.length) fail("not_found", "Bozza del menu non trovata.");
          saveMenuWorkspace(state, storeId, current, drafts);
          return copy(workspace(state, store));
        }, { kind: "store", operation: "remove-draft", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      previewPublication(actor, storeId, revision, draftId) {
        return read(state => {
          operator(state, actor, storeId); identifier(draftId);
          const store = getStore(state, storeId); const current = workspace(state, store); menuRevision(current, revision);
          let draft = current.drafts.find(item => item.id === draftId); if (!draft) fail("not_found", "Bozza del menu non trovata.");
          const inventory = inventoryWithDoses(store);
          draft = preparePizzaMenu(syncPizzaInventory(draft, inventory), new Set(inventory.map(item => item.id)), invalid, true, inventory);
          draft = prepareSandwichMenu(draft, store.ingredients, invalid, true);
          return offerPublicationImpact(state, storeId, draftId, { menu: draft, products: normalizeProductTypes(draft, store.ingredients).products });
        }, { kind: "store", operation: "workspace", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      publish(actor, storeId, revision, draftId, promotionRevision) {
        return transact(state => {
          operator(state, actor, storeId);
          identifier(draftId);
          const store = getStore(state, storeId);
          mcpStoreWrite(store, storeId, actor?.id);
          const current = workspace(state, store);
          menuRevision(current, revision);
          let draft = current.drafts.find(item => item.id === draftId);
          if (!draft) fail("not_found", "Bozza del menu non trovata.");
          draft = preparePublishedDraft(store, draft);
          const { products, ...menu } = copy(draft);
          const impact = offerPublicationImpact(state, storeId, draftId, { menu, products });
          if ((impact.promotions.length > 0 || promotionRevision !== undefined) && promotionRevision !== impact.promotionRevision) fail("revision_conflict", "Le promozioni coinvolte sono cambiate: riapri la conferma di pubblicazione.");
          store.ingredients = inventoryWithDoses(store);
          store.menu = menu;
          store.products = products;
          store.ingredients = inventoryWithDoses(store);
          suspendInvalidOffers(state, storeId);
          const drafts = current.drafts.filter(item => item.id !== draftId);
          if (current.published.products.length) drafts.push(current.published);
          saveMenuWorkspace(state, storeId, current, drafts);
          return copy(workspace(state, store));
        }, { kind: "store", operation: "publish", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      imageAccess(actor, storeId, imageId) {
        return read(state => {
          const store = getStore(state, storeId);
          if (imageId !== undefined) {
            identifier(imageId);
            if (!store.siteVisibility?.hidden && state.__context?.restaurantAccess?.[storeId]?.published !== false) {
              const matches = store.products.filter(product => product.imageId === imageId);
              if (matches.some(product => !referencesGoldenProduct(product, store.products))) return "published";
              if (matches.length && individualClassification(state, storeId, actor?.id).goldenlist) return "private";
            }
            if (!member(state, actor, storeId)) fail("not_found", "Foto non trovata.");
          } else operator(state, actor, storeId);
          return "private";
        }, { kind: "store", operation: imageId === undefined ? "image-upload" : "image", storeId, actorId: actor?.id, actorEmail: actor?.email });
      },
      preferences(actor) {
        const { id } = authenticated(actor);
        return read(state => copy(state.foodPreferences && Object.hasOwn(state.foodPreferences, id) ? state.foodPreferences[id] : { avoid: [] }), { kind: "preferences", operation: "read", customerId: id });
      },
      savePreferences(actor, value) {
        const { id } = authenticated(actor);
        identifier(id);
        const preferences = normalizeFoodPreferences(value, invalid);
        return transact(state => {
          if (preferences.avoid.length) (state.foodPreferences ??= {})[id] = preferences;
          else if (state.foodPreferences) delete state.foodPreferences[id];
          return copy(preferences);
        }, { kind: "preferences", operation: "save", customerId: id });
      }
    },
    async session(actor) {
      if (!actor) return { actor: null, superadmin: false, storeIds: [] };
      authenticated(actor);
      return read(state => ({ actor: copy(actor), superadmin: isSuper(actor), storeIds: isSuper(actor) ? Object.keys(state.stores)
        : state.memberships.filter(item => item.email.toLowerCase() === actor.email.trim().toLowerCase()).map(item => item.storeId) }), { kind: "identity", operation: "session", actorId: actor.id, actorEmail: actor.email, superadmin: isSuper(actor) });
    },
    async stores(actor) { return readCatalog(undefined, state => Object.values(state.stores)
      .filter(store => (!store.siteVisibility?.hidden && state.__context?.restaurantAccess?.[store.id]?.published !== false) || member(state, actor, store.id))
      .map(store => visibleStore(state, store, actor))); },
    async catalog(storeId, actor) { return paymentAvailability(await readCatalog([storeId], state => visibleStore(state, getStore(state, storeId), actor))); },
    async customerCatalog(storeId, actor) { return paymentAvailability(await readCatalog([storeId], state => visibleStore(state, getStore(state, storeId), actor, true, true))); },
    async menuTelemetryCatalog(storeId) {
      return read(state => {
        const { id, menu, orderingSubdomain, products, timeZone } = visibleStore(state, getStore(state, storeId), null, false, true);
        return { id, menu, orderingSubdomain, products, timeZone };
      }, { kind: "stores", operation: "catalogs", storeIds: [storeId] });
    },
    async cartPrices(storeId, input, actor) {
      identifier(storeId);
      if (!record(input) || !priceTokenValid(input.token) || !["read", "start", "extend", "renew", "review"].includes(input.action)
        || !Array.isArray(input.lines) || input.lines.length > 100
        || Object.keys(input).some(key => !["token", "action", "lines", "revision", "expectedUnitCents", "lineIndex"].includes(key))) invalid("Sessione prezzi non valida.");
      if (input.lines.length) validateIndividualLines(input.lines);
      if (input.expectedUnitCents !== undefined) integer(input.expectedUnitCents);
      if (input.lineIndex !== undefined) integer(input.lineIndex);
      if (input.revision !== undefined) text(input.revision, 64);
      const key = priceWindowKey(storeId, input.token);
      const access = input.action === "read" ? read : transact;
      return access(state => {
        const store = getStore(state, storeId);
        const goldenAllowed = individualClassification(state, storeId, actor?.id).goldenlist;
        const catalog = currentPriceCatalog(store, goldenAllowed);
        const concealed = (line: IndividualLine) => !goldenAllowed && restrictedLine(store, line);
        const lines = input.lines.map((line, lineIndex) => ({ line, lineIndex }));
        const instant = now().getTime();
        let current = state.cartPriceWindows?.[key];
        const before = priceView(current, catalog, lines, instant, concealed);
        const firstPublicLine = lines.find(entry => !concealed(entry.line));
        if (input.action === "start" && !current && firstPublicLine) {
          current = newPriceWindow(storeId, catalog, instant);
          const first = firstPublicLine;
          const observed = linePrices(catalog, first.line);
          if (!first.line.promotionActivationId && (!observed || input.expectedUnitCents !== undefined && observed.unitCents !== input.expectedUnitCents)) {
            rememberFirstOffer(current, first, input.expectedUnitCents ?? 0);
          }
        } else if (input.action !== "read" && input.action !== "start") {
          if (before.revision !== input.revision) priceReview();
          if (input.action === "extend" && current && before.canExtend) {
            current.expiresAt += PRICE_EXTENSION_MS;
            current.extended = true;
          } else if (input.action === "renew" && lines.length && (!current || current.firstOffer || instant >= current.expiresAt)) {
            if (before.changes.some(change => change.currentUnitCents === null)) priceReview();
            current = newPriceWindow(storeId, catalog, instant);
          } else if (input.action === "review" && current && !current.firstOffer && instant < current.expiresAt) {
            const entry = lines.find(line => line.lineIndex === input.lineIndex);
            if (!entry || !before.changes.some(change => change.lineIndex === entry.lineIndex && change.structural)
              || !reviewPriceLine(current, catalog, entry)) priceReview();
          } else priceReview();
        }
        if (current && input.action !== "read") (state.cartPriceWindows ??= {})[key] = current;
        return { ...priceView(current, catalog, lines, instant, concealed), catalog: priceDisplay(state, storeId, current, actor) };
      }, { kind: "pricing", operation: "cart-prices", storeId, actorId: actor?.id, actorEmail: actor?.email, requests: priceRequests(storeId, input.token) });
    },
    async assistedProducts(actor, cart) {
      const user = authenticated(actor);
      validateIndividualLines(cart.lines);
      const principals = [`actor:${user.id}`, ...cartOfferPrincipals(cart)];
      return read(state => {
        validateOfferLines(state, cart.storeId, cart.lines, principals);
        assertIndividualCartState(state, { actor: user }, cart.storeId);
        const rules = individualClassification(state, cart.storeId, user.id);
        const { lines, subtotalCents } = priceLinesIn(state, cart.storeId, cart.lines, undefined, undefined, rules.goldenlist);
        return copy({ lines, subtotalCents });
      }, { kind: "pricing", operation: "quote", storeId: cart.storeId, cart, actorId: user.id, actorEmail: user.email, principals });
    },
    async quote(cart, actor) { validCart(cart); const roads=await prepareRoads(cart); const principals = [...(actor ? [`actor:${actor.id}`] : []), ...cartOfferPrincipals(cart)]; return transact(state => { validateOfferLines(state, cart.storeId, cart.lines, principals); assertIndividualCartState(state, { actor: actor ?? null }, cart.storeId); const quote = quoteIn(state, cart, undefined, undefined, actor?.id, true,roads).quote; return copy(flexiblePricing(cart, options.priceQuote ? options.priceQuote(state, cart, quote, actor) : quote, discountFor(state,cart))); }, { kind: "pricing", operation: "quote", storeId: cart.storeId, cart, actorId: actor?.id, actorEmail: actor?.email, principals, requests: priceRequests(cart.storeId, cart.priceToken) }); },
    async customerAttempt(actor, storeId, requestId, orderId) {
      const user = authenticated(actor);
      const key = JSON.stringify(orderId ? [user.id, orderId, requestId] : [user.id, requestId]);
      return read(state => {
        const addition = orderId ? state.additionIdempotency?.[key] : undefined;
        const attempt = orderId ? addition : state.idempotency[key];
        if (!attempt) return null;
        const order = getOrder(state, attempt.orderId);
        if (order.customerId !== user.id || order.storeId !== storeId || (orderId && order.id !== orderId)) return null;
        return { order: operationalOrderView(copy(order)), ...(addition ? { additionId: addition.additionId } : {}) };
      }, orderId ? { kind: "order", operation: "addition-quote", orderId, actorId: user.id, actorEmail: user.email,
        requests: [{ collection: "additionIdempotency", key }] }
        : { kind: "checkout", operation: "lookup", storeId, actorId: user.id, actorEmail: user.email,
          requests: [{ collection: "idempotency", key }] });
    },
    async checkout(actor, input, expected) {
      const result = await checkoutCanonical(actor, input, undefined, undefined, expected);
      return { ...result, order: operationalOrderView(result.order) };
    },
    async orders(actor, storeId, customerStoreId) {
      const user = authenticated(actor);
      return read(state => {
        if (storeId !== undefined) operator(state, user, storeId);
        return Object.values(state.orders).filter(order => storeId === undefined
          ? order.customerId === user.id && (customerStoreId === undefined || order.storeId === customerStoreId)
          : order.storeId === storeId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(operationalOrderView);
      }, { kind: "orders", operation: "history", storeId, customerStoreId, actorId: user.id, actorEmail: user.email });
    },
    async reconcile(actor, orderId) {
      await transact(state => viewer(state, actor, getOrder(state, orderId)), { kind: "order", operation: "authorize", orderId, actorId: actor?.id, actorEmail: actor?.email });
      await expireOrder(orderId);
      const original = await paymentOrder(orderId, true);
      const additions = await settleAdditions(orderId, true);
      const pending = original.clientSecret ? original : additions;
      return { order: operationalOrderView(additions.order), ...(pending.clientSecret ? { clientSecret: pending.clientSecret, ...(pending.stripeAccount ? { stripeAccount: pending.stripeAccount } : {}), ...(pending.authenticationRequired ? { authenticationRequired: true } : {}) } : {}) };
    },
    action(actor, orderId, input, customerOnly, expectedRevision) { return performAction(actor, orderId, input, customerOnly ? "customer" : undefined, undefined, expectedRevision).then(operationalOrderView); },
    riderProgress(actor, orderId, action, collection) { return performAction(actor, orderId, action === "dispatch" ? { action } : { action: "complete", collection }, "rider").then(operationalOrderView); },
    async notes(actor, orderId, notes) {
      const user = authenticated(actor); text(notes, 2000, true);
      return transact(state => {
        const order = getOrder(state, orderId);
        if (order.customerId !== user.id) fail("forbidden", "Solo il cliente può modificare le note.");
        if (!["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status)) fail("invalid_transition", "La preparazione è iniziata: le note non sono più modificabili.");
        if (order.notes !== notes) { order.notes = notes; changed(order); }
        return operationalOrderView(copy(order));
      }, { kind: "order", operation: "notes", orderId, actorId: user.id, actorEmail: user.email });
    },
    async additionQuote(actor, orderId, lines) {
      await transact(state => customerBeforePreparation(actor, getOrder(state, orderId)), { kind: "order", operation: "addition-quote", orderId, actorId: actor?.id, actorEmail: actor?.email });
      await expireOrder(orderId);
      return transact(state => {
        const order = getOrder(state, orderId); customerBeforePreparation(actor, order);
        if (order.simulatedCard || order.method === "external") fail("invalid_transition", "Ordine non modificabile.");
        requireRestaurantOrderAccess(state, order.storeId, order.method);
        if (order.additions?.some(unresolvedAddition)) fail("payment_unresolved", "Un'aggiunta è ancora in verifica.");
        return copy(additionQuoteIn(state, order, lines).result);
      }, { kind: "order", operation: "addition-quote", orderId, actorId: actor?.id, actorEmail: actor?.email });
    },
    async additions(actor, orderId, input, expected) {
      const user = authenticated(actor);
      if (!record(input)) fail("invalid_input", "Aggiunta non valida.");
      text(input.fingerprint, 200); text(input.idempotencyKey, 200);
      if (Object.keys(input).some(key => !["lines", "fingerprint", "idempotencyKey"].includes(key))) fail("invalid_input", "L'aggiunta ammette solo nuove righe e conferma del riepilogo.");
      const linesCart: IndividualCart = { storeId: "validation", mode: "pickup", slotId: null, notes: "", lines: input.lines };
      validCart(linesCart);
      const lines = cleanCart(linesCart).lines;
      const requestHash = hash({ lines, fingerprint: input.fingerprint }); const key = JSON.stringify([user.id, orderId, input.idempotencyKey]);
      const plannedAdditionId = id();
      const additionPlan = await read(state => {
        const order = getOrder(state, orderId);
        if (order.customerId !== user.id) fail("forbidden", "Solo il cliente può aggiungere prodotti al proprio ordine.");
        const previous = state.additionIdempotency?.[key];
        if (previous) {
          if (previous.hash !== requestHash) fail("idempotency_conflict", "Questa chiave è già stata usata per un'aggiunta diversa.");
          return undefined;
        }
        customerBeforePreparation(user, order);
        if (deadlineExpired(order)) return undefined;
        if (order.additions?.some(unresolvedAddition)) fail("payment_unresolved", "Un'aggiunta è ancora in verifica. Recupera il tentativo esistente.");
        const priced = additionQuoteIn(state, order, lines);
        return { configurationRevision: orderingCommercialRevision(getStore(state, order.storeId)), ingredientIds: Object.keys(priced.recipe), slotIds: [] };
      }, { kind: "order", operation: "addition-quote", orderId, actorId: user.id, actorEmail: user.email, requests: [{ collection: "additionIdempotency", key }] });
      const additionSelection: OrderingSelection = { kind: "order", operation: "addition", orderId, actorId: user.id, actorEmail: user.email,
        requests: [{ collection: "additionIdempotency", key }], creates: [{ collection: "additions", id: plannedAdditionId, ownerId: orderId }], plan: additionPlan };
      const additionId = await transact(state => {
        const order = getOrder(state, orderId);
        if (order.customerId !== user.id) fail("forbidden", "Solo il cliente può aggiungere prodotti al proprio ordine.");
        const previous = (state.additionIdempotency ??= {})[key];
        if (previous) {
          if (previous.hash !== requestHash) fail("idempotency_conflict", "Questa chiave è già stata usata per un'aggiunta diversa.");
          return previous.additionId;
        }
        customerBeforePreparation(user, order);
        if (deadlineExpired(order)) return null;
        if (expected && (now().getTime() >= expected.expiresAt || getStore(state, order.storeId).name !== expected.seller)) {
          fail("price_changed", "Preventivo scaduto o modificato.");
        }
        if (order.additions?.some(unresolvedAddition)) fail("payment_unresolved", "Un'aggiunta è ancora in verifica. Recupera il tentativo esistente.");
        const { result, recipe } = additionQuoteIn(state, order, lines);
        if (order.simulatedCard || order.method === "external") fail("invalid_transition", "Ordine non modificabile.");
        const stripeAccount = requireRestaurantOrderAccess(state, order.storeId, order.method);
        verifyReservationPlan(state, recipe);
        if (input.fingerprint !== result.fingerprint) fail("price_changed", "Il prezzo dell'aggiunta è cambiato: riconferma il riepilogo.");
        if (order.method === "card" && result.deltaCents > 0 && order.providerIntentId && order.stripeAccount !== stripeAccount) {
          fail("invalid_transition", "Il conto Stripe di questo ordine è cambiato. Contatta la sede per l’aggiunta.");
        }
        const addition: IndividualAddition = {
          id: plannedAdditionId, lines, quote: result.quote, deltaCents: result.deltaCents, method: order.method,
          payment: order.method === "cash" ? "cash_due" : "processing", applied: false,
          providerIntentId: null, refundId: null, refundAttempt: 0,
          reservationExpiresAt: new Date(now().getTime() + reservationMs).toISOString(), reservationReleased: false, createdAt: now().toISOString(),
          ...(stripeAccount ? { stripeAccount } : {})
        };
        identifier(addition.id);
        if (Object.hasOwn(reservations(state), addition.id)) fail("service_unavailable", "Identificatore aggiunta già esistente.");
        (order.additions ??= []).push(addition);
        reservations(state)[addition.id] = { ingredients: recipe, slotId: fulfillmentWindow(order).slotId };
        state.additionIdempotency[key] = { hash: requestHash, orderId: order.id, additionId: addition.id };
        if (order.method === "cash") mergeAddition(state, order, addition);
        changed(order); return addition.id;
      }, additionSelection);
      if (additionId === null) { await expireOrder(orderId); fail("invalid_transition", "L'ordine è scaduto ed è stato annullato."); }
      const result = await additionPayment(orderId, additionId);
      return { ...result, order: operationalOrderView(result.order) };
    },
    async searchStoreAddresses(actor, storeId, query) {
      const user = authenticated(actor);
      identifier(storeId);
      text(query, storeAddressLimit);
      const normalized = query.trim();
      if (normalized.length < 5) fail("invalid_input", "Inserisci via, civico e città.");
      const previous = await transact(state => {
        const existing = Object.hasOwn(state.stores, storeId) ? state.stores[storeId] : undefined;
        if (!isSuper(user) && (!existing || !member(state, user, storeId))) {
          fail("forbidden", "Non hai accesso a questa sede.");
        }
        return storeLocationKey(existing);
      }, { kind: "store", operation: "access", storeId, actorId: user.id, actorEmail: user.email });
      const geocoding = options.storeGeocoding;
      if (!geocoding) fail("service_unavailable", "Ricerca indirizzi non configurata.");
      try {
        const matches = await geocoding.search(normalized);
        const searchedAt = now().getTime();
        return matches.slice(0, 5).map(location => ({
          address: location.address,
          confirmation: addressConfirmation(location, user.id, storeId, previous, searchedAt, geocoding.signingSecret)
        }));
      } catch (error) {
        throw new OrderingError("service_unavailable", "Ricerca indirizzi non disponibile.", { cause: error });
      }
    },
    async duplicateStore(actor, storeId, input) {
      const user = authenticated(actor);
      if (!isSuper(user)) fail("forbidden", "Solo il SuperAdmin può duplicare una sede.");
      return duplicateStore(options.repository, user.id, storeId, input, now());
    },
    saveStore: saveStoreConfiguration,
    async invite(actor, storeId, invitedEmail) {
      const user = authenticated(actor); const normalized = email(invitedEmail);
      if (!isSuper(user)) fail("forbidden", "Solo il superadmin può invitare operatori.");
      await transact(state => {
        mcpStoreWrite(getStore(state, storeId), storeId, user.id);
        if (!state.memberships.some(item => item.storeId === storeId && item.email === normalized)) state.memberships.push({ storeId, email: normalized });
      }, { kind: "store", operation: "invite", storeId, actorId: user.id, actorEmail: user.email });
    },
    async reconcileJob(orderId, attempt = 0): Promise<JobOutcome> {
      const target = await read(state => {
        if (!Object.hasOwn(state.orders, orderId)) return null;
        const order = state.orders[orderId];
        return { storeId: order.storeId, ready: order.status === "ready" && order.cart.mode === "delivery" };
      }, { kind: "order", operation: "reconcile", orderId });
      if (!target) return { status: "done" };
      if (target.ready) return transact(state => {
        const order = state.orders[orderId];
        const store = state.stores[target.storeId];
        if (order?.status !== "ready" || !store?.operationalSettings?.planning?.enabled) return { status: "done" };
        const instant = now();
        rebalanceReady(state, target.storeId, instant);
        return { status: "wait", nextAttemptAt: nextShiftCheck(store.operationalSettings, store.timeZone, instant) };
      }, { kind: "operational-board", operation: "depart", storeId: target.storeId });
      await paymentOrder(orderId);
      await expireOrder(orderId);
      await settleAdditions(orderId);
      return transact(state => {
        const order = getOrder(state, orderId);
        const uncertain = order.status === "pending_payment" || order.payment === "refund_pending"
          || (order.status === "cancelled" && failedPaymentNeedsReconciliation(state, order))
          || order.additions?.some(addition => unresolvedAddition(addition) || addition.payment === "refund_pending"
            || (order.status === "cancelled" && failedPaymentNeedsReconciliation(state, addition)));
        if (uncertain) {
          const deadlines = [order.reservationExpiresAt, ...order.additions?.map(addition => addition.reservationExpiresAt) ?? []]
            .filter((value): value is string => value !== null && value !== undefined && Date.parse(value) > now().getTime());
          return { status: "wait", nextAttemptAt: new Date(Math.min(now().getTime() + paymentRetryDelay(attempt), ...deadlines.map(Date.parse))).toISOString() };
        }
        if (order.status === "awaiting_acceptance" && order.acceptanceDeadline) return { status: "wait", nextAttemptAt: order.acceptanceDeadline };
        return { status: "done" };
      }, { kind: "order", operation: "reconcile", orderId });
    },
    async tick() {
      const ids = await transact(state => Object.values(state.orders)
        .filter(order => !options.operationalSandbox || order.method === "card" && (
          !!order.stripeAccount || order.additions?.some(addition => addition.method === "card" && !!addition.stripeAccount)))
        .filter(order => order.status === "pending_payment" || deadlineExpired(order) || order.payment === "refund_pending"
        || (order.status === "cancelled" && order.method === "card" && failedPaymentNeedsReconciliation(state, order))
        || order.additions?.some(addition => unresolvedAddition(addition) || addition.payment === "refund_pending" || (order.status === "cancelled" && failedPaymentNeedsReconciliation(state, addition)))).map(order => order.id), { kind: "maintenance", operation: "order-targets" });
      for (const orderId of ids) {
        try { await paymentOrder(orderId); await expireOrder(orderId); await settleAdditions(orderId); }
        catch (error) { options.diagnostics?.report(error, { operation: "order_tick", orderId }); }
      }
    }
  };
  return service;
}
