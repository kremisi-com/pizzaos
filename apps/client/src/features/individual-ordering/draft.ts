import { currentDeliveryCoordinates } from "@pizzaos/domain";
import type { IndividualCart, IndividualDraft, MealSelection, MenuSelection, PromotionSelection } from "@pizzaos/domain";

export function orderStorageKey(key: string): string {
  if (process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1") return "production." + key;
  if (typeof document === "undefined" || document.body.dataset.sandboxOperational !== "1") return key;
  const scope = document.body.dataset.sandboxCart;
  if (!scope || !/^[a-f0-9]{64}$/.test(scope)) throw new CartContextChangedError();
  return "sandbox." + scope + "." + key;
}

function draftKey(): string | null {
  try { return orderStorageKey("pizzaos.individual-cart.v1"); } catch { return null; }
}
export class CartContextChangedError extends Error {
  constructor(message = "Il carrello è condiviso o ha un trasferimento in corso. Riapri il carrello prima di continuare.") { super(message); }
}

const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function isSelection(value: unknown): value is PromotionSelection {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const selection = value as Record<string, unknown>;
  return Object.keys(selection).every(key => key === "couponCodes" || key === "redeemReward")
    && typeof selection.redeemReward === "boolean" && Array.isArray(selection.couponCodes)
    && selection.couponCodes.length <= 10
    && selection.couponCodes.every(code => typeof code === "string" && code.trim().length > 0 && code.length <= 50)
    && new Set(selection.couponCodes.map(code => String(code).trim().toUpperCase())).size === selection.couponCodes.length;
}

function isMenuSelection(value: unknown): value is MenuSelection {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const selection = value as Partial<MenuSelection>;
  return typeof selection.optionId === "string" && selection.optionId.length > 0
    && Number.isInteger(selection.quantity) && (selection.quantity ?? 0) > 0;
}

function isMealSelection(value: unknown): value is MealSelection {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const selection = value as Partial<MealSelection>;
  return typeof selection.stepId === "string" && selection.stepId.length > 0
    && typeof selection.productId === "string" && selection.productId.length > 0
    && typeof selection.notes === "string" && selection.notes.length <= 1000
    && (selection.doughOptionId === undefined || typeof selection.doughOptionId === "string" && selection.doughOptionId.trim().length > 0 && selection.doughOptionId.length <= 200)
    && (selection.quantity === undefined || Number.isSafeInteger(selection.quantity) && selection.quantity >= 1 && selection.quantity <= 100)
    && Array.isArray(selection.removedIngredientIds) && selection.removedIngredientIds.every(id => typeof id === "string")
    && new Set(selection.removedIngredientIds).size === selection.removedIngredientIds.length;
}

export function isIndividualCart(value: unknown): value is IndividualCart {
  if (!value || typeof value !== "object") return false;
  const cart = value as Partial<IndividualCart>;
  return typeof cart.storeId === "string" && typeof cart.notes === "string"
    && (cart.deliveryInstructions === undefined || (cart.mode === "delivery" && typeof cart.deliveryInstructions === "string" && cart.deliveryInstructions.length <= 500))
    && (cart.priceToken === undefined || typeof cart.priceToken === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(cart.priceToken))
    && (cart.mode === "pickup" || cart.mode === "delivery")
    && (cart.slotId === null || typeof cart.slotId === "string")
    && (cart.flexibleSlotId === undefined || typeof cart.flexibleSlotId === "string" && typeof cart.slotId === "string")
    && (cart.benefits === undefined || isSelection(cart.benefits))
    && Array.isArray(cart.lines) && cart.lines.every(line => line && typeof line.productId === "string"
      && (line.promotionActivationId === undefined || typeof line.promotionActivationId === "string" && line.promotionActivationId.length > 0 && line.promotionActivationId.length <= 200 && line.quantity === 1)
      && (line.kind === undefined || ["product", "pizza_taste", "pizza_formula"].includes(line.kind))
      && Number.isInteger(line.quantity) && line.quantity > 0 && typeof line.notes === "string"
      && Array.isArray(line.optionIds) && line.optionIds.every((id: unknown) => typeof id === "string")
      && (line.selections === undefined || (Array.isArray(line.selections) && line.selections.every(isMenuSelection)
        && new Set(line.selections.map(selection => selection.optionId)).size === line.selections.length))
      && (line.mealSelections === undefined || (Array.isArray(line.mealSelections) && line.mealSelections.length <= 100 && line.mealSelections.every(isMealSelection)
        && new Set(line.mealSelections.map(selection => JSON.stringify([selection.stepId, selection.productId]))).size === line.mealSelections.length)))
    && (cart.address === undefined || (typeof cart.address.text === "string"
      && Number.isFinite(cart.address.latitude) && Number.isFinite(cart.address.longitude)));
}

/** Reading never renews the seven-day lifetime. Malformed and expired drafts are discarded. */
export function readIndividualDraft(storage: Pick<Storage, "getItem" | "removeItem"> & Partial<Pick<Storage, "setItem">>, now = new Date()): IndividualCart | null {
  const key = draftKey();
  if (!key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<IndividualDraft>;
    const updatedAt = typeof draft.updatedAt === "string" ? Date.parse(draft.updatedAt) : NaN;
    if (draft.version !== 1 || !Number.isFinite(updatedAt) || updatedAt > now.getTime()
      || now.getTime() - updatedAt >= MAX_AGE || !isIndividualCart(draft.cart)) {
      storage.removeItem(key);
      return null;
    }
    if (draft.cart.address && !currentDeliveryCoordinates(draft.cart.address.coordinatesAt, now.getTime())) {
      delete draft.cart.address;
      storage.removeItem(key);
      // Persist only the sanitized draft, without restarting its seven-day clock.
      try { storage.setItem?.(key, JSON.stringify(draft)); } catch { /* Keep the cart in memory. */ }
    }
    return normalizeImportedCartReferences(draft.cart);
  } catch {
    try { storage.removeItem(key); } catch { /* Storage may be unavailable in private browsing. */ }
    return null;
  }
}

/** Normalize the imported catalog's renamed namespace without changing customer text or retry payloads. */
function normalizeImportedCartReferences(cart: IndividualCart): IndividualCart {
  const reference = (id: string) => id.replace(/(^|:)[a-z]+-20261202-/g, "$1pizzaos-20261202-");
  return { ...cart, lines: cart.lines.map(line => ({ ...line,
    productId: reference(line.productId), optionIds: line.optionIds.map(reference),
    ...(line.selections ? { selections: line.selections.map(choice => ({ ...choice, optionId: reference(choice.optionId) })) } : {}),
    ...(line.mealSelections ? { mealSelections: line.mealSelections.map(choice => ({ ...choice,
      productId: reference(choice.productId), removedIngredientIds: choice.removedIngredientIds.map(reference),
      ...(choice.doughOptionId !== undefined ? { doughOptionId: reference(choice.doughOptionId) } : {})
    })) } : {})
  })) };
}

/** The current checkout can use an address that is not eligible for draft storage. */
export function copyIndividualDraftCart(cart: IndividualCart, now = new Date()): IndividualCart {
  const copy = copyIndividualCart(cart);
  if (copy.address && !currentDeliveryCoordinates(copy.address.coordinatesAt, now.getTime())) delete copy.address;
  return copy;
}

/** Persist browser-owned composition and the anonymous price capability. */
export function writeIndividualDraft(storage: Pick<Storage, "setItem"> & Partial<Pick<Storage, "getItem">>, cart: IndividualCart, now = new Date()): void {
  if (storage.getItem?.(orderStorageKey("pizzaos.order-modification.v1"))) throw new CartContextChangedError("È in corso una modifica ordine. Riapri il carrello prima di continuare.");
  if (storage.getItem?.(orderStorageKey(`pizzaos.group-active.${cart.storeId}`)) || storage.getItem?.(orderStorageKey(`pizzaos.cart-transition.${cart.storeId}`))) throw new CartContextChangedError();
  const draft: IndividualDraft = { version: 1, updatedAt: now.toISOString(), cart: copyIndividualDraftCart(cart, now) };
  const key = draftKey();
  if (!key) throw new CartContextChangedError();
  storage.setItem(key, JSON.stringify(draft));
}

/** Clear only the composition acknowledged by a server transfer; keep concurrent edits. */
export function acknowledgeIndividualDraft(storage: Pick<Storage, "getItem" | "removeItem">, transferred: IndividualCart): void {
  const key = draftKey();
  if (!key) return;
  const current = readIndividualDraft(storage);
  if (current && JSON.stringify(copyIndividualCart(current)) === JSON.stringify(copyIndividualCart(transferred))) storage.removeItem(key);
}

export function copyIndividualCart(cart: IndividualCart): IndividualCart {
  if (cart.benefits !== undefined && !isSelection(cart.benefits)) throw new Error("Selezione promozioni non valida.");
  return {
    storeId: cart.storeId,
    lines: cart.lines.map(line => ({
      ...(line.promotionActivationId ? { promotionActivationId: line.promotionActivationId } : {}),
      ...(line.kind ? { kind: line.kind } : {}),
      productId: line.productId, quantity: line.quantity, optionIds: [...line.optionIds], notes: line.notes,
      ...(line.selections ? { selections: line.selections.map(({ optionId, quantity }) => ({ optionId, quantity })) } : {}),
      ...(line.mealSelections ? { mealSelections: line.mealSelections.map(({ stepId, productId, removedIngredientIds, notes, quantity, doughOptionId }) => ({ stepId, productId, removedIngredientIds: [...removedIngredientIds], notes,
        ...(doughOptionId !== undefined ? { doughOptionId } : {}),
        ...(quantity !== undefined ? { quantity } : {}) })) } : {})
    })),
    mode: cart.mode, slotId: cart.slotId, notes: cart.notes,
    ...(cart.mode === "delivery" && cart.deliveryInstructions ? { deliveryInstructions: cart.deliveryInstructions } : {}),
    ...(cart.priceToken !== undefined ? { priceToken: cart.priceToken } : {}),
    ...(cart.flexibleSlotId !== undefined ? { flexibleSlotId: cart.flexibleSlotId } : {}),
    ...(cart.benefits ? { benefits: { couponCodes: [...cart.benefits.couponCodes], redeemReward: cart.benefits.redeemReward } } : {}),
    ...(cart.mode === "delivery" && cart.address ? { address: { text: cart.address.text, latitude: cart.address.latitude, longitude: cart.address.longitude, ...(cart.address.coordinatesAt === undefined ? {} : { coordinatesAt: cart.address.coordinatesAt }) } } : {})
  };
}
