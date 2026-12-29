import { z } from "zod";
import { proposalFields, type ProposalCommand, type RecipientCommand, type ProposalProfile } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";

export function invalid(message = "Controlla i dati della proposta."): never {
  throw new OrderingError("invalid_input", message);
}
export function changed(message = "I dati sono cambiati. Rileggi prima di continuare."): never {
  throw new OrderingError("revision_conflict", message);
}
const field = z
  .string()
  .max(250)
  .refine((v) => !/[\r\n]/.test(v));
const note = z.string().max(3000);
const amount = z.int().min(0).max(99999999);
const months = z.int().min(0).max(120);
const revision = z.int().nonnegative();
const key = { id: z.uuid(), revision };
const date = z.union([z.literal(""), z.iso.date()]);
const settings = z.strictObject({
  account: field,
  iban: field,
  bic: field,
  instructions: note,
  alertEmail: z.union([z.literal(""), z.email()]),
  costLimit: amount,
  spikePercent: amount,
  sharePercent: amount,
  inputPerMillion: amount,
  outputPerMillion: amount
});
const draft = z.strictObject({
  recipient: z.email().max(254),
  storeId: field,
  profile: z.record(z.enum(proposalFields), field),
  message: note,
  expiry: date,
  terms: z.strictObject({
    plan: z.enum(["essential", "grow", "complete"]),
    monthly: amount,
    activation: amount,
    tax: field,
    free: z.int().min(0).max(3650),
    unit: z.enum(["days", "months"]),
    start: date,
    discountMonths: months,
    discounted: amount,
    method: z.enum(["stripe", "wire"]),
    request: z.enum(["manual", "acceptance", "due"]),
    notes: note
  })
});
const admin = z.union([
  z.strictObject({ action: z.literal("read") }),
  z.strictObject({ action: z.literal("settings"), revision, settings }),
  z.strictObject({ ...key, action: z.literal("save"), draft }),
  z.strictObject({ ...key, action: z.enum(["issue", "revoke", "email", "payment", "receipt"]) }),
  z.strictObject({ ...key, action: z.literal("verify"), storeId: field, checkedRegister: z.literal(true) })
]);
const token = z.string().regex(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);
const yes = z.literal(true);
const recipient = z.union([
  z.strictObject({ action: z.literal("read"), token }),
  z.strictObject({
    action: z.literal("patch"),
    token,
    patch: z.partialRecord(z.enum(proposalFields), z.strictObject({ expected: field, value: field }))
  }),
  z.strictObject({
    action: z.literal("accept"),
    token,
    revision,
    statements: z.strictObject({
      capacity: z.enum(["owner", "representative"]),
      conditions: yes,
      processing: yes,
      privacyRead: yes,
      offer: yes,
      authority: yes
    })
  })
]);
export function adminCommand(raw: unknown): ProposalCommand {
  const result = admin.safeParse(raw);
  if (!result.success) invalid();
  return result.data;
}
export function recipientCommand(raw: unknown): RecipientCommand {
  const result = recipient.safeParse(raw);
  if (!result.success) invalid("Link o dichiarazioni incompleti.");
  return result.data;
}
export function checkProfile(p: ProposalProfile) {
  if (proposalFields.some((k) => p[k] !== p[k].trim())) invalid("Rimuovi gli spazi iniziali o finali dai dati.");
  if (![p.company, p.legalAddress, p.address, p.firstName, p.lastName, p.restaurantName].every((v) => v.trim()))
    invalid("Completa i dati del rappresentante e della pizzeria.");
  if (!/^\d{11}$/.test(p.vat) || (p.taxCode && !/^(?:\d{11}|[A-Z0-9]{16})$/i.test(p.taxCode)))
    invalid("Verifica partita IVA e codice fiscale.");
  if (!/^\+?[\d ().-]{6,32}$/.test(p.phone) || p.phone.replace(/\D/g, "").length < 6) invalid("Verifica il telefono.");
  if (
    !z.email().safeParse(p.billingEmail).success ||
    (p.pec && !z.email().safeParse(p.pec).success) ||
    (p.sdi && !/^[a-z0-9]{7}$/i.test(p.sdi)) ||
    (!p.pec && !p.sdi)
  )
    invalid("Verifica email di fatturazione, PEC o codice destinatario.");
}
