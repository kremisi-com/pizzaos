import { z } from "zod";
import { siteSections } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";

const key = z.enum(siteSections);
const short = z.string().max(250);
const required = short.refine((s) => Boolean(s.trim()));
const text = z.string().max(4000);
const identifier = z.string().regex(/^[A-Za-z0-9._:-]{1,120}$/);
const plan = z.enum(["essential", "grow", "complete"]);
const amount = z.int().min(0).max(10_000_000);
const revision = z.int().nonnegative();
const link = z
  .string()
  .max(2048)
  .refine((value) => {
    if (!value) return true;
    if (/[\s\\\p{Cc}]/u.test(value)) return false;
    try {
      if (value.startsWith("#") || /^\/(?!\/)/.test(value)) return true;
      const url = new URL(value);
      return (
        !url.username &&
        !url.password &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))
      );
    } catch {
      return false;
    }
  });
const unique = (list: { id: string }[]) => new Set(list.map((item) => item.id)).size === list.length;
const creative = { title: short, subtitle: text, image: link, cta: short, href: link, original: z.boolean() };
const content = z.strictObject({
  capacityStoryVisible: z.boolean(),
  sections: z
    .array(z.strictObject({ ...creative, id: key, visible: z.boolean() }))
    .length(siteSections.length)
    .refine(unique),
  trialMonths: z.int().min(1).max(24),
  plans: z
    .array(
      z.strictObject({
        id: plan,
        name: required,
        description: text,
        priceCents: amount.min(1),
        availability: z.enum(["trial", "waitlist"]),
        verifications: amount,
        photos: amount.nullable(),
        emails: amount.nullable(),
      }),
    )
    .length(3)
    .refine(
      (items) =>
        unique(items) && items.every((p) => p.availability === (p.id === "complete" ? "waitlist" : "trial")),
    ),
  features: z
    .array(
      z.strictObject({
        id: identifier,
        name: required,
        description: text,
        category: required,
        plan,
        upcoming: z.boolean(),
      }),
    )
    .max(500)
    .refine(unique),
  faq: z.array(z.strictObject({ category: required, question: required, answer: text.min(1) })).max(200),
  seo: z.strictObject({ title: required, description: text, image: link }),
  contact: z.strictObject({
    email: z.email().max(250),
    phone: short,
    whatsapp: short,
    socials: z.array(z.strictObject({ name: required, url: link })).max(30),
  }),
  experiments: z
    .array(
      z
        .strictObject({
          id: identifier,
          name: required,
          section: key,
          active: z.boolean(),
          archived: z.boolean().optional(),
          winner: identifier.nullable(),
          variants: z
            .array(z.strictObject({ ...creative, id: identifier, weight: z.int().min(0).max(100) }))
            .min(2)
            .max(20)
            .refine(unique),
        })
        .refine(
          (e) =>
            (!e.active ||
              (!e.archived && !e.winner && e.variants.reduce((sum, v) => sum + v.weight, 0) === 100)) &&
            (!e.winner || e.variants.some((v) => v.id === e.winner)),
        ),
    )
    .max(100)
    .refine((items) => {
      const running = items.filter((e) => !e.archived && (e.active || e.winner));
      return unique(items) && running.length === new Set(running.map((e) => e.section)).size;
    }),
});
const snapshot = z.strictObject({ revision, content });
export const mutation = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("save"), expected: snapshot, content }),
  z.strictObject({ action: z.literal("publish"), draftRevision: revision, publishedRevision: revision }),
  z.strictObject({ action: z.literal("restore"), revision, draftRevision: revision }),
  z.strictObject({
    action: z.literal("lead"),
    id: identifier,
    revision,
    status: z.enum(["new", "contacted", "closed"]),
    notes: text,
  }),
]);
export const attribution = z.strictObject({
  revision,
  assignments: z
    .array(z.strictObject({ experiment: identifier, variant: identifier }))
    .max(siteSections.length),
  source: short.optional(),
  medium: short.optional(),
  campaign: short.optional(),
  cta: short.optional(),
  plan: plan.optional(),
});
export const event = z.strictObject({ requestId: identifier, kind: z.enum(["view", "click"]), attribution });
export const lead = z
  .strictObject({
    requestId: identifier,
    kind: z.enum(["contact", "demo", "chains", "waitlist"]),
    name: short,
    contact: short,
    message: text,
    store: short.optional(),
    phone: short.optional(),
    stores: z.int().positive().max(100000).optional(),
    interests: text.optional(),
    attribution: attribution.optional(),
  })
  .refine(
    (l) =>
      (l.kind === "contact"
        ? z.email().safeParse(l.contact).success || (/^\+?[0-9 ().-]{6,30}$/.test(l.contact) && l.contact.replace(/\D/g, "").length >= 6)
        : Boolean(l.name.trim()) && z.email().safeParse(l.contact).success) &&
      (l.kind !== "chains" || Boolean(l.store?.trim() && l.stores)),
  );
export function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new OrderingError(
      "invalid_input",
      "Controlla i dati del sito. Campo non valido " + result.error.issues[0]?.path.join("."),
    );
  return result.data;
}
export { content };
