import { createPublicKey, randomUUID } from "node:crypto";
import { copyDestinations, type ReleaseTarget, type StoreCopyResult } from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { installTransferredStore, readStoreForTransfer } from "../entity-ordering-repository";
import { materializeOrdering } from "../entity-ordering-storage/materialize";
import { OrderingError } from "../ordering-error";
import { exportCopy, hash, projectCopy, snapshot } from "../store-duplication";
import { accessProtocol, copyCompatibility, copyProtocol, releaseId, type CopyNetwork } from "./copy-compatibility";
import { transferOptions } from "./demo-transfer";
import { inTransaction } from "./repository";
import { installImages } from "./transfer-production";
import { identity, open, seal, unavailable } from "./transfer-source";

const destination = z.enum(["sandbox", "production"]);
const requestId = z.uuid().toLowerCase();
const fields = { destination, options: transferOptions, name: z.string().trim().min(1).max(200) };
const localStatus = z.strictObject({ mode: z.literal("status"), requestId, destination, origin: z.enum(["pilot", "sandbox"]) });
const action = z.discriminatedUnion("mode", [
  z.strictObject({ ...fields, mode: z.literal("preview") }),
  z.strictObject({ ...fields, mode: z.literal("apply"), requestId, revision: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ destination, mode: z.literal("status"), requestId })
]);
const command = z.strictObject({
  protocol: z.literal(copyProtocol), origin: z.enum(["pilot", "sandbox"]), actor: z.string(),
  store: z.string().min(1), input: action, release: releaseId, issued: z.number().int(), nonce: z.uuid()
});
type Command = z.infer<typeof command>;
type Envelope = ReturnType<typeof seal>;
const access = z.strictObject({
  protocol: z.literal(accessProtocol), actor: z.email(), requestId, release: releaseId,
  issued: z.number().int(), nonce: z.uuid()
});

export type { CopyNetwork };

function validate(network: CopyNetwork, raw: unknown) {
  const cmd = command.parse(raw);
  if (!releaseId.safeParse(network.release).success || Math.abs(Date.now() - cmd.issued) > 30000) unavailable();
  const { input } = cmd;
  if (!copyDestinations(cmd.origin).includes(input.destination) || !network.admins.has(cmd.actor)) unavailable("forbidden");
  if (input.mode !== "status" && ((!input.options.menu && (input.options.photos || input.options.promotions))
    || !Object.values(input.options).some(Boolean))) throw new OrderingError("invalid_input", "Verifica le opzioni di copia.");
  return cmd;
}

async function extract(sql: PoolClient, cmd: Command) {
  const { input, store } = cmd;
  if (input.mode === "status") unavailable();
  await sql.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  const actor = await identity(sql, { email: cmd.actor });
  const state = await readStoreForTransfer(sql, store);
  const { source, imageIds } = exportCopy(snapshot(state, store), input.options);
  const images = await sql.query<{ id: string; type: string; digest: string }>(
    "SELECT id,type,encode(sha256(bytes),'hex') AS digest " +
    "FROM ordering_menu_images WHERE store_id=$1 AND id=ANY($2::text[]) ORDER BY id COLLATE \"C\"",
    [store, imageIds]);
  if (images.rowCount !== imageIds.length) unavailable("revision_conflict");
  const media = images.rows.map(({ id, type, digest }) => ({ id, type, digest }));
  const revision = hash([cmd.origin, input.destination, cmd.actor, actor.id, store, input.name,
    input.options, source.revision, media]);
  return { source, media, revision };
}

function definitive(error: unknown) {
  return error instanceof OrderingError && ["not_found", "forbidden", "revision_conflict", "invalid_input"].includes(error.code);
}

const envelopeSchema = z.strictObject({ body: z.string(), signature: z.string() });
const callbackSchema = z.strictObject({ ticket: envelopeSchema, nonce: z.uuid(), image: envelopeSchema.optional() });
type Source = Awaited<ReturnType<typeof extract>>["source"];
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const manifest = z.strictObject({
  revision: digest, source: z.custom<Source>(value => !!value && typeof value === "object"),
  media: z.array(z.strictObject({ id: z.string(), type: z.string(), digest })), grants: z.array(envelopeSchema)
});
const resultSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("preview"), revision: digest, products: z.number().int().nonnegative(),
    promotions: z.number().int().nonnegative() }),
  z.strictObject({ status: z.literal("created"), name: z.string(), storeId: z.string().min(1) }),
  z.strictObject({ status: z.literal("absent") })
]);

// A signed v1 payload must survive the destination's selection unchanged.
// In particular, do not silently drop fields added by a newer exporter.
function checkSnapshot(data: z.infer<typeof manifest>, store: string, input: z.infer<typeof action>) {
  if (input.mode === "status" || data.source.sourceId !== store
    || data.grants.length !== (input.mode === "apply" ? data.media.length : 0)) unavailable();
  const local = exportCopy(structuredClone(data.source), input.options);
  if (hash(JSON.parse(JSON.stringify(local.source))) !== hash(data.source)
    || hash(local.imageIds.sort()) !== hash(data.media.map(image => image.id).sort())) unavailable();
}

export function environmentCopy(pool: Pool, network: CopyNetwork) {
  function peer(id: ReleaseTarget) {
    const remote = network.peers[id];
    if (!remote || remote.key.asymmetricKeyType !== "ed25519" || network.key.asymmetricKeyType !== "ed25519"
      || remote.key.equals(createPublicKey(network.key))) unavailable();
    return remote;
  }

  const compatibility = copyCompatibility(network, peer);
  async function deliver(cmd: Command, ticket?: Envelope): Promise<StoreCopyResult> {
    const { input, origin, actor, store } = cmd;
    if (input.destination !== network.target) unavailable("forbidden");
    const result = await inTransaction<StoreCopyResult>(pool, async sql => {
      const operator = await identity(sql, { email: actor });
      const scope = [origin, input.destination, store, actor, operator.id];
      const key = hash(["environment-copy", ...scope, input.mode === "preview" ? cmd.nonce : input.requestId]);
      const fingerprint = hash(input);
      if (input.mode !== "preview") {
        await sql.query("SELECT pg_advisory_xact_lock(hashtext($1))", [key]);
        const { state } = await materializeOrdering(sql, { kind: "store", operation: "duplicate",
          storeId: key, requests: [{ collection: "storeCopyReceipts", key }] }, {}, "read");
        const saved = state.storeCopyReceipts?.[key];
        if (saved) {
          if (input.mode === "apply" && saved.fingerprint !== fingerprint) unavailable("revision_conflict");
          return { status: "created", name: saved.name, storeId: saved.storeId };
        }
        if (input.mode === "status") return { status: "absent" };
      }
      if (!ticket) unavailable("forbidden");
      const remote = peer(origin);
      async function fetchPart(image?: Envelope) {
        const challenge = { ticket, nonce: randomUUID(), ...(image && { image }) };
        const response = await remote.send(seal(network.key, challenge));
        const signed = open(remote.key, response) as { challenge: string; data: unknown; conflict?: boolean };
        if (signed.challenge !== hash(challenge)) unavailable();
        if (signed.conflict) unavailable("revision_conflict");
        validate(network, cmd);
        return signed.data;
      }
      async function pull() {
        const data = manifest.parse(await fetchPart());
        checkSnapshot(data, store, input);
        if (input.mode === "apply" && input.revision !== hash([cmd.protocol, ...scope, data.revision])) unavailable("revision_conflict");
        return data;
      }
      const data = await pull();
      if (input.mode === "preview") return { status: "preview", revision: hash([cmd.protocol, ...scope, data.revision]),
        products: data.source.products.length, promotions: data.source.items.length };
      const storeId = randomUUID();
      const copy = projectCopy(storeId, input, data.source, new Date());
      copy.target.siteVisibility = { hidden: true, revision: "1" };
      await installTransferredStore(sql, copy, { key, fingerprint });
      const mediaById = new Map(data.media.map((item, index) => [item.id, { item, grant: data.grants[index] }]));
      for (let i = 0; i < copy.media.length; i += 4) {
        const batch = copy.media.slice(i, i + 4);
        const images = await Promise.all(batch.map(async ({ sourceId }) => {
          const media = mediaById.get(sourceId);
          if (!media?.grant) unavailable("revision_conflict");
          return { ...media.item, bytes: z.string().parse(await fetchPart(media.grant)) };
        }));
        await installImages(sql, storeId, batch, images);
      }
      await pull();
      return { status: "created", name: input.name, storeId };
    });
    // The local receipt already exists at this point. Only provision against
    // committed Sandbox IDs, including reconciliation after a lost response.
    if (network.target === "sandbox" && result.status === "created") await network.onSandboxCreated?.(result.storeId);
    return result;
  }

  return {
    probe: compatibility.probe,
    destinations: copyDestinations(network.target).filter(id => !!network.peers[id]),
    async invite(actorId: string, value: unknown) {
      if (network.target !== "pilot") unavailable("forbidden");
      const parsed = z.strictObject({ requestId }).safeParse(value);
      if (!parsed.success) throw new OrderingError("invalid_input", "Verifica la richiesta di accesso.");
      const remote = peer("sandbox");
      const { email } = await inTransaction(pool, sql => identity(sql, { id: actorId }));
      if (!network.admins.has(email)) unavailable("forbidden");
      const ticket = access.parse({ protocol: accessProtocol, actor: email, ...parsed.data,
        release: network.release, issued: Date.now(), nonce: randomUUID() });
      const reply = await remote.send(seal(network.key, ticket));
      const data = z.union([
        z.strictObject({ challenge: z.string(), conflict: z.literal(true) }),
        z.strictObject({ challenge: z.string(), url: z.string() })
      ]).parse(open(remote.key, reply));
      if (data.challenge !== hash(ticket)) unavailable();
      if ("conflict" in data) throw new OrderingError("revision_conflict", "Richiesta già utilizzata. Crea un nuovo invito.");
      if (!data.url.startsWith("https://admin.sandbox.pizzaos.app/invito#token=")) unavailable();
      return { url: data.url };
    },
    async start(actorId: string, store: string, raw: unknown) {
      const lookup = localStatus.safeParse(raw);
      if (lookup.success) {
        const { origin, destination, requestId } = lookup.data;
        const actor = await inTransaction(pool, sql => identity(sql, { id: actorId }));
        return deliver(validate(network, { protocol: copyProtocol, origin, actor: actor.email, store,
          input: { destination, requestId, mode: "status" }, release: network.release, issued: Date.now(), nonce: randomUUID() }));
      }
      const input = action.safeParse(raw);
      if (!input.success || network.target === "production") unavailable("forbidden");
      const remote = peer(input.data.destination);
      const actor = await inTransaction(pool, sql => identity(sql, { id: actorId }));
      const cmd = validate(network, { protocol: copyProtocol, origin: network.target, actor: actor.email,
        store, input: input.data, release: network.release, issued: Date.now(), nonce: randomUUID() });
      const response = await remote.send(seal(network.key, cmd));
      const signed = z.union([
        z.strictObject({ challenge: digest, conflict: z.literal(true) }),
        z.strictObject({ challenge: digest, result: resultSchema })
      ]).parse(open(remote.key, response));
      if (signed.challenge !== hash(cmd)) unavailable();
      if ("conflict" in signed) throw new OrderingError("revision_conflict", "Dati cambiati. Aggiorna l’anteprima.");
      if ((input.data.mode === "preview") !== (signed.result.status === "preview")
        || (input.data.mode === "apply" && signed.result.status !== "created")) unavailable();
      return signed.result;
    },
    async receive(from: ReleaseTarget, envelope: unknown) {
      const remote = peer(from);
      const raw = open(remote.key, envelope);
      const answer = await compatibility.answer(from, raw);
      if (answer) return answer;
      const invite = access.safeParse(raw);
      if (invite.success) {
        const { actor, issued, requestId } = invite.data;
        if (from !== "pilot" || network.target !== "sandbox" || !network.issue || !releaseId.safeParse(network.release).success
          || Math.abs(Date.now() - issued) > 30_000 || !network.admins.has(actor)) unavailable("forbidden");
        await inTransaction(pool, sql => identity(sql, { email: actor }));
        const challenge = hash(invite.data);
        try {
          const { url } = await network.issue({ email: actor, name: actor.split("@")[0] }, requestId);
          return seal(network.key, { challenge, url });
        } catch (error) {
          if (error instanceof OrderingError && error.code === "revision_conflict") return seal(network.key, { challenge, conflict: true });
          throw error;
        }
      }
      const callback = callbackSchema.safeParse(raw);
      try {
        if (callback.success) {
          const local = createPublicKey(network.key);
          const { ticket, image } = callback.data;
          const cmd = validate(network, open(local, ticket));
          if (cmd.origin !== network.target || cmd.input.destination !== from) unavailable("forbidden");
          if (image) {
            const grant = z.strictObject({ command: z.string(), id: z.string(), digest: z.string() }).parse(open(local, image));
            if (grant.command !== hash(cmd) || cmd.input.mode !== "apply") unavailable("forbidden");
            const bytes = await inTransaction(pool, async sql => {
              await identity(sql, { email: cmd.actor });
              const result = await sql.query<{ bytes: Buffer }>(
                "SELECT bytes FROM ordering_menu_images WHERE store_id=$1 AND id=$2 AND encode(sha256(bytes),'hex')=$3",
                [cmd.store, grant.id, grant.digest]);
              if (result.rowCount !== 1) unavailable("revision_conflict");
              return result.rows[0].bytes.toString("base64");
            });
            return seal(network.key, { challenge: hash(raw), data: bytes });
          }
          const data = await inTransaction(pool, sql => extract(sql, cmd));
          const grants = cmd.input.mode === "apply" ? data.media.map(({ id, digest }) =>
            seal(network.key, { command: hash(cmd), id, digest })) : [];
          return seal(network.key, { challenge: hash(raw), data: { ...data, grants } });
        }
        const cmd = validate(network, raw);
        if (cmd.origin !== from) unavailable("forbidden");
        return seal(network.key, { challenge: hash(cmd), result: await deliver(cmd, envelopeSchema.parse(envelope)) });
      } catch (error) {
        if (definitive(error)) return seal(network.key, { challenge: hash(raw), conflict: true });
        throw error;
      }
    }
  };
}
