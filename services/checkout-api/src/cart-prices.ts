import { addQuantity } from "@pizzaos/domain";
import { createHash } from "node:crypto";
import { isCatalogBundle, resolveMealComposition, resolveMenuComposition } from "@pizzaos/domain";
import type { CartPriceView, IndividualLine, IndividualProduct, MenuComposition } from "@pizzaos/domain";
import { canonicalEntityDocument } from "./persistence";

export const PRICE_WINDOW_MS = 15 * 60_000;
export const PRICE_EXTENSION_MS = 5 * 60_000;
export const PRICE_HISTORY_MS = 7 * 24 * 60 * 60_000;

interface LineValue { unitCents: number; structure: string; composition?: MenuComposition; }
export interface PriceCatalog { managed: boolean; products: IndividualProduct[]; }
export interface PriceWindow {
  storeId: string;
  expiresAt: number;
  extended: boolean;
  catalog: PriceCatalog;
  reviewed: Record<string, LineValue>;
  firstOffer?: { key: string; unitCents: number };
}
export interface PriceLine { line: IndividualLine; participantId?: string; lineIndex: number; }

const digest = (value: unknown) => createHash("sha256").update(canonicalEntityDocument(JSON.parse(JSON.stringify({ value })))).digest("hex");
export const priceTokenValid = (token: unknown): token is string =>
  typeof token === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(token);
export const priceWindowKey = (storeId: string, token: string) => digest([storeId, token]);

export function newPriceWindow(storeId: string, catalog: PriceCatalog, now: number): PriceWindow {
  return { storeId, catalog, expiresAt: now + PRICE_WINDOW_MS, extended: false, reviewed: {} };
}

function compositionTerms(composition: MenuComposition): unknown {
  return {
    contains: composition.contains, mayContain: composition.mayContain, foodComplete: composition.foodComplete,
    choices: composition.choices.map(({ optionId, quantity }) => ({ optionId, quantity })),
    meal: composition.mealSteps?.map(({ stepId, productId, quantity, removedIngredientIds, composition: child }) =>
      ({ stepId, productId, quantity, removedIngredientIds, composition: compositionTerms(child) }))
  };
}

export function linePrices(catalog: PriceCatalog, line: IndividualLine): LineValue | null {
  const product = catalog.products.find(item => item.id === line.productId);
  if (!product?.available || product.standaloneAvailable === false) return null;
  const expectedKind = product.pizza ? product.pizza.kind === "taste" ? "pizza_taste" : "pizza_formula" : "product";
  if (line.kind && line.kind !== expectedKind) return null;
  if (isCatalogBundle(product)) {
    const resolved = resolveMealComposition(product, line.mealSelections ?? [], catalog.products);
    if (!resolved.valid) return null;
    return { unitCents: resolved.unitCents, composition: resolved.composition, structure: digest([expectedKind, resolved.recipe, compositionTerms(resolved.composition)]) };
  }
  const selection = [...(line.selections ?? line.optionIds.map(optionId => ({ optionId, quantity: 1 })))]
    .sort((left, right) => left.optionId.localeCompare(right.optionId));
  const resolved = resolveMenuComposition(product, selection);
  if (!resolved.valid) return null;
  const usesMenuRules = catalog.managed || Boolean(product.groups);
  const recipe = usesMenuRules ? resolved.recipe : { ...product.ingredients };
  if (!usesMenuRules) for (const { optionId } of selection) {
    const option = product.options.find(item => item.id === optionId);
    for (const [id, units] of Object.entries(option?.ingredients ?? {})) {
      recipe[id] = units === null || recipe[id] === null ? null : addQuantity(recipe[id] ?? 0, units);
    }
  }
  return { unitCents: resolved.unitCents, composition: resolved.composition,
    structure: digest([expectedKind, product.ingredientPreparation, recipe, compositionTerms(resolved.composition)]) };
}

function lineKey({ line, participantId }: PriceLine) {
  const selections = line.selections?.map(({ optionId, quantity }) => [optionId, quantity]).sort();
  const meal = line.mealSelections?.map(({ stepId, productId, removedIngredientIds, doughOptionId, quantity }) =>
    [stepId, productId, [...removedIngredientIds].sort(), doughOptionId, quantity]);
  return digest([participantId, line.productId, line.kind, [...line.optionIds].sort(), selections, meal]);
}

function originalPrice(window: PriceWindow, entry: PriceLine) {
  return window.reviewed[lineKey(entry)] ?? linePrices(window.catalog, entry.line);
}

export function lockedLinePrice(window: PriceWindow, catalog: PriceCatalog, entry: PriceLine) {
  const current = linePrices(catalog, entry.line);
  const previous = originalPrice(window, entry);
  return current && previous?.structure === current.structure ? previous : null;
}

export function priceView(window: PriceWindow | undefined, catalog: PriceCatalog, lines: PriceLine[], now: number,
  concealed?: (line: IndividualLine) => boolean): CartPriceView {
  const expired = window !== undefined && now >= window.expiresAt;
  const pending = Boolean(window?.firstOffer);
  const compared = lines.filter(({ line }) => !line.promotionActivationId).map(entry => {
    const hidden = concealed?.(entry.line) === true;
    const current = hidden ? null : linePrices(catalog, entry.line);
    const previous = window && !hidden ? originalPrice(window, entry) : null;
    const structural = hidden || Boolean(window && (!current || previous?.structure !== current.structure));
    const previousUnitCents = !hidden && window?.firstOffer?.key === lineKey(entry) ? window.firstOffer.unitCents : previous?.unitCents ?? null;
    const currentUnitCents = current?.unitCents ?? null;
    return { entry, current, previous, structural, previousUnitCents, currentUnitCents, ...(hidden ? { hidden } : {}) };
  });
  return {
    revision: digest([window?.expiresAt, window?.extended, expired, pending, compared.map(item =>
      expired || pending || !window || item.structural ? item : { entry: item.entry, previous: item.previous })]),
    expiresAt: window && !pending ? new Date(window.expiresAt).toISOString() : null,
    canExtend: Boolean(window && !window.extended && !expired && !pending),
    reviewRequired: lines.length > 0 && (!window || pending || expired || compared.some(item => item.structural)),
    lineAmounts: compared.map(({ entry, structural, previousUnitCents, currentUnitCents }) => ({
      lineIndex: entry.lineIndex, ...(entry.participantId ? { participantId: entry.participantId } : {}),
      unitCents: expired || pending || !window || structural ? currentUnitCents : previousUnitCents
    })),
    changes: compared.flatMap(({ entry, structural, previousUnitCents, currentUnitCents, hidden }) =>
      structural || (expired || pending || !window) && previousUnitCents !== currentUnitCents
        ? [{ productId: entry.line.productId, lineIndex: entry.lineIndex,
          ...(entry.participantId ? { participantId: entry.participantId } : {}),
          name: (hidden ? undefined : catalog.products.find(item => item.id === entry.line.productId)?.name
            ?? window?.catalog.products.find(item => item.id === entry.line.productId)?.name) ?? "Prodotto non più presente nel menu",
          previousUnitCents, currentUnitCents, ...(structural ? { structural } : {}) }]
        : [])
  };
}

export function rememberFirstOffer(window: PriceWindow, entry: PriceLine, unitCents: number) {
  window.firstOffer = { key: lineKey(entry), unitCents };
}

export function reviewPriceLine(window: PriceWindow, catalog: PriceCatalog, entry: PriceLine) {
  const current = linePrices(catalog, entry.line);
  if (!current) return false;
  window.reviewed[lineKey(entry)] = current;
  return true;
}

export function transferReviewedPrice(window: PriceWindow, entry: PriceLine, participantId: string) {
  const reviewed = window.reviewed[lineKey(entry)];
  if (reviewed) {
    window.reviewed[lineKey({ ...entry, participantId })] = reviewed;
    delete window.reviewed[lineKey(entry)];
  }
}

export function applyPriceCatalog(products: IndividualProduct[], catalog: PriceCatalog): IndividualProduct[] {
  const priorById = new Map(catalog.products.map(product => [product.id, product]));
  return products.map(product => {
    const prior = priorById.get(product.id);
    if (!prior) return product;
    const priorDough = prior.pizza?.mealIncludedDough;
    const dough = product.pizza?.mealIncludedDough;
    return {
      ...product, priceCents: prior.priceCents, extraOffer: prior.extraOffer,
      options: product.options.map(option => ({ ...option, priceCents: prior.options.find(item => item.id === option.id)?.priceCents ?? option.priceCents })),
      ...(product.pizza && dough && priorDough?.optionId === dough.optionId ? { pizza: { ...product.pizza, mealIncludedDough: priorDough } } : {}),
      ...(product.meal ? { meal: { ...product.meal, steps: product.meal.steps.map(step => ({
        ...step, alternatives: step.alternatives.map(alternative => ({
          ...alternative, priceCents: prior.meal?.steps.find(item => item.id === step.id)?.alternatives
            .find(item => item.productId === alternative.productId)?.priceCents ?? alternative.priceCents
        }))
      })) } } : {})
    };
  });
}
