import type { ProductionOrder } from "../ordering-contract";
import { hash } from "../group-fingerprint";
import type { Pool, PoolClient } from "pg";
import type { JsonDocument, JsonValue } from "../persistence";

type Target = { store_id: string; order_id: string; group_id: string | null; current_group: boolean };
type Row = { namespace: string; id: string; document: JsonDocument };

// Only order-owned documents. The keys can occur inside meals, frozen checkout
// snapshots, quoted lines, additions and participant payment notifications.
// Production writes free text as a prefix followed by structured choices.
// Match the actual line and meal step, never delete choices just because
// another note happens to contain their name.
function scrubProduction(order: ProductionOrder) {
  let changed = false;
  const versions = [...(order.operatorEdits ?? []).map(edit => ({ quote: edit.previous, production: edit.production })), order];
  const receipts = new Map<string, ProductionOrder["quote"]>();
  for (const version of versions) {
    for (const work of version.production?.work ?? []) {
      // A completed batch can survive an edit. Its first receipt identifies
      // the original quote even when a later line reuses the same index.
      const receipt = work.requestIds.find(key => key.startsWith("ready:"));
      if (receipt && !receipts.has(receipt)) receipts.set(receipt, version.quote);
      const source = receipt ? receipts.get(receipt)! : version.quote;
      for (const item of work.items) {
        const [index, stepIndex] = item.id.slice(order.id.length + 1).split(":").map(Number);
        const line = source.lines[index];
        const step = line?.composition?.mealSteps?.[stepIndex];
        if (!line || (step?.productId ?? line.productId) !== item.productId) throw new Error("Missing production source");
        const prefix = [line.notes, step?.notes].filter(Boolean);
        if (prefix.length && prefix.every((text, i) => item.instructions[i] === text)) {
          item.instructions.splice(0, prefix.length);
          changed = true;
        }
      }
    }
  }
  return changed;
}

function object(value: JsonValue): JsonDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Missing snapshot");
  return value;
}

// A reopened group can contain refunds for a previous order. Notification
// IDs are paymentId:status:attempt. Legacy email keys wrap that same ID.
function belongsToTarget(row: Row, target: Target, owners: Map<string, string | null>) {
  const value = object(row.document.value);
  const owner = (id: string) => owners.get(id.split(":").slice(0, -2).join(":"));
  if (row.namespace === "ordering-group-payment") return value.orderId === target.order_id || (!value.orderId && target.current_group);
  if (row.namespace === "ordering-groupPaymentNotifications") return (owner(String(value.id)) ?? (target.current_group ? target.order_id : null)) === target.order_id;
  if (row.namespace === "ordering-operationalEmails-messages" && value.orderId === target.group_id) {
    const key: unknown = JSON.parse(String(value.key));
    if (!Array.isArray(key) || key[0] !== "group") return false;
    return (owner(String(key[1])) ?? (target.current_group ? target.order_id : null)) === target.order_id;
  }
  return true;
}

function erase(value: JsonValue): boolean {
  if (!value || typeof value !== "object") return false;
  let changed = false;
  if (Array.isArray(value)) {
    for (const child of value) if (erase(child)) changed = true;
  } else {
    for (const [key, child] of Object.entries(value)) {
      if (key === "deliveryInstructions") { delete value[key]; changed = true; }
      else if (key === "notes" && typeof child === "string" && child.length) { value[key] = ""; changed = true; }
      else if (erase(child)) changed = true;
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
        (group_id=$3 AND namespace IN ('ordering-groupPaymentNotifications','ordering-group-payment'))
        OR ($4 AND group_id=$3 AND namespace IN ('ordering-groups','ordering-participant'))
        OR (order_id=$3 AND namespace='ordering-operationalEmails-messages')
      ))) FOR UPDATE`, [store_id, order_id, group_id, Boolean(current_group)]);
  if (!rows.rows.some(row => row.namespace === "ordering-orders")) throw new Error("Missing canonical order");
  const owners = new Map<string, string | null>();
  for (const row of rows.rows) if (row.namespace === "ordering-group-payment") {
    const payment = object(row.document.value);
    owners.set(String(payment.id), typeof payment.orderId === "string" ? payment.orderId : null);
  }
  for (const row of rows.rows) {
    if (!belongsToTarget(row, target, owners)) continue;
    const value = row.document.value;
    const productionChanged = row.namespace === "ordering-orders" && scrubProduction(value as unknown as ProductionOrder);
    if (row.namespace === "ordering-groups" && value && typeof value === "object" && !Array.isArray(value)) {
      const frozen = value.frozen;
      if (frozen && typeof frozen === "object" && !Array.isArray(frozen)) frozen.inputDigest ??= hash(frozen.input);
    }
    if (row.namespace === "ordering-operationalEmails-messages") {
      if (!value || typeof value !== "object" || Array.isArray(value) || value.excludesOrderNotes === true) continue;
      value.text = value.subject;
      value.excludesOrderNotes = true;
    } else if (!erase(value) && !productionChanged) continue;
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
    // Entity-only installations do not own an identity database.
    const identities = (await connection.query("SELECT to_regclass('customer_retention') present")).rows[0].present;
    const due = await connection.query<Target>(`SELECT r.store_id,r.order_id,o.group_id,g.order_id=o.id AS current_group
      FROM ordering_entity_note_retention r JOIN ordering_entity_order_index o ON o.id=r.order_id AND o.store_id=r.store_id
      LEFT JOIN ordering_entity_group_index g ON g.id=o.group_id AND g.store_id=o.store_id
      WHERE r.purged_at IS NULL AND r.closed_at<=statement_timestamp()-interval '168 hours'
        AND o.status IN ('completed','cancelled') AND NOT EXISTS
          (SELECT FROM order_note_holds h WHERE h.order_id=r.order_id AND h.store_id=r.store_id)
      ${identities ? `AND NOT EXISTS (SELECT FROM customer_retention t WHERE held AND (t.user_id::text=o.customer_id
        OR EXISTS(SELECT FROM ordering_entity_records m WHERE m.group_id=o.group_id AND t.user_id::text IN
          (m.document#>>'{value,actorId}',m.document#>>'{value,actor,id}',m.document#>>'{value,payer,id}'))))` : ""}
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
