import { STORE_LOGO_MAX_ZOOM, STORE_LOGO_MIN_ZOOM } from "@pizzaos/domain";
import { z } from "zod";

export const id = z.string().min(1).max(200).refine(value =>
  value.trim() === value && !value.includes("\0") && !["__proto__", "prototype", "constructor"].includes(value));
export const revision = z.int().nonnegative();
export const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
export const storeInput = z.strictObject({ storeId: id });
export const entryInput = z.strictObject({ storeId: id, draftId: id, productId: id });
export const generationInput = entryInput.extend({ requestId: z.uuid(), sourceImageId: id.optional(), instructions: z.string().max(1000).optional() });
export const palette = z.strictObject({ primary: z.string().regex(/^#[0-9A-Fa-f]{6}$/), secondary: z.string().regex(/^#[0-9A-Fa-f]{6}$/) });
export const publicEmail = z.union([z.email().max(254), z.literal("")]);
export const deliveryBands = z.array(z.strictObject({
  upToKm: z.number().nonnegative().max(1000), feeCents: z.int().nonnegative().max(100_000_000),
  minimumCents: z.int().nonnegative().max(100_000_000)
})).max(100);
import {servicesSchema} from "../service-hours";
export const orderSchedule = z.strictObject({
  services:servicesSchema.optional(),
  revision,
  days: z.array(z.strictObject({
    weekday: z.int().min(1).max(7),
    windows: z.array(z.strictObject({
      startMinute: z.int().min(0).max(1439),
      endMinute: z.int().min(1).max(1440),
      capacity: z.int().min(0).max(10000)
    })).max(1440)
  })).length(7)
});
export const profileChanges = z.strictObject({
  deliveryBands: deliveryBands.optional(),
  orderSchedule: orderSchedule.optional(),
  name: z.string().min(1).max(200).optional(),
  clientPalette: palette.nullable().optional(),
  contactEmail: publicEmail.optional(),
  contactPhone: z.string().max(100).optional(),
  logoImageId: id.nullable().optional(),
  publicInformation: z.record(z.string(), z.string()).optional(),
  orderingSubdomain: z.string().max(63).optional()
});
const money = z.int().nonnegative();
const recipe = z.record(id, z.number().nonnegative().nullable());
const food = z.strictObject({ contains: z.array(z.string()), mayContain: z.array(z.string()) });
const preparation = z.enum(["in_cooking", "post_cooking", "separate"]);
const extra = z.strictObject({ enabled: z.boolean(), priceCents: money.nullable(), dose: z.number().positive().nullable(), order: revision.optional() });
export const ingredient = z.strictObject({
  id, name: z.string().max(200), unit: z.enum(["kg", "g", "L", "ml", "pz"]).optional(), stock: z.number().nonnegative().nullable(), productDose: z.number().positive().nullable().optional(),
  food: food.optional(), preparation: preparation.optional(), extra: extra.optional()
});
const option = z.looseObject({
  id, name: z.string(), priceCents: z.int(), ingredients: recipe, description: z.string().optional()
});
const product = z.looseObject({
  id, name: z.string(), description: z.string(), priceCents: money, available: z.boolean(),
  allergens: z.array(z.string()), ingredients: recipe, options: z.array(option), imageId: id.optional()
});
const section = z.strictObject({
  id, name: z.string(), description: z.string().optional(), hidden: z.boolean().optional(), productIds: z.array(id)
});
const component = z.looseObject({
  id, name: z.string(), description: z.string(), priceCents: z.int(), available: z.boolean(), ingredients: recipe
});
const pizzaEntry = z.looseObject({
  id, name: z.string(), description: z.string(), priceCents: money, available: z.boolean(), imageId: id.optional(),
  standardDoughId: id, standardBaseId: z.union([id, z.literal("")]), standardFormatId: id, doughIds: z.array(id), baseIds: z.array(id),
  formatIds: z.array(id), toppingIds: z.array(id)
});
const pizzaCatalog = z.looseObject({
  doughs: z.array(component), bases: z.array(component), formats: z.array(component),
  toppings: z.array(component.extend({ category: z.string() })),
  tastes: z.array(pizzaEntry.extend({ includedToppingIds: z.array(id) })), formulas: z.array(pizzaEntry)
});
export const draft = z.strictObject({
  id, name: z.string(), products: z.array(product).max(500), sections: z.array(section).max(50),
  pizzaCatalog: pizzaCatalog.optional(), kitchenNotice: z.string().optional(), sandwichBreadCatalog: z.json().optional()
});
export const menuImport = z.strictObject({
  storeId: id, requestId: id, configurationRevision: fingerprint, revision,
  draft, ingredients: z.array(ingredient).max(1000)
});
export const publication = z.strictObject({ storeId: id, revision, draftId: id });

export const outputs = {
  status: z.strictObject({ ok: z.literal(true) }),
  store: z.looseObject({
    id, name: z.string(), acceptingOrders: z.boolean(), configurationRevision: fingerprint.optional(),
    deliveryBands: deliveryBands.optional(), orderSchedule: orderSchedule.optional(),
    logoImageId: id.nullable().optional(),
    logoBackgroundColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
    logoCrop: z.strictObject({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      zoom: z.number().min(STORE_LOGO_MIN_ZOOM).max(STORE_LOGO_MAX_ZOOM)
    }).nullable().optional()
  }),
  workspace: z.strictObject({ revision, published: draft, drafts: z.array(draft) }),
  importReceipt: z.strictObject({ draftId: id, revision, configurationRevision: fingerprint }),
  promotion: z.looseObject({ id, storeId: id, revision }),
  image: z.strictObject({ imageId: id }),
  generation: z.looseObject({ id, draftId: id, productId: id, status: z.enum(["queued", "running", "succeeded", "failed", "uncertain"]) })
};
