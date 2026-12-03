import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import type { OrderingState } from "../src/ordering-contract";
import { projectRealtimeChanges } from "../src/realtime/repository";

// One-off sandbox data maintenance. Preview by default; no schema or commercial changes.
async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL obbligatoria.");
  const [from, to, mode] = process.argv.slice(2);
  if (!from || !to || from === to || !/^[a-z]+-\d{8}-$/.test(from) || !/^[a-z]+-\d{8}-$/.test(to)
    || (mode !== undefined && mode !== "--apply")) throw new Error("Uso: rename-catalog-prefix.ts prefisso-precedente prefisso-nuovo [--apply]");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout = '5s'");
    const schema = await connection.query("SELECT to_regclass('public.ordering_storage_control') AS control");
    // This maintenance is for the deployed snapshot writer, never an entity writer.
    if (schema.rows[0].control) throw new Error("Verificare il writer attivo prima di applicare questa manutenzione snapshot.");
    const result = await connection.query<{ snapshot: OrderingState }>("SELECT snapshot FROM individual_ordering_state WHERE id=1 FOR UPDATE");
    assert.equal(result.rowCount, 1);
    const before = result.rows[0].snapshot;
    const original = JSON.stringify(before);
    assert(!original.includes(to), "Prefisso destinazione già presente: controllare le collisioni.");
    const occurrences = original.split(from).length - 1;
    assert(occurrences > 0, "Nessun riferimento da rinominare.");
    const renamed = original.split(from).join(to);
    const after: OrderingState = JSON.parse(renamed);
    // Proves the transform is reversible and every unrelated value is unchanged.
    assert.deepEqual(JSON.parse(JSON.stringify(after).split(to).join(from)), before);
    const affectedStores = Object.entries(before.stores).filter(([, store]) => JSON.stringify(store).includes(from)).map(([id]) => id);
    for (const [id, workspace] of Object.entries(after.menuDrafts ?? {})) {
      if (JSON.stringify(before.menuDrafts?.[id]).includes(from)) workspace.revision++;
    }
    const images = await connection.query("SELECT count(*)::int AS count FROM ordering_menu_images WHERE id LIKE $1", [`%${from}%`]);
    assert.equal(images.rows[0].count, 0, "Le immagini richiedono una migrazione separata.");
    await connection.query("UPDATE individual_ordering_state SET snapshot=$1, updated_at=now() WHERE id=1", [JSON.stringify(after)]);
    await projectRealtimeChanges(connection, { before, after });
    const verified = await connection.query<{ snapshot: OrderingState }>("SELECT snapshot FROM individual_ordering_state WHERE id=1");
    assert.deepEqual(verified.rows[0].snapshot, after);
    assert(!JSON.stringify(verified.rows[0].snapshot).includes(from));
    const report = { applied: mode === "--apply", occurrences, affectedStores,
      sourceHash: createHash("sha256").update(original).digest("hex"),
      workspaceRevisions: Object.fromEntries(affectedStores.map(id => [id, after.menuDrafts?.[id]?.revision])) };
    await connection.query(mode === "--apply" ? "COMMIT" : "ROLLBACK");
    console.log(JSON.stringify(report));
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally { connection.release(); await pool.end(); }
}
void main();
