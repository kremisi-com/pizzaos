import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { CommercialStore, DemoTransferResult, StoreCopyOptions } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import { hash, projectCopy, type snapshot } from "../store-duplication";
import { trialLocation } from "./commercial";

export const transferOptions = z.strictObject({
  menu: z.boolean(), photos: z.boolean(), promotions: z.boolean(),
  schedule: z.boolean(), delivery: z.boolean(), branding: z.boolean()
});
const requestId = z.string().uuid().toLowerCase();
const schema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("preview"), options: transferOptions }),
  z.strictObject({ mode: z.literal("status"), requestId }),
  z.strictObject({ mode: z.literal("apply"), requestId, revision: z.string().regex(/^[a-f0-9]{64}$/),
    options: transferOptions, ownershipVerified: z.literal(true), promotionsVerified: z.boolean() })
]);

type Result = Extract<DemoTransferResult, { storeId: string }>;
export interface TransferCommit {
  actorId: string; demoId: string; ownerId: string; location: string; verifiedAt: string;
  requestId: string; fingerprint: string; revision: string; promotionsVerified: boolean;
  result: Result; copy?: ReturnType<typeof projectCopy>;
}

interface RecoveryContext {
  sourceTarget: string; destinationTarget: string;
  authorizedActor: string; demoId: string; commercialDemo: boolean;
  owner: { id: string; email: string; verified: boolean };
  receipt?: Omit<TransferCommit, "copy">;
}

export interface TransferContext extends RecoveryContext {
  t024Verified: boolean;
  address: string; ambiguous: boolean;
  source: ReturnType<typeof snapshot>;
  mediaRevision: string;
  registrations: { provisioned: boolean; storeId: string; ownerId: string; location: string; name: string; revision: string }[];
  receipt?: TransferCommit;
}

// Trusted boundary only. No runtime binding until T024. Serialize with trial:<location>,
// lock the demo and verified identity, revalidate revisions at commit and atomically
// reserve the location, persist the receipt and install all scoped media or roll back.
export type TransferRead = TransferContext | (RecoveryContext & { recovery: true });

export interface TransferAdapter {
  directory(actorId: string): Promise<CommercialStore[]>;
  transact(actorId: string, demoId: string, requestId: string | null, statusOnly: boolean, decide: (current: TransferRead) =>
    { response: DemoTransferResult; commit?: TransferCommit }, selection?: StoreCopyOptions): Promise<DemoTransferResult>;
}

function reject(code: "revision_conflict" | "forbidden" | "service_unavailable" | "invalid_input"): never {
  throw new OrderingError(code, "Trasferimento non disponibile");
}

export async function transferDemo(adapter: TransferAdapter | undefined, actorId: string, demoId: string, raw: unknown) {
  if (!adapter) reject("service_unavailable");
  const parsed = schema.safeParse(raw);
  if (!parsed.success) reject("invalid_input");
  const input = parsed.data;
  return adapter.transact(actorId, demoId, input.mode === "preview" ? null : input.requestId, input.mode === "status", current => {
    const { owner, receipt } = current;
    if (current.sourceTarget !== "sandbox" || current.destinationTarget !== "production") reject("service_unavailable");
    if (current.authorizedActor !== actorId || !actorId || current.demoId !== demoId || !demoId
      || current.commercialDemo !== true || owner.verified !== true || !owner.id || !owner.email) reject("forbidden");
    if (receipt) {
      if (receipt.actorId !== actorId || receipt.demoId !== demoId || receipt.ownerId !== owner.id
        || input.mode === "preview" || receipt.requestId !== input.requestId
        || (input.mode === "apply" && receipt.fingerprint !== hash(input))) reject("revision_conflict");
      return { response: receipt.result };
    }
    if (input.mode === "status") return { response: { status: "absent" } };
    if ("recovery" in current) reject("revision_conflict");
    const { source, address } = current;
    if (current.t024Verified !== true || !current.mediaRevision) reject("service_unavailable");
    if (source.sourceId !== demoId) reject("forbidden");
    const location = trialLocation(address);
    if (!location || current.ambiguous !== false) reject("revision_conflict");
    const matches = current.registrations.filter(row => row.location === location);
    const existing = matches[0];
    if (matches.length > 1 || (existing && (existing.provisioned !== true || existing.ownerId !== owner.id || !existing.storeId))) reject("revision_conflict");
    const choice = input.options;
    if (!choice.menu && (choice.photos || choice.promotions)) reject("invalid_input");
    const revision = hash([actorId, demoId, owner, address, current.mediaRevision,
      JSON.parse(JSON.stringify(source)), existing ?? null, choice]);
    const promotions = !existing && choice.promotions ? source.items.map(({ published, suspended }) => {
      const subject = published.kind === "category"
        ? (published.categoryId === null ? source.menu?.name : source.menu?.sections.find(row => row.id === published.categoryId)?.name)
        : source.products.find(row => row.id === published.productId)?.name;
      if (!subject) reject("revision_conflict");
      const offer = published.offer;
      const price = !offer ? "" : offer.kind === "percent" ? "-" + offer.value / 100 + "%"
        : (offer.kind === "fixed" ? "-" : "") + (offer.value / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });
      return [published.title, subject, price, published.startsAt ?? "—", published.endsAt ?? "—",
        suspended ? "Sospesa" : "Pubblicata"].filter(Boolean).join(" · ");
    }) : [];
    if (input.mode === "preview") return { response: {
      status: "preview", revision, name: source.name, ownerEmail: owner.email, address,
      existing: existing?.name ?? null, products: !existing && choice.menu ? source.products.length : 0, promotions
    } };
    if (revision !== input.revision || input.promotionsVerified !== Boolean(promotions.length)) reject("revision_conflict");
    const now = new Date();
    const result: Result = existing
      ? { status: "linked", storeId: existing.storeId, name: existing.name }
      : { status: "created", storeId: randomUUID(), name: source.name };
    const commit: TransferCommit = { actorId, demoId, ownerId: owner.id, location, verifiedAt: now.toISOString(),
      requestId: input.requestId, fingerprint: hash(input), revision, promotionsVerified: input.promotionsVerified, result };
    if (!existing) {
      commit.copy = projectCopy(result.storeId, { name: result.name, options: choice }, structuredClone(source), now);
      // Only bundled static images may retain a path. Uploaded media use the ID mapping.
      JSON.stringify(commit.copy.target, (key, value: unknown) => {
        if ((key === "imagePath" || key === "toppingImagePath") && typeof value === "string"
          && !/^\/[\w/-]+\.(?:png|webp|jpe?g|avif)$/i.test(value.replace(/^\/\//, "!"))) reject("invalid_input");
        return value;
      });
    }
    return { response: result, commit };
  }, input.mode === "status" ? undefined : input.options);
}
