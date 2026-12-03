import type { Pool, PoolClient } from "pg";
import { decodeCanonicalSnapshot, storageError } from "./records";
import { canonicalRow, currentSnapshot, guardOrderingDatabase, sourceFingerprint, type CanonicalRow } from "./conversion";
interface Control { mode: "snapshot" | "converted" | "entities"; source_hash: string | null; restored_hash: string | null; writes_paused: boolean; rollback_open: boolean; }
async function beginControl(connection: PoolClient, environment: unknown): Promise<Control> {
  await guardOrderingDatabase(connection, environment);
  await connection.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  // This order also works with a legacy transaction already holding a source row.
  // Canonical writers acquire only a shared control-row lock; they drain before
  // this exclusive maintenance lock is granted.
  await connection.query("LOCK TABLE individual_ordering_state IN SHARE ROW EXCLUSIVE MODE");
  const control = (await connection.query<Control>("SELECT * FROM ordering_storage_control WHERE id=1 FOR UPDATE")).rows[0];
  if (!control) throw storageError("storage_conversion_conflict");
  return control;
}
async function rollbackQuietly(connection: PoolClient) { try { await connection.query("ROLLBACK"); } catch { /* Preserve the original operational failure. */ } }
export async function pauseOrderingStorageWrites(pool: Pool, options: { environment: "test" }): Promise<{ mode: "snapshot" | "converted" | "entities"; paused: true }> {
  const connection = await pool.connect();
  try {
    const control = await beginControl(connection, options.environment);
    await connection.query("UPDATE ordering_storage_control SET writes_paused=true WHERE id=1");
    await connection.query("COMMIT");
    return { mode: control.mode, paused: true };
  } catch (error) { await rollbackQuietly(connection); throw error; } finally { connection.release(); }
}
export async function resumeOrderingStorageWrites(pool: Pool, options: { environment: "test"; expectedSourceHash: string }): Promise<{ mode: "snapshot" | "converted" | "entities"; paused: false }> {
  const connection = await pool.connect();
  try {
    const control = await beginControl(connection, options.environment);
    const currentHash = sourceFingerprint(await currentSnapshot(connection));
    if (options.expectedSourceHash !== currentHash || control.source_hash !== null && control.source_hash !== options.expectedSourceHash) throw storageError("storage_conversion_conflict", "La fonte non coincide con quella attesa.");
    await connection.query("UPDATE ordering_storage_control SET writes_paused=false,rollback_open=false WHERE id=1");
    await connection.query("DELETE FROM ordering_entity_write_receipts");
    await connection.query("COMMIT");
    return { mode: control.mode, paused: false };
  } catch (error) { await rollbackQuietly(connection); throw error; } finally { connection.release(); }
}
export async function rollbackOrderingEntityActivation(pool: Pool, options: { environment: "test"; expectedSourceHash: string; writersStopped: true }): Promise<{ mode: "converted"; paused: true; rolledBack: boolean; sourceHash: string }> {
  const connection = await pool.connect();
  try {
    if (options.writersStopped !== true) throw storageError("storage_conversion_conflict", "Fermare i writer prima del recupero.");
    const control = await beginControl(connection, options.environment);
    if (!control.writes_paused || !control.rollback_open || control.mode === "snapshot" || control.source_hash !== options.expectedSourceHash || control.restored_hash !== options.expectedSourceHash) throw storageError("storage_conversion_conflict", "La finestra di recupero non è disponibile.");
    await connection.query("LOCK TABLE ordering_entity_records IN SHARE MODE");
    if ((await connection.query("SELECT id FROM ordering_entity_write_receipts LIMIT 1")).rowCount) throw storageError("storage_conversion_conflict", "Sono già avvenute modifiche canoniche: recupero in avanti obbligatorio.");
    const currentHash = sourceFingerprint(await currentSnapshot(connection));
    if (currentHash !== options.expectedSourceHash) throw storageError("storage_conversion_conflict");
    const records = (await connection.query<CanonicalRow>("SELECT * FROM ordering_entity_records ORDER BY namespace,id")).rows.map(canonicalRow);
    let restoredHash: string;
    try { restoredHash = sourceFingerprint(decodeCanonicalSnapshot(records)); }
    catch { throw storageError("storage_conversion_conflict", "I record canonici non coincidono più con la conversione."); }
    if (restoredHash !== currentHash || records.some(record => record.version !== 1)) throw storageError("storage_conversion_conflict", "I record canonici sono già stati modificati.");
    await connection.query("UPDATE ordering_storage_control SET mode='converted' WHERE id=1");
    await connection.query("COMMIT");
    return { mode: "converted", paused: true, rolledBack: control.mode === "entities", sourceHash: currentHash };
  } catch (error) { await rollbackQuietly(connection); throw error; } finally { connection.release(); }
}
