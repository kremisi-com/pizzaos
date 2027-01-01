import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { canonicalEntityDocument } from "../persistence";
import type { JsonDocument } from "../persistence";
import type { SnapshotEntity } from "../ordering-snapshot-conversion";
import { decodeCanonicalSnapshot, encodeCanonicalSnapshot, storageError } from "./records";
import { rebuildProjections } from "./projections";

export interface OrderingStorageConversionOptions { apply: boolean; environment: "test"; expectedSourceHash?: string; }
export interface OrderingStorageConversionReport { applied: boolean; sourceHash: string; restoredHash: string; matches: boolean; counts: Record<string, number>; }
export const sourceFingerprint = (value: unknown) => createHash("sha256").update(canonicalEntityDocument(value)).digest("hex");
const emptySnapshot = () => ({ stores: {}, orders: {}, idempotency: {}, memberships: [], events: [], cursor: 0 });
export interface ControlRow { mode: "snapshot" | "converted" | "entities"; source_hash: string | null; restored_hash: string | null; writes_paused: boolean; rollback_open: boolean; }
export async function rollbackQuietly(connection: PoolClient) { try { await connection.query("ROLLBACK"); } catch { /* Preserve the original operational failure. */ } }
export interface CanonicalRow { namespace: string; id: string; version: string | number; document: JsonDocument; store_id: string | null; customer_id: string | null; order_id: string | null; group_id: string | null; }
export function canonicalRow(row: CanonicalRow): SnapshotEntity & { version: number } {
  return { ref: { namespace: row.namespace, id: row.id }, version: Number(row.version), document: row.document,
    dimensions: { ...(row.store_id === null ? {} : { storeId: row.store_id }), ...(row.customer_id === null ? {} : { customerId: row.customer_id }), ...(row.order_id === null ? {} : { orderId: row.order_id }), ...(row.group_id === null ? {} : { groupId: row.group_id }) } };
}
export async function isOrderingTestDatabase(connection: Pick<PoolClient, "query">): Promise<boolean> {
  const name = (await connection.query<{ name: string }>("SELECT current_database() AS name")).rows[0]?.name;
  return name === "pizzaos_individual_test" || name === "pizzaos_test";
}
export async function guardOrderingDatabase(connection: PoolClient, environment: unknown) {
  if (environment !== "test") throw storageError("invalid_storage_environment", "La conversione richiede l'ambiente test.");
  if (!await isOrderingTestDatabase(connection)) throw storageError("invalid_storage_environment", "Database di test esplicito obbligatorio.");
}
export async function insertCanonicalRecords(connection: PoolClient, records: readonly SnapshotEntity[]) {
  if (!records.length) return;
  await connection.query(`INSERT INTO ordering_entity_records(namespace,id,version,document,store_id,customer_id,order_id,group_id)
    SELECT ref->>'namespace',ref->>'id',1,document,dimensions->>'storeId',dimensions->>'customerId',dimensions->>'orderId',dimensions->>'groupId'
    FROM jsonb_to_recordset($1::jsonb) AS entity(ref jsonb,document jsonb,dimensions jsonb)`, [JSON.stringify(records)]);
}
export async function currentSnapshot(connection: PoolClient): Promise<JsonDocument> {
  return (await connection.query<{ snapshot: JsonDocument }>("SELECT snapshot FROM individual_ordering_state WHERE id=1")).rows[0]?.snapshot ?? emptySnapshot();
}
export async function convertOrderingStorage(pool: Pool, options: OrderingStorageConversionOptions): Promise<OrderingStorageConversionReport> {
  const connection = await pool.connect();
  try {
    await guardOrderingDatabase(connection, options.environment);
    await connection.query(options.apply ? "BEGIN ISOLATION LEVEL READ COMMITTED" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    if (options.apply) await connection.query("LOCK TABLE individual_ordering_state IN SHARE ROW EXCLUSIVE MODE");
    const control = (await connection.query<ControlRow>(`SELECT mode,source_hash,restored_hash FROM ordering_storage_control WHERE id=1${options.apply ? " FOR UPDATE" : ""}`)).rows[0];
    if (!control || control.mode === "entities") throw storageError("storage_conversion_conflict", "Lo storage attivo non può essere riconvertito dalla copia precedente.");
    const snapshot = await currentSnapshot(connection);
    const records = encodeCanonicalSnapshot(snapshot); const restored = decodeCanonicalSnapshot(records);
    const sourceHash = sourceFingerprint(snapshot); const restoredHash = sourceFingerprint(restored); const matches = sourceHash === restoredHash;
    if (!matches) throw storageError("storage_conversion_conflict", "Il confronto completo della conversione non coincide.");
    const counts: Record<string, number> = Object.create(null) as Record<string, number>;
    for (const entity of records) counts[entity.ref.namespace] = (counts[entity.ref.namespace] ?? 0) + 1;
    if (options.apply) {
      if (options.expectedSourceHash !== sourceHash) throw storageError("storage_conversion_conflict", "La fonte è cambiata dopo l'anteprima.");
      await connection.query("DELETE FROM ordering_entity_records");
      await insertCanonicalRecords(connection, records);
      await rebuildProjections(connection, restored);
      await connection.query("DELETE FROM ordering_entity_write_receipts");
      await connection.query("UPDATE ordering_storage_control SET mode='converted',source_hash=$1,restored_hash=$2,counts=$3::jsonb,rollback_open=false WHERE id=1", [sourceHash, restoredHash, JSON.stringify(counts)]);
    }
    await connection.query(options.apply ? "COMMIT" : "ROLLBACK");
    return { applied: options.apply, sourceHash, restoredHash, matches, counts };
  } catch (error) { await rollbackQuietly(connection); throw error; }
  finally { connection.release(); }
}

export async function activateOrderingEntityStorage(pool: Pool, options: { environment: "test"; expectedSourceHash: string; writersStopped: true; keepWritesPaused?: true }): Promise<{ mode: "entities"; activated: boolean; sourceHash: string; writesPaused: boolean }> {
  const connection = await pool.connect();
  try {
    await guardOrderingDatabase(connection, options.environment);
    if (options.writersStopped !== true) throw storageError("storage_conversion_conflict", "Fermare i writer prima dell'attivazione.");
    await connection.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await connection.query("LOCK TABLE individual_ordering_state IN SHARE ROW EXCLUSIVE MODE");
    const control = (await connection.query<ControlRow>("SELECT mode,source_hash,restored_hash,writes_paused,rollback_open FROM ordering_storage_control WHERE id=1 FOR UPDATE")).rows[0];
    if (!control || control.source_hash !== options.expectedSourceHash || control.restored_hash !== control.source_hash) throw storageError("storage_conversion_conflict", "Conversione verificata obbligatoria prima dell'attivazione.");
    const currentHash = sourceFingerprint(await currentSnapshot(connection));
    if (currentHash !== control.source_hash) throw storageError("storage_conversion_conflict", "La fonte è cambiata dopo la conversione.");
    if (control.mode === "entities") { await connection.query("COMMIT"); return { mode: "entities", activated: false, sourceHash: control.source_hash, writesPaused: control.writes_paused }; }
    if (control.mode !== "converted") throw storageError("storage_conversion_conflict");
    const records = (await connection.query<CanonicalRow>("SELECT * FROM ordering_entity_records ORDER BY namespace,id")).rows.map(canonicalRow);
    if (sourceFingerprint(decodeCanonicalSnapshot(records)) !== control.source_hash) throw storageError("storage_conversion_conflict", "I record convertiti non coincidono con la fonte.");
    await connection.query("UPDATE ordering_storage_control SET mode='entities',writes_paused=$1,rollback_open=true WHERE id=1", [options.keepWritesPaused === true]);
    await connection.query("COMMIT");
    return { mode: "entities", activated: true, sourceHash: control.source_hash, writesPaused: options.keepWritesPaused === true };
  } catch (error) { await rollbackQuietly(connection); throw error; }
  finally { connection.release(); }
}
