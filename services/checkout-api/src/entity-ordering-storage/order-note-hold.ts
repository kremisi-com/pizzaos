import type { Pool } from "pg";

export type HoldRequest = { storeId: string; orderId: string } & (
  { action: "read" | "hold" } | { action: "release"; expectedHeldAt: string }
);

// Technical procedure only. The runtime has SELECT but cannot mutate holds.
export async function orderNoteHold(pool: Pool, request: HoldRequest) {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout='3s'");
    const control = await connection.query(`SELECT 1 FROM ordering_storage_control
      WHERE id=1 AND mode='entities' AND NOT writes_paused FOR UPDATE`);
    if (!control.rowCount) throw new Error("Ordering storage not ready");
    const key = [request.storeId, request.orderId];
    const current = async () => (await connection.query<{ purged: boolean; heldAt: string | null }>(
      `SELECT r.purged_at IS NOT NULL AS purged, h.held_at::text AS "heldAt"
       FROM ordering_entity_order_index o
       LEFT JOIN ordering_entity_note_retention r ON r.store_id=o.store_id AND r.order_id=o.id
       LEFT JOIN order_note_holds h ON h.store_id=o.store_id AND h.order_id=o.id
       WHERE o.store_id=$1 AND o.id=$2`, key)).rows[0];
    const original = await current();
    if (!original || (request.action !== "read" && original.purged)) throw new Error("Order unavailable");
    if (request.action === "hold") {
      if (original.heldAt) throw new Error("Hold conflict");
      await connection.query("INSERT INTO order_note_holds(store_id,order_id,held_at) VALUES($1,$2,clock_timestamp())", key);
    } else if (request.action === "release") {
      const result = await connection.query(`DELETE FROM order_note_holds
        WHERE store_id=$1 AND order_id=$2 AND held_at=$3::timestamptz`, [...key, request.expectedHeldAt]);
      if (!result.rowCount) throw new Error("Hold conflict");
    }
    const result = await current();
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally { connection.release(); }
}
