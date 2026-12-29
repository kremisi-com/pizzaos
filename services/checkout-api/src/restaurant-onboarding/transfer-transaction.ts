import type { Pool, PoolClient } from "pg";
import { OrderingError } from "../ordering-error";
import { trialLocation } from "./commercial";
import type { TransferAdapter, TransferCommit, TransferContext, TransferRead } from "./demo-transfer";
import { inTransaction } from "./repository";

// Implemented only by the isolated destination. The source certificate pins a
// revision and its scoped media. No source connection is accepted here.
export interface TransferStorage {
  directory: TransferAdapter["directory"];
  lockContext(sql: PoolClient, actorId: string, demoId: string, requestId: string | null):
    Promise<Omit<TransferContext, "registrations"> | Extract<TransferRead, { recovery: true }>>;
  install(sql: PoolClient, copy: NonNullable<TransferCommit["copy"]>, ownerId: string, location: string):
    Promise<{ mediaIds: string[] }>;
  record(sql: PoolClient, receipt: Omit<TransferCommit, "copy">): Promise<void>;
  revalidate(): Promise<void>;
}

export function productionTransferAdapter(pool: Pool, storage: TransferStorage): TransferAdapter {
  return {
    directory: actor => storage.directory(actor),
    transact: (actor, demo, request, statusOnly, decide) => inTransaction(pool, async sql => {
      async function lock(key: string) {
        await sql.query("SELECT pg_advisory_xact_lock(hashtext($1))", [key]);
      }
      await lock("transfer-demo:" + demo);
      if (request) await lock("transfer-request:" + request);
      const context = await storage.lockContext(sql, actor, demo, request);
      if ("recovery" in context) return decide(context).response;
      if (statusOnly || context.receipt) return decide({ ...context, registrations: [] }).response;
      const location = trialLocation(context.address);
      await lock("trial:" + location);
      const legacy = await sql.query<{ store_id: string; address: string }>(
        "SELECT store_id, details->>'address' AS address FROM pizzaos_restaurant_onboarding WHERE trial_location IS NULL");
      const candidates = legacy.rows.filter(row => row.address && trialLocation(row.address) === location).map(row => row.store_id);
      const rows = await sql.query<{
        provisioned: boolean; store_id: string; owner_id: string; name: string; address: string; trial_location: string | null; revision: string;
      }>(`SELECT provisioned, store_id, owner_id, details->>'restaurantName' AS name, details->>'address' AS address,
        trial_location, xmin::text AS revision FROM pizzaos_restaurant_onboarding
        WHERE trial_location=$1 OR store_id=ANY($2::text[]) ORDER BY store_id FOR UPDATE`, [location, candidates]);
      const registrations = rows.rows.map(row => ({
        provisioned: row.provisioned, storeId: row.store_id, ownerId: row.owner_id, name: row.name,
        location: row.trial_location ?? trialLocation(row.address), revision: row.revision
      }));
      const { response, commit } = decide({ ...context, registrations });
      if (!commit) {
        await storage.revalidate();
        return response;
      }
      const { copy, ...receipt } = commit;
      if (copy) {
        const { mediaIds } = await storage.install(sql, copy, receipt.ownerId, location);
        const installed = new Set(mediaIds);
        const reserved = await sql.query(`SELECT 1 FROM pizzaos_restaurant_onboarding
          WHERE trial_location=$1 AND store_id=$2 AND owner_id=$3 AND provisioned`, [location, receipt.result.storeId, receipt.ownerId]);
        if (reserved.rowCount !== 1 || installed.size !== copy.media.length
          || copy.media.some(item => !installed.has(item.targetId))) {
          throw new OrderingError("revision_conflict", "Trasferimento non disponibile");
        }
      }
      await storage.record(sql, receipt);
      await storage.revalidate();
      return response;
    })
  };
}
