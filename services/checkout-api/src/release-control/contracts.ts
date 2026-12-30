import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { OrderingError } from "../ordering-error";

export function deny(): never {
  throw new OrderingError("forbidden", "Accesso riservato.");
}
export function conflict(): never {
  throw new OrderingError("revision_conflict", "Controlla lo stato e la versione del rilascio prima di proseguire.");
}
export function requireKey(header: string | undefined, key: string | undefined) {
  if (!key || key.length < 40 || !header) deny();
  const a = Buffer.from(header),
    b = Buffer.from("Bearer " + key);
  if (a.length !== b.length || !timingSafeEqual(a, b)) deny();
}
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const number = z.string().regex(/^[1-9]\d{0,17}$/);
const fields = {
  requestId: z.uuid(),
  target: z.enum(["sandbox", "production"]),
  operation: z.enum(["publish", "restore", "verify"]),
  sourceRun: number,
  expectedSha: sha
};
export const requestSchema = z
  .strictObject({ ...fields, confirmProduction: z.boolean() })
  .refine((x) => x.confirmProduction === (x.target === "production" && x.operation !== "verify"));
export const callback = z.strictObject({ ...fields, sourceAttempt: number, runId: number, attempt: z.literal("1") });
export const deployment = z.strictObject({ id: z.string().regex(/^dpl_[a-zA-Z0-9]+$/), sha });
export const deployments = z.partialRecord(z.enum(["api", "client", "admin", "landing"]), deployment);
export const result = callback.extend({
  deployments,
  outcome: z.enum(["success", "failed", "recovered", "uncertain"])
});
export const version = z.strictObject({
  run: number,
  sourceAttempt: z.number().int().positive(),
  version: z.number().int().positive(),
  sha,
  date: z.iso.datetime(),
  title: z.string().max(400),
  components: z.array(z.string().max(80)).max(12),
  profile: sha,
  schema: sha,
  deployments
});
export type Manifest = z.infer<typeof version>;
export const observation = z.strictObject({
  deployments: z.strictObject({ sandbox: deployments, production: deployments }),
  warnings: z.array(z.string().max(180)).max(32),
  date: z.iso.datetime()
});
export type Observation = z.infer<typeof observation>;
export function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const valid = schema.safeParse(raw);
  if (!valid.success) throw new OrderingError("invalid_input", "Richiesta di rilascio non valida.");
  return valid.data;
}
