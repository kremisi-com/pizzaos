import { STORE_LOGO_MAX_ZOOM, STORE_LOGO_MIN_ZOOM, isIngredientPreparation, isStoreLogoCrop } from "@pizzaos/domain";
import type { FastifyRequest } from "fastify";
import { validateMenuSelections } from "./menu-catalog";
import { OrderingError } from "./ordering-error";
import { validateMealSelections } from "./product-types";
import { normalizePromotionSelection } from "./promotions/selection";
import { storeAddressLimit } from "./store-address";
import { isStoreClientPalette } from "./store-client-palette";

export const text = { type: "string", minLength: 1, maxLength: 500 };
export const notes = { type: "string", maxLength: 2000 };
const cents = { type: "integer", minimum: 0, maximum: 100000000 };
const recipe = { type: "object", additionalProperties: { type: ["number", "null"], minimum: 0.001, maximum: 100000000 } };
export const line = { type: "object", additionalProperties: false, required: ["productId", "quantity", "optionIds", "notes"], properties: {
  promotionActivationId: text,
  kind: { enum: ["product", "pizza_taste", "pizza_formula"] }, productId: text, quantity: { type: "integer", minimum: 1, maximum: 100 },
  optionIds: { type: "array", maxItems: 50, uniqueItems: true, items: text }, notes,
  selections: { type: "array", maxItems: 50, items: { type: "object", additionalProperties: false,
    required: ["optionId", "quantity"], properties: { optionId: text, quantity: { type: "integer", minimum: 1, maximum: 100 } } } },
  mealSelections: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false,
    required: ["stepId", "productId", "removedIngredientIds", "notes"], properties: { stepId: text, productId: text,
      quantity: { type: "integer", minimum: 1, maximum: 100 }, doughOptionId: text,
      removedIngredientIds: { type: "array", maxItems: 100, uniqueItems: true, items: text }, notes: { type: "string", maxLength: 1000 } } } }
} };
export const cart = { type: "object", additionalProperties: false, required: ["storeId", "lines", "mode", "slotId", "notes"], properties: {
  storeId: text, priceToken: { type: "string", minLength: 36, maxLength: 36 }, lines: { type: "array", minItems: 1, maxItems: 100, items: line },
  mode: { enum: ["pickup", "delivery"] }, slotId: { anyOf: [text, { type: "null" }] }, flexibleSlotId: text, notes, deliveryInstructions: { type: "string", maxLength: 500 },
  benefits: { type: "object", additionalProperties: false, required: ["couponCodes", "redeemReward"], properties: { couponCodes: { type: "array", maxItems: 10, items: { type: "string" } }, redeemReward: { type: "boolean" } } },
  address: { type: "object", additionalProperties: false, required: ["text", "latitude", "longitude"], properties: {
    text, coordinatesAt: { type: "integer", minimum: 1 }, latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 }
  } }
} };
const foodLabels = { type: "array", maxItems: 32, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 100 } };
const food = { type: "object", additionalProperties: false, required: ["contains", "mayContain"], properties: { contains: foodLabels, mayContain: foodLabels } };
export const store = { type: "object", additionalProperties: false, required: ["id", "name", "latitude", "longitude", "acceptingOrders", "deliveryBands", "ingredients", "products", "slots"], properties: {
  reservedIngredients: { type: "object", additionalProperties: { type: "number", minimum: 0 } },
  configurationRevision: { type: "string", pattern: "^[a-f0-9]{64}$" },
  logoImageId: { anyOf: [text, { type: "null" }] },
  headerImageId: { anyOf: [text, { type: "null" }] },
  clientPalette: { anyOf: [{ type: "object", additionalProperties: false, required: ["primary", "secondary"], properties: { primary: { type: "string", pattern: "^#[a-fA-F0-9]{6}$" }, secondary: { type: "string", pattern: "^#[a-fA-F0-9]{6}$" } } }, { type: "null" }] },
  logoBackgroundColor: { anyOf: [{ type: "string", pattern: "^#[a-fA-F0-9]{6}$" }, { type: "null" }] },
  logoCrop: { anyOf: [{ type: "object", additionalProperties: false, required: ["x", "y", "zoom"], properties: {
    x: { type: "number", minimum: 0, maximum: 1 }, y: { type: "number", minimum: 0, maximum: 1 },
    zoom: { type: "number", minimum: STORE_LOGO_MIN_ZOOM, maximum: STORE_LOGO_MAX_ZOOM }
  } }, { type: "null" }] },
  outOfStockBehavior: { enum: ["allow", "disable", "hide"] },
  orderingSubdomain: { type: "string", minLength: 1, maxLength: 63 },
  address: { type: "string", minLength: 1, maxLength: storeAddressLimit },
  addressConfirmation: { type: "string", minLength: 1, maxLength: 4044 },
  orderSchedule: { type: "object", additionalProperties: false, required: ["revision", "days"], properties: {
    services: { type: "object" },
    revision: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    days: { type: "array", minItems: 7, maxItems: 7, items: { type: "object", additionalProperties: false, required: ["weekday", "windows"], properties: {
      weekday: { type: "integer", minimum: 1, maximum: 7 },
      windows: { type: "array", maxItems: 1440, items: { type: "object", additionalProperties: false, required: ["startMinute", "endMinute", "capacity"], properties: {
        startMinute: { type: "integer", minimum: 0, maximum: 1439 }, endMinute: { type: "integer", minimum: 1, maximum: 1440 },
        capacity: { type: "integer", minimum: 0, maximum: 10000 }
      } } }
    } } }
  } },
  // Service validation rejects unknown keys and unsafe URLs without AJV stripping or coercion.
  publicInformation: {},
  timeZone: { type: "string", minLength: 1, maxLength: 100 },
  id: text, name: text, contactEmail: { anyOf: [{ type: "string", format: "email", maxLength: 254 }, { const: "" }] }, contactPhone: { type: "string", maxLength: 100 }, latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 }, acceptingOrders: { type: "boolean" },
  deliveryBands: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["upToKm", "feeCents", "minimumCents"], properties: { upToKm: { type: "number", minimum: 0, maximum: 1000 }, feeCents: cents, minimumCents: cents } } },
  ingredients: { type: "array", maxItems: 1000, items: { type: "object", additionalProperties: false, required: ["id", "name", "stock"], properties: { id: text, name: text, unit: { enum: ["kg", "g", "L", "ml", "pz"] }, productDose: { type: ["number", "null"], minimum: 0.001, maximum: 100000000 }, stock: { type: ["number", "null"], minimum: 0, maximum: 100000000 }, food, preparation: {},
    extra: { type: "object", additionalProperties: false, required: ["enabled", "priceCents", "dose"], properties: {
      enabled: { type: "boolean" }, priceCents: { type: ["integer", "null"], minimum: 0, maximum: 100000000 },
      dose: { type: ["number", "null"], minimum: 0.001, maximum: 100000000 },
      order: { type: "integer", minimum: 0, maximum: 100000000 }
    } }
  } } },
  products: { type: "array", maxItems: 1000, items: { type: "object", additionalProperties: false, required: ["id", "name", "description", "priceCents", "available", "allergens", "ingredients", "options"], properties: {
    id: text, name: text, description: notes, priceCents: cents, available: { type: "boolean" }, ingredients: recipe, ingredientPreparation: {},
    productType: { enum: ["pizza", "sandwich", "product", "box", "meal"] }, meal: { type: "object" },
    allergens: { type: "array", maxItems: 50, items: text },
    options: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["id", "name", "priceCents", "ingredients"], properties: { id: text, name: text, priceCents: cents, ingredients: recipe } } }
  } } },
  slots: { type: "array", maxItems: 2000, items: { type: "object", additionalProperties: false, required: ["id", "startsAt", "capacity"], properties: { id: text, startsAt: { type: "string", format: "date-time" }, capacity: { type: "integer", minimum: 0, maximum: 10000 } } } }
} };

export async function rawEconomicInput(request: FastifyRequest) {
  const body: unknown = request.body;
  const invalid = () => { throw new OrderingError("invalid_input", "Controlla i dati inseriti."); };
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
  const input = body as Record<string, unknown>;
  const staff = request.routeOptions.url?.startsWith("/v1/pilot/operator/");
  const allowed = staff ? request.routeOptions.url?.endsWith("/quote") ? ["cart", "surface", "edit"]
    : ["cart", "surface", "edit", "confirmWork", "settledDifferenceCents", "channel", "name", "phone", "collectedExternally", "confirmOverride", "fingerprint", "idempotencyKey"]
    : request.routeOptions.url === "/v1/pilot/quote" ? ["cart"] : ["cart", "fingerprint", "phone", "method", "wallet", "simulation", "idempotencyKey"];
  if (Object.keys(input).some(key => !allowed.includes(key))) return invalid();
  const rawCart = input.cart;
  if (!rawCart || typeof rawCart !== "object" || Array.isArray(rawCart)) return invalid();
  const cartInput = rawCart as Record<string, unknown>;
  if (Object.keys(cartInput).some(key => !["storeId", "lines", "mode", "slotId", "flexibleSlotId", "notes", "deliveryInstructions", "address", "benefits", "priceToken"].includes(key))) return invalid();
  if (cartInput.priceToken !== undefined && typeof cartInput.priceToken !== "string") return invalid();
  if (cartInput.deliveryInstructions !== undefined && typeof cartInput.deliveryInstructions !== "string" || typeof cartInput.storeId !== "string" || typeof cartInput.notes !== "string" || typeof cartInput.mode !== "string" || (cartInput.slotId !== null && typeof cartInput.slotId !== "string")) return invalid();
  if (cartInput.flexibleSlotId !== undefined && (typeof cartInput.flexibleSlotId !== "string" || !cartInput.flexibleSlotId.trim() || cartInput.slotId === null)) return invalid();
  if (staff && ((input.confirmWork !== undefined && typeof input.confirmWork !== "boolean") ||
      (input.settledDifferenceCents !== undefined && !Number.isSafeInteger(input.settledDifferenceCents)) ||
      (input.confirmOverride !== undefined && typeof input.confirmOverride !== "boolean") ||
      (input.collectedExternally !== undefined && typeof input.collectedExternally !== "boolean") ||
      ["name", "phone", "fingerprint", "idempotencyKey"].some(key => input[key] !== undefined && typeof input[key] !== "string"))) return invalid();
  if (!staff && allowed.length > 1 && ["fingerprint", "phone", "method", "idempotencyKey"].some(key => typeof input[key] !== "string")) return invalid();
  if (cartInput.benefits !== undefined) { try { normalizePromotionSelection(cartInput.benefits); } catch { return invalid(); } }
  if (Array.isArray(cartInput.lines)) for (const entry of cartInput.lines) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return invalid();
    const row = entry as Record<string, unknown>;
    if (Object.keys(row).some(key => !["promotionActivationId", "kind", "productId", "quantity", "optionIds", "notes", "selections", "mealSelections"].includes(key)) || row.promotionActivationId !== undefined && typeof row.promotionActivationId !== "string" || typeof row.quantity !== "number" || typeof row.productId !== "string" || typeof row.notes !== "string" || !Array.isArray(row.optionIds) || row.optionIds.some(value => typeof value !== "string")) return invalid();
    if (row.selections !== undefined) validateMenuSelections(row.selections, message => { throw new OrderingError("invalid_input", message); });
    if (row.mealSelections !== undefined) validateMealSelections(row.mealSelections, message => { throw new OrderingError("invalid_input", message); });
  }
  if (cartInput.address !== undefined) {
    if (!cartInput.address || typeof cartInput.address !== "object" || Array.isArray(cartInput.address)) return invalid();
    const address = cartInput.address as Record<string, unknown>;
    if (Object.keys(address).some(key => !["text", "latitude", "longitude", "coordinatesAt"].includes(key)) || typeof address.text !== "string" || typeof address.latitude !== "number" || typeof address.longitude !== "number") return invalid();
  }
}

export async function rawAdditionInput(request: FastifyRequest) {
  const value = request.body;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new OrderingError("invalid_input", "Aggiunta non valida.");
  const input = value as Record<string, unknown>;
  const allowed = request.routeOptions.url?.endsWith("/quote") ? ["lines"] : ["lines", "fingerprint", "idempotencyKey"];
  if (Object.keys(input).some(key => !allowed.includes(key)) || !Array.isArray(input.lines)) throw new OrderingError("invalid_input", "Aggiunta non valida.");
  for (const value of input.lines) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new OrderingError("invalid_input", "Riga aggiunta non valida.");
    const row = value as Record<string, unknown>;
    if (Object.keys(row).some(key => !["kind", "productId", "quantity", "optionIds", "notes", "selections", "mealSelections"].includes(key))) throw new OrderingError("invalid_input", "Campi riga non validi.");
    if (row.mealSelections !== undefined) validateMealSelections(row.mealSelections, message => { throw new OrderingError("invalid_input", message); });
  }
}

export async function rawLogoPresentation(request: FastifyRequest) {
  const body = request.body;
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const input = body as Record<string, unknown>;
  if (Array.isArray(input.ingredients)) for (const ingredient of input.ingredients) {
    if (!ingredient || typeof ingredient !== "object" || Array.isArray(ingredient)) continue;
    const preparation = (ingredient as Record<string, unknown>).preparation;
    if (preparation !== undefined && !isIngredientPreparation(preparation)) throw new OrderingError("invalid_input", "Preparazione ingrediente non valida.");
    const extra = (ingredient as Record<string, unknown>).extra;
    if (!extra || typeof extra !== "object" || Array.isArray(extra)) continue;
    const order = (extra as Record<string, unknown>).order;
    if (order !== undefined && (typeof order !== "number" || !Number.isSafeInteger(order) || order < 0)) {
      throw new OrderingError("invalid_input", "Ordine extra non valido.");
    }
  }
  if (input.clientPalette !== undefined && input.clientPalette !== null && !isStoreClientPalette(input.clientPalette)) {
    throw new OrderingError("invalid_input", "Colori del client non validi.");
  }
  if (input.logoBackgroundColor !== undefined && input.logoBackgroundColor !== null
    && (typeof input.logoBackgroundColor !== "string" || !/^#[a-f\d]{6}$/i.test(input.logoBackgroundColor))) {
    throw new OrderingError("invalid_input", "Colore dello sfondo non valido.");
  }
  if (input.logoCrop !== undefined && input.logoCrop !== null && !isStoreLogoCrop(input.logoCrop)) {
    throw new OrderingError("invalid_input", "Ritaglio del logo non valido.");
  }
}
