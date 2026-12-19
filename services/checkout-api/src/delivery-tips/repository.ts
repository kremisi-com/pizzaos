import type { Pool, PoolClient } from "pg";
import type { AdminTip, DeliveryTip, IndividualActor, TipLedgerFilters, TipRecipient } from "@pizzaos/domain";
import { acquireOrderingResources } from "../entity-ordering-storage/resources";
import { mapRef } from "../entity-ordering-storage/records";
import { OrderingError } from "../ordering-service";

export type Sql = Pick<PoolClient, "query">;

export interface TipRow {
  id: string;
  order_id: string;
  store_id: string;
  stripe_account: string;
  intent_id: string | null;
  recipient: TipRecipient;
  amount_cents: number;
  rider_cents: number;
  store_cents: number;
  rider_id: string | null;
  rider_name: string | null;
  phase: DeliveryTip["status"] | "cancelled";
  adjustment: DeliveryTip["adjustment"];
  paid_at: Date | null;
  created_at: Date;
  settled_at: Date | null;
  settled_by: string | null;
  revision: number;
  provider_revision: number;
}

export interface TipOrder {
  store_id: string;
  delivered: boolean;
  rider_id: string | null;
  rider_name: string | null;
}

export const tipMissing = () => new OrderingError("not_found", "Ordine o mancia non disponibile.");
export const tipConflict = () => new OrderingError("revision_conflict", "La mancia è cambiata. Aggiorna e riprova.");
export const tipUnavailable = () => new OrderingError("service_unavailable", "Pagamento della mancia temporaneamente indisponibile.");

export async function writeTip<T>(pool: Pool, work: (connection: PoolClient) => Promise<T>): Promise<T> {
  const connection = await pool.connect();
  let discard = false;
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL transaction_timeout='10s'");
    const control = await connection.query("SELECT 1 FROM ordering_storage_control WHERE id=1 AND mode='entities' AND NOT writes_paused FOR SHARE");
    if (!control.rowCount) throw tipUnavailable();
    const result = await work(connection);
    await connection.query("COMMIT");
    return result;
  } catch (error) {
    try { await connection.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally { connection.release(discard); }
}

export function lockTipOrder(sql: Sql, orderId: string) {
  return acquireOrderingResources(sql, [{ ref: mapRef("orders", orderId), mode: "exclusive" }]);
}

export async function tipOrder(sql: Sql, actor: IndividualActor, orderId: string): Promise<TipOrder> {
  const { rows } = await sql.query<TipOrder>(`
    SELECT o.store_id, (o.status='completed' AND canonical.document->'value'->'cart'->>'mode'='delivery') AS delivered,
      r.id AS rider_id, r.document->'value'->>'name' AS rider_name
    FROM ordering_entity_order_index o
    JOIN ordering_entity_records canonical ON canonical.namespace='ordering-orders' AND canonical.id=o.id
    LEFT JOIN ordering_entity_records a ON a.namespace='ordering-delivery-assignments' AND a.id=o.id
    LEFT JOIN ordering_entity_records r ON r.namespace='ordering-delivery-riders'
      AND r.id=a.document->'value'->>'riderId' AND r.store_id=o.store_id
    WHERE o.id=$1 AND o.customer_id=$2 AND canonical.document->'value'->>'simulatedCard' IS DISTINCT FROM 'true'`, [orderId, actor.id]);
  if (!rows[0]) throw tipMissing();
  return rows[0];
}

export async function currentTip(sql: Sql, orderId: string): Promise<TipRow | undefined> {
  return (await sql.query<TipRow>("SELECT * FROM delivery_tips WHERE order_id=$1 AND phase<>'cancelled'", [orderId])).rows[0];
}

export function publicTip(row: TipRow): DeliveryTip {
  if (row.phase === "cancelled") throw tipConflict();
  return { id: row.id, recipient: row.recipient, amountCents: row.amount_cents, riderCents: row.rider_cents,
    storeCents: row.store_cents, status: row.phase, adjustment: row.adjustment, paidAt: row.paid_at?.toISOString() ?? null };
}

export function ledgerTip(row: TipRow): AdminTip {
  return { ...publicTip(row), orderId: row.order_id, riderId: row.rider_id, riderName: row.rider_name, revision: row.revision,
    settlement: row.settled_at && row.settled_by ? { at: row.settled_at.toISOString(), by: row.settled_by } : null };
}

export async function authorizeTipLedger(sql: Sql, actor: IndividualActor, storeId: string, superadmin: boolean): Promise<void> {
  const allowed = await sql.query(`SELECT 1 FROM ordering_entity_records s WHERE s.namespace='ordering-stores' AND s.id=$1
    AND ($3::boolean OR EXISTS (SELECT 1 FROM ordering_entity_records m WHERE m.namespace='ordering-memberships'
      AND m.store_id=s.id AND lower(m.document->'value'->>'email')=lower($2)))`, [storeId, actor.email, superadmin]);
  if (!allowed.rowCount) throw new OrderingError("forbidden", "Registro mance non disponibile per questa sede.");
}

const ledgerPredicates = {
  due: "rider_cents>0 AND settled_at IS NULL AND adjustment IS NULL",
  settled: "settled_at IS NOT NULL",
  review: "(adjustment IN ('partial_refund','disputed','dispute_lost') OR (adjustment='refunded' AND settled_at IS NOT NULL))",
  store: "rider_cents=0 AND adjustment IS NULL",
  refunded: "adjustment='refunded'",
};

export async function tipLedger(sql: Sql, storeId: string, filters: TipLedgerFilters) {
  const rows = await sql.query<TipRow>(`SELECT * FROM delivery_tips
    WHERE store_id=$1 AND paid_at IS NOT NULL AND ($2::text IS NULL OR rider_id=$2)
      AND ($3::uuid IS NULL OR (paid_at,id)<(SELECT paid_at,id FROM delivery_tips WHERE store_id=$1 AND id=$3))
      ${filters.status ? `AND ${ledgerPredicates[filters.status]}` : ""}
    ORDER BY paid_at DESC,id DESC LIMIT 51`, [storeId, filters.riderId ?? null, filters.cursor ?? null]);
  const page = rows.rows.slice(0, 50);
  const riders = await sql.query<{ id: string; name: string }>(`SELECT DISTINCT ON (rider_id) rider_id AS id,rider_name AS name
    FROM delivery_tips WHERE store_id=$1 AND rider_id IS NOT NULL AND paid_at IS NOT NULL
    ORDER BY rider_id,paid_at DESC,id DESC`, [storeId]);
  return { tips: page.map(ledgerTip), nextCursor: rows.rows.length > 50 ? page[49].id : null, riders: riders.rows };
}
