import { createHash, createPublicKey, randomUUID, sign, verify, type KeyObject } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { readStoreForTransfer } from "../entity-ordering-repository";
import { OrderingError } from "../ordering-error";
import { exportCopy, hash, snapshot } from "../store-duplication";
import { transferOptions } from "./demo-transfer";
import { inTransaction } from "./repository";

export interface TransferTrust {
  target: string;
  signingKey: KeyObject;
  peerKey: KeyObject;
  verifiedRelease(): string | null;
  superadminEmails: ReadonlySet<string>;
}

export function unavailable(code: "forbidden" | "revision_conflict" | "service_unavailable" = "service_unavailable"): never {
  throw new OrderingError(code, "Trasferimento non disponibile");
}

export function release(trust: TransferTrust, target: "sandbox" | "production") {
  const sha = trust.verifiedRelease();
  if (trust.target !== target || !sha || !/^[a-f0-9]{40}$/.test(sha)
    || trust.signingKey.type !== "private" || trust.peerKey.type !== "public"
    || trust.signingKey.asymmetricKeyType !== "ed25519" || trust.peerKey.asymmetricKeyType !== "ed25519"
    || createPublicKey(trust.signingKey).equals(trust.peerKey)) unavailable();
  return sha;
}

// Independent Auth.js lookups. A sandbox account ID never identifies a production user.
export async function identity(sql: PoolClient, lookup: { id: string } | { email: string }) {
  const byId = "id" in lookup;
  const result = await sql.query<{ id: string; email: string; verified: boolean }>(
    `SELECT id::text, lower(email) AS email, "emailVerified" IS NOT NULL AS verified
     FROM users WHERE ${byId ? "id::text=$1" : "lower(email)=$1"} FOR SHARE`, [byId ? lookup.id : lookup.email]);
  const user = result.rows[0];
  if (result.rowCount !== 1 || !user.email || (!user.verified && !(await sql.query(
    "SELECT 1 FROM accounts WHERE \"userId\"=$1 AND provider='google' FOR SHARE", [user.id])).rowCount)) unavailable("forbidden");
  return { id: user.id, email: user.email, verified: true };
}

// Each image is at most 2 MiB. Never load the whole collection as base64.
export const mediaBatchSize = 4;
const query = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("directory"), ids: z.array(z.string().min(1)) }),
  z.strictObject({ kind: z.literal("snapshot"), demo: z.string().min(1), options: transferOptions, imageIds: z.array(z.string()).max(mediaBatchSize) })
]);
const challenge = z.strictObject({
  protocol: z.literal("pizzaos-transfer-v1"), actor: z.string().min(1), nonce: z.uuid(),
  release: z.string(), issued: z.number().int(), query
});
const envelope = z.strictObject({ body: z.string(), signature: z.string() });
type Envelope = z.infer<typeof envelope>;
export type TransferChannel = (request: Envelope) => Promise<unknown>;

export function seal(key: KeyObject, value: unknown): Envelope {
  const body = JSON.stringify(value);
  return { body, signature: sign(null, Buffer.from(body), key).toString("base64") };
}

export function open(key: KeyObject, value: unknown): unknown {
  const parsed = envelope.safeParse(value);
  if (!parsed.success || !verify(null, Buffer.from(parsed.data.body), key,
    Buffer.from(parsed.data.signature, "base64"))) unavailable();
  return JSON.parse(parsed.data.body);
}

function fresh(issued: number) {
  if (Math.abs(Date.now() - issued) > 20_000) unavailable();
}

export function digest(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

interface DemoGrant { ownerId: string; ownerEmail: string }

async function authorizedDemo(sql: PoolClient, demo: string, grant: DemoGrant) {
  const owner = await identity(sql, { id: grant.ownerId });
  if (owner.email !== grant.ownerEmail) unavailable("forbidden");
  const member = await sql.query(`SELECT 1 FROM ordering_entity_records WHERE namespace='ordering-memberships'
    AND store_id=$1 AND lower(document->'value'->>'email')=$2 FOR SHARE`, [demo, owner.email]);
  if (member.rowCount !== 1) unavailable("forbidden");
  return owner.email;
}

async function exportDemo(sql: PoolClient, input: Extract<z.infer<typeof query>, { kind: "snapshot" }>, grant: DemoGrant, actorId: string) {
  const { demo, options } = input;
  const email = await authorizedDemo(sql, demo, grant);
  const state = await readStoreForTransfer(sql, demo);
  const store = state.stores[demo];
  if (!store?.address || store.id !== demo) unavailable("revision_conflict");
  const { source, imageIds } = exportCopy(snapshot(state, demo), options);
  const images = await sql.query<{ id: string; type: string; digest: string; bytes: Buffer | null }>(
    `SELECT id,type,encode(sha256(bytes),'hex') AS digest, CASE WHEN id=ANY($3::text[]) THEN bytes END AS bytes
     FROM ordering_menu_images WHERE store_id=$1 AND id=ANY($2::text[]) ORDER BY id COLLATE "C"`,
    [demo, imageIds, input.imageIds]);
  if (images.rowCount !== imageIds.length) unavailable("revision_conflict");
  const media = images.rows.map(({ id, type, digest, bytes }) => ({
    id, type, digest, ...(bytes ? { bytes: bytes.toString("base64") } : {})
  }));
  return { kind: "snapshot" as const, email, authorization: hash([actorId, grant]), address: store.address, source, media };
}

export type DemoExport = Awaited<ReturnType<typeof exportDemo>>;
type ExportResult = DemoExport | { kind: "directory"; entries: { id: string; name: string }[] };

// Private service boundary. The HTTP runtime intentionally registers no handler.
export function sandboxExporter(pool: Pool, trust: TransferTrust, demos: ReadonlyMap<string, DemoGrant>): TransferChannel {
  return async request => {
    const sha = release(trust, "sandbox");
    const parsed = challenge.safeParse(open(trust.peerKey, request));
    if (!parsed.success || parsed.data.release !== sha) unavailable();
    const { actor, issued, query: input } = parsed.data;
    fresh(issued);
    const grants = new Map<string, DemoGrant>();
    for (const id of input.kind === "directory" ? input.ids : [input.demo]) {
      const current = demos.get(id);
      if (current) grants.set(id, structuredClone(current));
    }
    const result = await inTransaction(pool, async sql => {
      await sql.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      if (!trust.superadminEmails.has(actor)) unavailable("forbidden");
      const operator = await identity(sql, { email: actor });
      if (input.kind === "directory") {
        const entries = [];
        for (const id of input.ids) {
          const grant = grants.get(id);
          if (!grant) continue;
          await authorizedDemo(sql, id, grant);
          const state = await readStoreForTransfer(sql, id);
          if (state.stores[id]?.id !== id) unavailable();
          entries.push({ id, name: state.stores[id].name });
        }
        return { kind: "directory" as const, entries };
      }
      const grant = grants.get(input.demo);
      if (!grant) unavailable("forbidden");
      return exportDemo(sql, input, grant, operator.id);
    });
    fresh(issued);
    if (release(trust, "sandbox") !== sha) unavailable();
    if (!trust.superadminEmails.has(actor)) unavailable("forbidden");
    for (const [id, grant] of grants) {
      if (hash(demos.get(id) ?? null) !== hash(grant)) unavailable("forbidden");
    }
    return seal(trust.signingKey, { challenge: hash(parsed.data), result });
  };
}

export async function readSandbox(trust: TransferTrust, channel: TransferChannel, actor: string, input: z.infer<typeof query>) {
  const sha = release(trust, "production");
  const request = challenge.parse({ protocol: "pizzaos-transfer-v1", actor, nonce: randomUUID(),
    release: sha, issued: Date.now(), query: input });
  const reply = await channel(seal(trust.signingKey, request));
  fresh(request.issued);
  // Only the pinned version of the Sandbox exporter can issue this payload.
  const signed = open(trust.peerKey, reply) as { challenge: string; result: ExportResult };
  if (release(trust, "production") !== sha || signed?.challenge !== hash(request)
    || signed.result?.kind !== input.kind) unavailable();
  return signed.result;
}
