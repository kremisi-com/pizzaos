import { hash } from "../group-fingerprint";
import type { Pool, PoolClient } from "pg";
import type { JsonDocument, JsonValue } from "../persistence";

type Target = { store_id: string; order_id: string; group_id: string | null; current_group: boolean };
type Row = { namespace: string; id: string; document: JsonDocument };

// Only order-owned documents. The keys can occur inside meals, frozen checkout
// snapshots, quoted lines, additions and participant payment notifications.
function collectNotes(value: JsonValue, notes: Set<string>) {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value)) {
    if (key === "notes" && typeof child === "string" && child) notes.add(child);
    else collectNotes(child, notes);
  }
}

function erase(value: JsonValue, notes: Set<string>): boolean {
  if (!value || typeof value !== "object") return false;
  let changed = false;
  if (Array.isArray(value)) {
    for (const child of value) if (erase(child, notes)) changed = true;
  } else {
    for (const [key, child] of Object.entries(value)) {
      if (key === "deliveryInstructions") { delete value[key]; changed = true; }
      else if (key === "notes" && typeof child === "string" && child.length) { value[key] = ""; changed = true; }
      else if (key === "instructions" && Array.isArray(child)) {
        const kept = child.filter(item => typeof item !== "string" || !notes.has(item));
        if (kept.length !== child.length) { value[key] = kept; changed = true; }
      }
      else if (erase(child, notes)) changed = true;
    }
  }
  return changed;
}

async function clean(connection: PoolClient, target: Target) {
  const { store_id, order_id, group_id, current_group } = target;
  // A failed checkout may have reopened a group. Its current cart and
  // participant snapshots then belong to a separate, still live attempt.
  const rows = await connection.query<Row>(`SELECT namespace,id,document FROM ordering_entity_records
    WHERE (store_id IS NULL OR store_id=$1) AND (
      (order_id=$2 AND namespace IN ('ordering-orders','ordering-addition','ordering-offerActivations','ordering-groupCheckouts','ordering-group-payment','ordering-operationalEmails-messages'))
      OR ($3::text IS NOT NULL AND (
        (group_id=$3 AND namespace IN ('ordering-groups','ordering-participant','ordering-groupPaymentNotifications'))
        OR (group_id=$3 AND namespace='ordering-group-payment' AND order_id IS NULL)
        OR (order_id=$3 AND namespace='ordering-operationalEmails-messages')
      ))) FOR UPDATE`, [store_id, order_id, current_group ? group_id : null]);
  if (!rows.rows.some(row => row.namespace === "ordering-orders")) throw new Error("Missing canonical order");
  const notes = new Set<string>();
  for (const row of rows.rows) collectNotes(row.document.value, notes);
  for (const row of rows.rows) {
    const value = row.document.value;
    if (row.namespace === "ordering-groups" && value && typeof value === "object" && !Array.isArray(value)) {
      const frozen = value.frozen;
      if (frozen && typeof frozen === "object" && !Array.isArray(frozen)) frozen.inputDigest ??= hash(frozen.input);
    }
    if (row.namespace === "ordering-operationalEmails-messages") {
      if (!value || typeof value !== "object" || Array.isArray(value) || value.excludesOrderNotes === true) continue;
      value.text = value.subject;
      value.excludesOrderNotes = true;
    } else if (!erase(value, notes)) continue;
    await connection.query(`UPDATE ordering_entity_records SET document=$3::jsonb,version=version+1
      WHERE namespace=$1 AND id=$2`, [row.namespace, row.id, JSON.stringify(row.document)]);
  }
  await connection.query(`UPDATE ordering_entity_note_retention SET purged_at=clock_timestamp()
    WHERE store_id=$1 AND order_id=$2`, [store_id, order_id]);
}

export async function purgeOrderNotes(pool: Pool): Promise<number> {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout='3s'");
    // Canonical writers take FOR SHARE here. Technical holds use this same
    // exclusive lock before reading or changing the lifecycle.
    const control = await connection.query(`SELECT rollback_open FROM ordering_storage_control
      WHERE id=1 AND mode='entities' AND NOT writes_paused FOR UPDATE`);
    if (!control.rowCount) throw new Error("Ordering storage not ready");
    // Previously closed orders and imported projections. Never infer closure
    // from creation, delivery slot, or the most recent refund.
    await connection.query(`INSERT INTO ordering_entity_note_retention(store_id,order_id,closed_at)
      SELECT o.store_id,o.id,COALESCE((a.document->'value'->>'occurredAt')::timestamptz,clock_timestamp())
      FROM ordering_entity_order_index o LEFT JOIN ordering_entity_records a
      ON a.namespace='ordering-analytics-entries' AND a.order_id=o.id AND a.store_id=o.store_id
        AND a.document->'value'->>'status'=o.status
      WHERE o.status IN ('completed','cancelled') AND NOT EXISTS
        (SELECT FROM ordering_entity_note_retention r WHERE r.order_id=o.id AND r.store_id=o.store_id)
      ON CONFLICT DO NOTHING`);
    const due = await connection.query<Target>(`SELECT r.store_id,r.order_id,o.group_id,g.order_id=o.id AS current_group
      FROM ordering_entity_note_retention r JOIN ordering_entity_order_index o ON o.id=r.order_id AND o.store_id=r.store_id
      LEFT JOIN ordering_entity_group_index g ON g.id=o.group_id AND g.store_id=o.store_id
      WHERE r.purged_at IS NULL AND r.closed_at<=statement_timestamp()-interval '168 hours'
        AND o.status IN ('completed','cancelled') AND NOT EXISTS
          (SELECT FROM order_note_holds h WHERE h.order_id=r.order_id AND h.store_id=r.store_id)
      ORDER BY r.closed_at,r.order_id LIMIT 10 FOR UPDATE OF r`);
    if (due.rowCount && control.rows[0].rollback_open) await connection.query("INSERT INTO ordering_entity_write_receipts DEFAULT VALUES");
    for (const target of due.rows) await clean(connection, target);
    await connection.query("COMMIT");
    return due.rows.length;
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally { connection.release(); }
}
