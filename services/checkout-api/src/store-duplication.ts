import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { StoreCopyResult, StorePromotion } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import type { OfferOrderingState } from "./store-promotions/state";
import { OrderingError } from "./ordering-error";
import { readOrdering } from "./ordering-read";
import { canonicalEntityDocument } from "./persistence";

const requestId = z.string().uuid();
const inputSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("preview") }),
  z.strictObject({ mode: z.literal("status"), requestId }),
  z.strictObject({
    mode: z.literal("apply"), requestId, revision: z.string().regex(/^[a-f0-9]{64}$/),
    name: z.string().trim().min(1).max(200),
    options: z.strictObject({
      menu: z.boolean(), photos: z.boolean(), promotions: z.boolean(),
      schedule: z.boolean(), delivery: z.boolean(), branding: z.boolean()
    })
  })
]);
export function hash(value: unknown) {
  return createHash("sha256").update(canonicalEntityDocument({ value })).digest("hex");
}

export function snapshot(state: OfferOrderingState, id: string) {
  if (!Object.hasOwn(state.stores, id)) throw new OrderingError("not_found", "Sede originale non trovata.");
  const source = state.stores[id];
  const offers = state.storeOffers?.[id];
  const items = (offers?.items ?? []).flatMap(({ id, published, suspended }) =>
    published ? [{ id, published, suspended }] : []);
  const schedule = source.orderSchedule;
  const content = {
    name: source.name, timeZone: source.timeZone, openingHours: source.openingHours,
    menu: source.menu, products: source.products,
    ingredients: source.ingredients.map(ingredient => ({ ...ingredient, stock: null })),
    outOfStockBehavior: source.outOfStockBehavior, deliveryBands: source.deliveryBands,
    orderSchedule: schedule && {
      days: schedule.days, revision: 0,
      ...(schedule.services ? { services: { ...schedule.services, exceptions: {} } } : {})
    },
    logoImageId: source.logoImageId, logoBackgroundColor: source.logoBackgroundColor,
    logoCrop: source.logoCrop, clientPalette: source.clientPalette, headerImageId: source.headerImageId,
    items, homeOrder: offers?.homeOrder ?? []
  };
  return { sourceId: id, ...structuredClone(content), revision: hash(JSON.parse(JSON.stringify(content))) };
}

type Source = ReturnType<typeof snapshot>;
type Apply = Extract<z.infer<typeof inputSchema>, { mode: "apply" }>;

export function projectCopy(id: string, input: Pick<Apply, "name" | "options">, source: Source, now: Date) {
  return project(id, input, source, now, () => randomUUID());
}

// Apply the same exclusions before crossing the Sandbox boundary. Keep source
// IDs stable for preview. Only projectCopy allocates destination identities.
export function exportCopy(source: Source, options: Apply["options"]) {
  const id = source.sourceId;
  const { target, offers, media } = project(id, { name: source.name, options }, source, new Date(0), key => key);
  const state: OfferOrderingState = { stores: { [id]: target }, storeOffers: offers && { [id]: offers },
    orders: {}, memberships: [], events: [], idempotency: {}, cursor: 0 };
  return { source: snapshot(state, id), imageIds: media.map(item => item.sourceId) };
}

function project(id: string, input: Pick<Apply, "name" | "options">, source: Source, now: Date, mapId: (key: string) => string) {
  let offers: import("./store-promotions/state").OfferCollection | undefined;
  const { options } = input;
  const images = new Map<string, string>();
  function image(key: string) {
    const next = images.get(key) ?? mapId(key);
    images.set(key, next);
    return next;
  }
  const target: OrderingState["stores"][string] = {
    id, name: input.name, pendingCopySetup: true, acceptingOrders: false, latitude: 0, longitude: 0,
    slots: [], timeZone: source.timeZone ?? "Europe/Rome",
    deliveryBands: options.delivery ? source.deliveryBands : [],
    ingredients: options.menu ? source.ingredients : [], products: options.menu ? source.products : []
  };
  if (options.schedule) {
    if (source.orderSchedule) target.orderSchedule = source.orderSchedule;
    if (source.openingHours) target.openingHours = source.openingHours;
  }
  if (options.branding) {
    if (source.clientPalette) target.clientPalette = source.clientPalette;
    if (source.logoImageId) target.logoImageId = image(source.logoImageId);
    if (source.logoCrop) target.logoCrop = source.logoCrop;
    if (source.logoBackgroundColor) target.logoBackgroundColor = source.logoBackgroundColor;
    if (source.headerImageId) target.headerImageId = image(source.headerImageId);
  }
  if (options.menu) {
    if (source.outOfStockBehavior) target.outOfStockBehavior = source.outOfStockBehavior;
    if (source.menu) target.menu = { ...source.menu, id: mapId(source.menu.id) };
    const catalog = target.menu?.pizzaCatalog;
    if (!options.photos) {
      if (catalog) {
        for (const entry of [...catalog.tastes, ...catalog.formulas]) {
          delete entry.previewImages;
          delete entry.toppingImagePath;
        }
        for (const part of [...catalog.doughs, ...catalog.bases, ...catalog.formats, ...catalog.toppings]) delete part.imagePath;
      }
      for (const product of target.products) {
        if (product.pizza) {
          delete product.pizza.previewImages;
          delete product.pizza.toppingImagePath;
        }
        for (const option of product.options) if (option.pizza) delete option.pizza.imagePath;
      }
    }
    for (const item of [...target.products, ...catalog?.tastes ?? [], ...catalog?.formulas ?? []]) {
      if (options.photos && item.imageId) item.imageId = image(item.imageId);
      else delete item.imageId;
    }
  }
  if (options.promotions && source.items.length) {
    const ids = new Map<string, string>();
    const items = source.items.map(({ id: previous, published, suspended }): StorePromotion => {
      const offerId = mapId(previous);
      ids.set(previous, offerId);
      if (published.imageId) published.imageId = options.photos ? image(published.imageId) : null;
      return { id: offerId, storeId: id, revision: 1, createdAt: now.toISOString(), suspended,
        draft: structuredClone(published), published };
    });
    const homeOrder = source.homeOrder.flatMap(key => ids.get(key) ?? []);
    offers = { storeId: id, items, homeOrder, requests: {} };
  }
  return { target, offers, media: Array.from(images, ([sourceId, targetId]) => ({ sourceId, targetId })) };
}

function createCopy(state: OfferOrderingState, id: string, input: Apply, source: Source, now: Date) {
  if (Object.hasOwn(state.stores, id) || Object.hasOwn(state.storeOffers ?? {}, id)) {
    throw new OrderingError("revision_conflict", "Sede di destinazione già presente.");
  }
  const { target, offers, media } = projectCopy(id, input, source, now);
  if (offers) (state.storeOffers ??= {})[id] = offers;
  if (media.length) {
    if (!state.__context) throw new OrderingError("service_unavailable", "Copia delle immagini non disponibile.");
    state.__context.storeCopyImages = media;
  }
  state.stores[id] = target;
}

export async function duplicateStore(repository: OrderingRepository, actorId: string, sourceId: string,
  raw: unknown, now: Date): Promise<StoreCopyResult> {
  const parsed = inputSchema.safeParse(raw);
  if (!parsed.success) throw new OrderingError("invalid_input", "Verifica i dati della nuova sede.");
  const input = parsed.data;
  const selection = { kind: "store", operation: "duplicate", storeId: sourceId, actorId, at: now.toISOString() } as const;
  if (input.mode === "preview") {
    return readOrdering(repository, state => {
      const source = snapshot(state, sourceId);
      return { status: "preview" as const, revision: hash([actorId, sourceId, source.revision]), products: source.products.length, promotions: source.items.length };
    }, selection);
  }
  const key = hash([actorId, sourceId, input.requestId]);
  const requests = [{ collection: "storeCopyReceipts", key }] as const;
  function receipt(state: OrderingState): StoreCopyResult {
    const row = state.storeCopyReceipts?.[key];
    return row ? { status: "created", storeId: row.storeId, name: row.name } : { status: "absent" };
  }
  if (input.mode === "status") return readOrdering(repository, receipt, { ...selection, requests });
  if (!input.options.menu && (input.options.photos || input.options.promotions)) {
    throw new OrderingError("invalid_input", "Foto e promozioni richiedono il menu.");
  }
  const storeId = randomUUID();
  const fingerprint = hash(input);
  return repository.transact(state => {
    const previous = state.storeCopyReceipts?.[key];
    if (previous) {
      if (previous.fingerprint !== fingerprint) throw new OrderingError("revision_conflict", "Richiesta già utilizzata.");
      return receipt(state);
    }
    const source = snapshot(state, sourceId);
    if (hash([actorId, sourceId, source.revision]) !== input.revision) throw new OrderingError("revision_conflict", "La sede è cambiata. Aggiorna l’anteprima.");
    createCopy(state, storeId, input, source, now);
    (state.storeCopyReceipts ??= {})[key] = { fingerprint, storeId, name: input.name };
    return receipt(state);
  }, { ...selection, sourceStoreId: sourceId, storeId, requests });
}
