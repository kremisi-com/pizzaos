import { priceTokenValid } from "../cart-prices";
import type { GroupOrderingApi } from "@pizzaos/domain";
import { normalizePromotionSelection } from "../promotions/selection";
import type { GroupFulfillment, IndividualLine } from "@pizzaos/domain";
import { validateMenuSelections } from "../menu-catalog";
import { validateMealSelections } from "../product-types";
export class GroupOrderingError extends Error { constructor(public code: string, public statusCode: number, message: string) { super(message); } }
export function fail(code: string, statusCode: number, message: string): never { throw new GroupOrderingError(code, statusCode, message); }
export function invalid(): never { return fail("invalid_input", 400, "Controlla i dati inseriti."); }
export function shape(value: unknown, required: string[], optional: string[] = []): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => ![...required, ...optional].includes(key)) || required.some(key => !Object.hasOwn(value, key))) invalid();
}
export function text(value: unknown, max = 200, empty = false, multiline = false): asserts value is string {
  if (typeof value !== "string" || value.length > max || (!empty && !value.trim())) invalid();
  if (Array.from(value).some(char => { const point = char.charCodeAt(0); return point === 127 || (point < 32 && !(multiline && [9, 10, 13].includes(point))); })) invalid();
}
export function identifier(value: unknown): asserts value is string {
  text(value); if (["__proto__", "constructor", "prototype"].includes(value)) invalid();
}
export function revision(value: unknown): asserts value is number { if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) invalid(); }
export function lines(value: unknown): asserts value is IndividualLine[] {
  if (!Array.isArray(value) || value.length > 100) invalid();
  for (const line of value) {
    shape(line, ["productId", "quantity", "optionIds", "notes"], ["promotionActivationId", "selections", "kind", "mealSelections"]);
    if (line.promotionActivationId !== undefined) { identifier(line.promotionActivationId); if (line.quantity !== 1) invalid(); }
    if (line.kind !== undefined && (typeof line.kind !== "string" || !["product", "pizza_taste", "pizza_formula"].includes(line.kind))) invalid();
    identifier(line.productId); text(line.notes, 800, true, true);
    if (typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 100 || !Array.isArray(line.optionIds) || line.optionIds.length > 50 || new Set(line.optionIds).size !== line.optionIds.length) invalid();
    for (const option of line.optionIds) identifier(option);
    if (line.selections !== undefined) {
      if (line.optionIds.length) invalid();
      validateMenuSelections(line.selections, invalid);
    }
    if (line.mealSelections !== undefined) {
      if (line.optionIds.length || Array.isArray(line.selections) && line.selections.length) invalid();
      validateMealSelections(line.mealSelections, invalid);
    }
  }
}
export function fulfillment(value: unknown): asserts value is GroupFulfillment {
  shape(value, ["mode", "slotId", "notes"], ["address", "benefits", "flexibleSlotId", "deliveryInstructions"]);
  if (value.deliveryInstructions !== undefined) {
    if (value.mode !== "delivery") invalid();
    text(value.deliveryInstructions, 500, true, true);
  }
  if (value.benefits !== undefined) { try { normalizePromotionSelection(value.benefits); } catch { invalid(); } } text(value.notes, 2000, true, true);
  if (value.mode !== "pickup" && value.mode !== "delivery") invalid();
  if (value.slotId !== null) identifier(value.slotId);
  if (value.flexibleSlotId !== undefined) { identifier(value.flexibleSlotId); if (value.slotId === null) invalid(); }
  if (value.address !== undefined) {
    shape(value.address, ["text", "latitude", "longitude"], ["coordinatesAt"]);
    if (value.address.coordinatesAt !== undefined && !Number.isSafeInteger(value.address.coordinatesAt)) invalid();
    text(value.address.text, 500);
    if (typeof value.address.latitude !== "number" || !Number.isFinite(value.address.latitude) || Math.abs(value.address.latitude) > 90 || typeof value.address.longitude !== "number" || !Number.isFinite(value.address.longitude) || Math.abs(value.address.longitude) > 180) invalid();
  } else if (value.mode === "delivery") invalid();
}

function validateExpectedPrices(items: unknown, prices: unknown) {
  if (prices === undefined) return;
  if (!Array.isArray(items) || !Array.isArray(prices) || items.length !== prices.length ||
      prices.some(price => price !== null && (!Number.isSafeInteger(price) || price < 0))) invalid();
}

export function validateGroupInput(operation: keyof GroupOrderingApi | "refund", value: unknown): void {
  if (operation === "create") { shape(value, ["storeId", "lines", "idempotencyKey"], ["fulfillment", "priceToken"]); identifier(value.storeId); lines(value.lines); text(value.idempotencyKey); if (value.fulfillment !== undefined) fulfillment(value.fulfillment); if (value.priceToken !== undefined && !priceTokenValid(value.priceToken)) invalid(); }
  else if (operation === "join" || operation === "transfer") {
    const priceFields = ["priceRevision", "expectedPrices"];
    if (operation === "join") { shape(value, ["inviteToken"], ["lines", "idempotencyKey", ...priceFields]); text(value.inviteToken, 500); }
    else { shape(value, ["revision", "lines", "idempotencyKey"], priceFields); revision(value.revision); }
    if (value.lines !== undefined) lines(value.lines);
    if (value.idempotencyKey !== undefined) text(value.idempotencyKey);
    if (value.priceRevision !== undefined) text(value.priceRevision);
    validateExpectedPrices(value.lines, value.expectedPrices);
  }
  else if (operation === "prices") {
    shape(value, ["action", "revision"], ["participantId", "lineIndex"]);
    if (value.action !== "extend" && value.action !== "renew" && value.action !== "review") invalid();
    text(value.revision);
    if (value.participantId !== undefined) identifier(value.participantId);
    if (value.lineIndex !== undefined && (!Number.isSafeInteger(value.lineIndex) || Number(value.lineIndex) < 0)) invalid();
  }
  else if (operation === "rename") { shape(value, ["name", "revision"]); text(value.name, 120); revision(value.revision); }
  else if (operation === "replaceLines") {
    shape(value, ["participantId", "revision", "lines"], ["expectedPrices"]); identifier(value.participantId); revision(value.revision); lines(value.lines);
    validateExpectedPrices(value.lines, value.expectedPrices);
  }
  else if (operation === "removeParticipant") { shape(value, ["participantId", "revision"]); identifier(value.participantId); revision(value.revision); }
  else if (operation === "close") { shape(value, ["revision"]); revision(value.revision); }
  else if (operation === "quote") { shape(value, ["revision", "fulfillment"]); revision(value.revision); fulfillment(value.fulfillment); }
  else if (operation === "checkout") { shape(value, ["revision", "fingerprint", "fulfillment", "phone", "method", "idempotencyKey"], ["simulation"]); if (value.simulation !== undefined && (value.method !== "card" || (value.simulation !== "paid" && value.simulation !== "declined"))) invalid(); revision(value.revision); text(value.fingerprint); text(value.phone, 100); text(value.idempotencyKey); fulfillment(value.fulfillment); if (value.method !== "cash" && value.method !== "card") invalid(); }
  else if (operation === "payShare") {
    shape(value, ["revision", "idempotencyKey"], ["wallet", "simulation", "expectedCents"]); revision(value.revision); text(value.idempotencyKey);
    if (value.wallet !== undefined && value.wallet !== "satispay") invalid();
    if (value.simulation !== undefined ? (value.wallet !== undefined || !Number.isSafeInteger(value.expectedCents)
      || value.simulation !== "paid" && value.simulation !== "declined") : value.expectedCents !== undefined) invalid();
  }
  else if (operation === "leave" || operation === "cancel") { shape(value, ["revision", "idempotencyKey"]); revision(value.revision); text(value.idempotencyKey); }
  else if (operation === "refundShare" || operation === "refund") { shape(value, operation === "refundShare" ? ["paymentId", "idempotencyKey"] : ["idempotencyKey"], operation === "refund" ? ["paymentId", "cashReturned"] : []); if (value.paymentId !== undefined) identifier(value.paymentId); text(value.idempotencyKey); if (value.cashReturned !== undefined && typeof value.cashReturned !== "boolean") invalid(); }
  else if (operation === "recover" || operation === "reconcileShare") shape(value, []);
}
