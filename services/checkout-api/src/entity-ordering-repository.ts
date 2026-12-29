import { OrderingError } from "./ordering-error";
import type { Pool, PoolClient } from "pg";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import type { OrderingContext, OrderingSelection } from "./ordering-selection";
import { orderingSelectionError } from "./ordering-selection";
import { orderingCommercialRevision } from "./ordering-scope";
import type { OrderingRepositoryHooks } from "./postgres-repository";
import { materializeOrdering } from "./entity-ordering-storage/materialize";
import { acquireOrderingResources, orderingResources, recoversOrderingRequest, resourcesCover, selectionIsValid } from "./entity-ordering-storage/resources";
import { applyOrderingWrite, publishOrderingEmailRevisions, publishOrderingEmailSequences } from "./entity-ordering-storage/write-plan";
import { readCanonicalMaintenanceState } from "./entity-ordering-storage/maintenance";
import { refreshOrderingQueueContext } from "./entity-ordering-storage/queue-state";
import { timedOrderingSql } from "./entity-ordering-storage/sql";
import { cloneOrderingValue } from "./entity-ordering-storage/diagnostics";
import { projectRealtimeChanges } from "./realtime/repository";
import { PRICE_HISTORY_MS } from "./cart-prices";
export { entityOrderingSchemaSql } from "./entity-ordering-storage/schema";
export { configureOrderingApplicationRole } from "./entity-ordering-storage/permissions";
export { convertOrderingStorage, activateOrderingEntityStorage, isOrderingTestDatabase } from "./entity-ordering-storage/conversion";
export type { OrderingStorageConversionOptions, OrderingStorageConversionReport } from "./entity-ordering-storage/conversion";
export { pauseOrderingStorageWrites, resumeOrderingStorageWrites, rollbackOrderingEntityActivation } from "./entity-ordering-storage/control";

/** Scoped read on the caller's repeatable-read Sandbox transaction. */
export async function readStoreForTransfer(connection: PoolClient, storeId: string) {
  const active = await connection.query("SELECT 1 FROM ordering_storage_control WHERE id=1 AND mode='entities'");
  if (!active.rowCount) throw orderingSelectionError();
  const { state } = await materializeOrdering(connection, { kind: "store", operation: "duplicate", storeId }, {}, "read");
  return state;
}

/** Insert only, inside the transaction that owns registration, images and receipt. */
export async function installTransferredStore(connection: PoolClient, copy: ReturnType<typeof import("./store-duplication").projectCopy>,
  owner: string | { key: string; fingerprint: string }) {
  const control = await connection.query<{ rollback_open: boolean }>(
    "SELECT rollback_open FROM ordering_storage_control WHERE id=1 AND mode='entities' AND NOT writes_paused FOR SHARE");
  if (!control.rowCount) throw orderingSelectionError();
  const storeId = copy.target.id;
  const selection = { kind: "store", operation: "duplicate", storeId,
    ...(typeof owner !== "string" && { requests: [{ collection: "storeCopyReceipts" as const, key: owner.key }] }) } as const;
  const preliminary = await materializeOrdering(connection, selection, {}, "planning");
  // A transfer, unlike local duplication, also provisions a fresh operator.
  const resources = orderingResources(preliminary);
  const access = resources.find(item => item.ref.namespace === "ordering-access" && item.ref.id === storeId);
  if (!access) throw orderingSelectionError();
  access.mode = "exclusive";
  await acquireOrderingResources(connection, resources);
  const current = await materializeOrdering(connection, selection);
  if (!resourcesCover(resources, orderingResources(current)) || current.records.size ||
    (await connection.query("SELECT 1 FROM ordering_entity_records WHERE store_id=$1 LIMIT 1", [storeId])).rowCount) {
    throw orderingSelectionError();
  }
  const after: import("./store-promotions/state").OfferOrderingState = {
    ...current.state, stores: { [storeId]: copy.target }, memberships: typeof owner === "string" ? [{ storeId, email: owner }] : [],
    ...(typeof owner !== "string" && { storeCopyReceipts: {
      [owner.key]: { fingerprint: owner.fingerprint, storeId, name: copy.target.name }
    } }),
    ...(copy.offers ? { storeOffers: { [storeId]: copy.offers } } : {})
  };
  Object.defineProperty(after, "__context", { value: current.context, enumerable: false });
  await applyOrderingWrite(connection, current, current.state, after, resources, {});
  await projectRealtimeChanges(connection, { before: current.state, after });
  if (control.rows[0].rollback_open) await connection.query("INSERT INTO ordering_entity_write_receipts DEFAULT VALUES");
}

/** The only full-state reader is explicitly administrative, never used by traffic. */
export async function readOrderingMaintenanceState(connection: PoolClient): Promise<OrderingState> { return readCanonicalMaintenanceState(connection); }
export async function lockOrderingMaintenance(connection: PoolClient): Promise<void> { await connection.query("LOCK TABLE ordering_entity_records IN SHARE MODE"); }

/** Explicit selections only. Does not create schema, activate, or fall back to the snapshot. */
export function createEntityOrderingRepository(pool: Pool, hooks: OrderingRepositoryHooks = {}): OrderingRepository {
  async function run<T>(write: boolean, work: (state: OrderingState, context?: OrderingContext) => T | Promise<T>, selection?: OrderingSelection): Promise<T> {
    selectionIsValid(selection);
    const started = performance.now(); let phaseStarted = started;
    const phase = (name: string) => {
      const current = performance.now();
      try { hooks.observePhase?.(name, current - phaseStarted); } catch { /* Diagnostics cannot change the transaction outcome. */ }
      phaseStarted = current;
    };
    const connection = await pool.connect(); let discard = false; let connectionFailure: Error | undefined;
    const sql = timedOrderingSql(connection, hooks);
    const onError = (error: Error) => { connectionFailure ??= error; discard = true; };
    connection.on("error", onError);
    try {
      phase("poolAcquire");
      await connection.query(write ? "BEGIN ISOLATION LEVEL READ COMMITTED" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await connection.query("SET LOCAL transaction_timeout='10s'");
      let active: boolean; let rollbackOpen = false;
      try {
        const control = (await connection.query<{ mode: string; writes_paused: boolean; rollback_open: boolean }>(`SELECT mode,writes_paused,rollback_open FROM ordering_storage_control WHERE id=1${write ? " FOR SHARE" : ""}`)).rows[0];
        active = control?.mode === "entities" && (!write || !control.writes_paused); rollbackOpen = control?.rollback_open === true;
      }
      catch (error) { if (error !== null && typeof error === "object" && "code" in error && error.code === "42P01") throw orderingSelectionError(); throw error; }
      if (!active) throw orderingSelectionError();
      phase("begin");
      const preliminary = await materializeOrdering(sql, selection, hooks, write ? "planning" : "read");
      phase("preflight");
      const resources = write ? orderingResources(preliminary) : [];
      phase("resourcePlanning");
      if (write) await acquireOrderingResources(sql, resources);
      phase("resources");
      const materialized = write ? await materializeOrdering(sql, selection, hooks) : preliminary;
      phase("materialization");
      if (write && !resourcesCover(resources, orderingResources(materialized))) throw orderingSelectionError();
      if (write && selection.plan && !recoversOrderingRequest(materialized)) {
        const storeId = "storeId" in selection && selection.storeId ? selection.storeId : Object.keys(materialized.state.stores)[0];
        const store = materialized.state.stores[storeId];
        if (!store || orderingCommercialRevision(store, selection.plan.priceProtected) !== selection.plan.configurationRevision) throw Object.assign(new Error("Il catalogo è cambiato: verifica nuovamente il carrello."), { code: "price_changed", statusCode: 409 });
      }
      const before = write ? cloneOrderingValue({ ...materialized.state }, hooks) : materialized.state;
      await hooks.enrichContext?.(connection, materialized.state, materialized.context, write);
      if (write) Object.defineProperty(before, "__context", { value: cloneOrderingValue(materialized.context, hooks), enumerable: false });
      const result = cloneOrderingValue(await work(materialized.state, materialized.context), hooks);
      phase("domainCallbackAndDecorators");
      if (connectionFailure) throw connectionFailure;
      if (write) {
        // The callback no longer owns the draft once it returns. Persist and
        // project one detached result even if the caller retained a reference.
        const after = cloneOrderingValue({ ...materialized.state }, hooks);
        const afterContext = cloneOrderingValue(materialized.context, hooks);
        Object.defineProperty(after, "__context", { value: afterContext, enumerable: false });
        if (selection.kind === "store" && selection.operation === "duplicate" && afterContext.storeCopyImages?.length) {
          const images = afterContext.storeCopyImages;
          const copied = await connection.query(`INSERT INTO ordering_menu_images (store_id,id,type,bytes)
            SELECT $2, mapping.target, image.type, image.bytes
            FROM unnest($3::text[], $4::text[]) AS mapping(source,target)
            JOIN ordering_menu_images image ON image.store_id=$1 AND image.id=mapping.source`,
          [selection.sourceStoreId, selection.storeId, images.map(image => image.sourceId), images.map(image => image.targetId)]);
          if (copied.rowCount !== images.length) throw new OrderingError("revision_conflict", "Immagini mancanti. Verifica la sede originale.");
        }
        const committed = { ...materialized, state: after, context: afterContext };
        const plan = await applyOrderingWrite(sql, committed, before, after, resources, hooks);
        if (selection.kind === "pricing" && selection.operation === "cart-prices" && plan.changes.some(change => change.after?.ref.namespace === "ordering-cartPriceWindows")) {
          const cutoff = (selection.at ? Date.parse(selection.at) : Date.now()) - PRICE_HISTORY_MS;
          await sql.query(`WITH expired AS (
            SELECT id FROM ordering_entity_records
            WHERE namespace='ordering-cartPriceWindows' AND store_id=$1 AND (document->'value'->>'expiresAt')::bigint < $2
            ORDER BY id LIMIT 16 FOR UPDATE SKIP LOCKED
          )
          DELETE FROM ordering_entity_records WHERE namespace='ordering-cartPriceWindows' AND id IN (SELECT id FROM expired)`, [selection.storeId, cutoff]);
        }
        if (plan.changes.length) await refreshOrderingQueueContext(sql, after, afterContext, hooks);
        phase("entityWritesAndProjections");
        if ((plan.changes.length || selection.kind === "customer-of-month") && hooks.beforeCommit) {
          await hooks.beforeCommit(connection, { before, after, now: selection.at ? new Date(selection.at) : new Date() });
        }
        phase("beforeCommitHooks");
        if (plan.changes.length) await publishOrderingEmailSequences(sql, plan, after, hooks);
        if (plan.changes.length) await publishOrderingEmailRevisions(sql, before, after, hooks);
        if (plan.changes.length && rollbackOpen) await connection.query("INSERT INTO ordering_entity_write_receipts DEFAULT VALUES");
        phase("publicationSql");
      }
      if (connectionFailure) throw connectionFailure;
      await connection.query("COMMIT"); phase("commitSql");
      return result;
    } catch (error) { try { await connection.query("ROLLBACK"); } catch { discard = true; } throw error; }
    finally {
      connection.release(discard); if (!discard) connection.removeListener("error", onError);
      try { hooks.observePhase?.("total", performance.now() - started); } catch { /* Diagnostics cannot change persistence. */ }
    }
  }
  return { read: (work, selection) => run(false, work, selection), transact: (work, selection) => run(true, work, selection) };
}
