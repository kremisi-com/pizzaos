import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { RestaurantRegistrationInput } from "@pizzaos/domain";
import { installTransferredStore } from "../entity-ordering-repository";
import { validMenuImage } from "../menu-images";
import { hash } from "../store-duplication";
import { registrationDetails, trialLocation } from "./commercial";
import type { TransferAdapter, TransferCommit } from "./demo-transfer";
import { inTransaction } from "./repository";
import { digest, identity, mediaBatchSize, readSandbox, release, unavailable,
  type DemoExport, type TransferChannel, type TransferTrust } from "./transfer-source";
import { productionTransferAdapter } from "./transfer-transaction";

interface Destination {
  ownerId: string;
  ownerEmail: string;
  details: RestaurantRegistrationInput;
}

export async function installImages(sql: PoolClient, storeId: string, batch: NonNullable<TransferCommit["copy"]>["media"],
  media: DemoExport["media"]) {
  const sources = new Map(media.map(image => [image.id, image]));
  if (sources.size !== media.length || sources.size !== batch.length) unavailable("revision_conflict");
  const mediaIds: string[] = [];
  for (const { sourceId, targetId } of batch) {
    const source = sources.get(sourceId);
    if (!source?.bytes) unavailable("revision_conflict");
    const bytes = Buffer.from(source.bytes, "base64");
    if (digest(bytes) !== source.digest || !await validMenuImage({ type: source.type, bytes })) unavailable("revision_conflict");
    const saved = await sql.query<{ id: string }>(
      "INSERT INTO ordering_menu_images(store_id,id,type,bytes) VALUES($1,$2,$3,$4) RETURNING id",
      [storeId, targetId, source.type, bytes]);
    mediaIds.push(saved.rows[0].id);
  }
  return mediaIds;
}

// Only server-side bindings. No connection to the source database, provider
// client, incoming session or browser-supplied identity can enter the adapter.
export function commercialTransferAdapter(pool: Pool, trust: TransferTrust, channel: TransferChannel,
  destinations: ReadonlyMap<string, Destination>): TransferAdapter {
  async function operator(sql: PoolClient, id: string) {
    if (trust.target !== "production") unavailable();
    const actor = await identity(sql, { id });
    if (!trust.superadminEmails.has(actor.email)) unavailable("forbidden");
    return actor;
  }

  const directory: TransferAdapter["directory"] = actorId => inTransaction(pool, async sql => {
    const actor = await operator(sql, actorId);
    const result = await readSandbox(trust, channel, actor.email, { kind: "directory", ids: [...destinations.keys()] });
    if (result.kind !== "directory") unavailable();
    const rows = await sql.query<{ demo_id: string }>(
      "SELECT demo_id FROM pizzaos_demo_transfer_receipts WHERE demo_id=ANY($1::text[])", [result.entries.map(item => item.id)]);
    if (!trust.superadminEmails.has(actor.email)) unavailable("forbidden");
    const linked = new Set(rows.rows.map(row => row.demo_id));
    return result.entries.map(({ id, name }) => {
      if (!destinations.has(id)) unavailable("forbidden");
      return { environment: "sandbox", id, name, linked: linked.has(id) };
    });
  });

  return { directory, async transact(actorId, demoId, requestId, statusOnly, decide, options) {
    // These values live for exactly one transaction, including concurrent requests.
    let pinned: { destination: Destination; revision: string; actor: string } | undefined;

    async function read(actor: string, imageIds: string[] = []) {
      const current = destinations.get(demoId);
      if (!current || !options || !trust.superadminEmails.has(actor)) unavailable("forbidden");
      const destination = structuredClone(current);
      const sha = release(trust, "production");
      const result = await readSandbox(trust, channel, actor, { kind: "snapshot", demo: demoId, options, imageIds });
      if (result.kind !== "snapshot" || result.source.sourceId !== demoId || result.email !== destination.ownerEmail
        || trialLocation(result.address) !== trialLocation(destination.details.address)
        || hash(destinations.get(demoId) ?? null) !== hash(destination) || !trust.superadminEmails.has(actor)) {
        unavailable("revision_conflict");
      }
      const manifest = result.media.map(({ id, type, digest }) => ({ id, type, digest }));
      const revision = hash([sha, actor, destination, result.authorization, result.address, result.source, manifest]);
      if (pinned && pinned.revision !== revision) unavailable("revision_conflict");
      return { destination, revision, actor, result };
    }

    return productionTransferAdapter(pool, {
      directory,
      async lockContext(sql) {
        const actor = await operator(sql, actorId);
        const destination = structuredClone(destinations.get(demoId));
        if (!destination) unavailable("forbidden");
        const owner = await identity(sql, { id: destination.ownerId });
        if (owner.email !== destination.ownerEmail) unavailable("forbidden");
        const previous = await sql.query<{ document: Omit<TransferCommit, "copy"> }>(
          "SELECT document FROM pizzaos_demo_transfer_receipts WHERE demo_id=$1 OR request_id=$2", [demoId, requestId]);
        if (previous.rows.length > 1) unavailable("revision_conflict");
        if (!trust.superadminEmails.has(actor.email) || hash(destinations.get(demoId) ?? null) !== hash(destination)) {
          unavailable("forbidden");
        }
        const context = { sourceTarget: "sandbox", destinationTarget: trust.target, commercialDemo: true,
          authorizedActor: actor.id, owner, demoId, receipt: previous.rows[0]?.document };
        if (statusOnly || context.receipt) return { ...context, recovery: true };
        const value = await read(actor.email);
        if (value.destination.ownerId !== owner.id || value.destination.ownerEmail !== owner.email) unavailable("forbidden");
        pinned = value;
        return { ...context, t024Verified: true, source: value.result.source, address: value.result.address,
          ambiguous: false, mediaRevision: value.revision };
      },
      async install(sql, copy, ownerId, location) {
        if (!pinned || ownerId !== pinned.destination.ownerId) unavailable();
        const { destination } = pinned;
        const details = registrationDetails(destination.details);
        if (details.restaurantName !== copy.target.name || trialLocation(details.address) !== location) unavailable("revision_conflict");
        const reserved = await sql.query(`INSERT INTO pizzaos_restaurant_onboarding
          (id,owner_id,owner_email,details,store_id,trial_location,provisioned,transferred)
          VALUES($1,$2,$3,$4,$5,$6,true,true) ON CONFLICT DO NOTHING`,
          [randomUUID(), ownerId, destination.ownerEmail, details, copy.target.id, location]);
        if (reserved.rowCount !== 1) unavailable("revision_conflict");
        await installTransferredStore(sql, copy, destination.ownerEmail);
        const mediaIds: string[] = [];
        for (let i = 0; i < copy.media.length; i += mediaBatchSize) {
          const batch = copy.media.slice(i, i + mediaBatchSize);
          const { result } = await read(pinned.actor, batch.map(item => item.sourceId));
          const images = result.media.filter(image => image.bytes !== undefined);
          mediaIds.push(...await installImages(sql, copy.target.id, batch, images));
        }
        return { mediaIds };
      },
      async record(sql, receipt) {
        if (!pinned) unavailable();
        await sql.query("INSERT INTO pizzaos_demo_transfer_receipts(demo_id,request_id,document) VALUES($1,$2,$3)",
          [demoId, receipt.requestId, receipt]);
      },
      async revalidate() {
        if (!pinned) unavailable();
        // Recheck both grants after waiting on location or receipt locks,
        // before exposing a preview or committing any changes.
        await read(pinned.actor);
      }
    }).transact(actorId, demoId, requestId, statusOnly, decide, options);
  } };
}
