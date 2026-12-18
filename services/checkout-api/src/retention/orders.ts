import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { detachGroup, invalidate, object, save, scrub, type RecordRow } from "./records";

type Target = { id: string; store_id: string; customer_id: string; group_id: string | null;
  contacts: boolean; history: boolean; payment: boolean; current_group: boolean };

export async function expireOrders(db: PoolClient, apply: boolean) {
  const targets = await db.query<Target>(`WITH due AS (
    SELECT o.id,o.store_id,o.customer_id,o.group_id,g.order_id=o.id current_group,
      NOT (r.document ? 'contactsRemoved') contacts,
      n.closed_at+interval '24 months'<=now() AND NOT (r.document ? 'historyRemoved')
        AND n.purged_at IS NOT NULL AND NOT EXISTS (SELECT FROM ordering_entity_coupon_uses WHERE order_id=o.id)
        AND NOT EXISTS (SELECT FROM ordering_entity_records WHERE order_id=o.id AND namespace='ordering-promotions-movements') history,
      c.observed_at+interval '24 months'<=now()
        AND (o.group_id IS NULL OR (g.order_id=o.id AND NOT EXISTS (
          SELECT FROM ordering_entity_records p WHERE p.group_id=o.group_id AND p.namespace='ordering-group-payment'
          AND (p.document#>>'{value,orderId}' IS DISTINCT FROM o.id OR NOT EXISTS(SELECT FROM ordering_entity_retention_clock sc
            WHERE sc.kind='shares' AND sc.id=g.id AND sc.observed_at+interval '24 months'<=now()))))) AND NOT (r.document ? 'paymentRemoved') payment
    FROM ordering_entity_order_index o JOIN ordering_entity_note_retention n ON n.order_id=o.id AND n.store_id=o.store_id
    JOIN ordering_entity_records r ON r.namespace='ordering-orders' AND r.order_id=o.id AND r.store_id=o.store_id
    LEFT JOIN ordering_entity_retention_clock c ON c.kind='payment' AND c.id=o.id
    LEFT JOIN ordering_entity_group_index g ON g.id=o.group_id AND g.store_id=o.store_id
    WHERE o.status IN ('completed','cancelled') AND n.closed_at+interval '90 days'<=now()
      AND NOT o.needs_work AND o.payment IN ('paid','cash_paid','refunded','failed','cash_due')
      AND (o.payment<>'cash_due' OR o.status='cancelled')
      AND coalesce((r.document#>>'{value,settlement,refundFailedCents}')::int,0)=0
      AND coalesce((r.document#>>'{value,settlement,refundPendingCents}')::int,0)=0
      AND NOT EXISTS (SELECT FROM ordering_entity_records a WHERE (a.order_id=o.id OR a.group_id=o.group_id)
        AND ((namespace='ordering-addition' AND a.document#>>'{value,payment}' IN ('refund_failed','refund_pending','processing','requires_action'))
          OR (namespace='ordering-group-payment' AND a.document#>>'{value,status}' NOT IN ('paid','refunded','failed'))))
      AND NOT EXISTS (SELECT FROM order_note_holds h WHERE h.store_id=o.store_id AND h.order_id=o.id)
      AND NOT EXISTS (SELECT FROM customer_retention t WHERE held AND (t.user_id::text=o.customer_id OR
        EXISTS(SELECT FROM ordering_entity_records m WHERE m.group_id=o.group_id AND t.user_id::text IN
          (m.document#>>'{value,actorId}',m.document#>>'{value,actor,id}',m.document#>>'{value,payer,id}'))))
      AND NOT EXISTS (SELECT FROM delivery_tips WHERE order_id=o.id AND (phase NOT IN ('paid','cancelled') OR adjustment='disputed'))
      AND NOT EXISTS (SELECT FROM delivery_tracking WHERE order_id=o.id)
    ) SELECT * FROM due WHERE contacts OR history OR payment ORDER BY id LIMIT 50`);
  if (apply) for (const target of targets.rows) await clean(db, target);
  return { contacts: targets.rows.filter(t => t.contacts).length, histories: targets.rows.filter(t => t.history).length,
    payments: targets.rows.filter(t => t.payment).length };
}

async function clean(db: PoolClient, t: Target) {
  const alias = t.history ? "retired-" + randomUUID() : null;
  const rows = await db.query<RecordRow>(`SELECT namespace,id,document,customer_id FROM ordering_entity_records
    WHERE (store_id=$1 OR store_id IS NULL) AND (
      (order_id=$2 AND namespace IN ('ordering-orders','ordering-addition','ordering-promotions-terms','ordering-reservations',
      'ordering-groupCheckouts','ordering-idempotency','ordering-additionIdempotency','ordering-offerActivations','ordering-group-payment'))
      OR ($3 AND group_id=$4 AND namespace IN ('ordering-groups','ordering-participant','ordering-groupPaymentNotifications','ordering-group-payment'))
    )`, [t.store_id, t.id, Boolean(t.current_group), t.group_id]);
  for (const row of rows.rows) {
    const before = JSON.stringify(row.document);
    const value = object(row.document.value);
    if (row.namespace === "ordering-group-payment" && value.orderId && value.orderId !== t.id) continue;
    scrub(value, alias, t.payment);
    if (row.namespace === "ordering-orders") {
      row.document.contactsRemoved = true;
      if (alias) row.document.historyRemoved = true;
      if (t.payment) row.document.paymentRemoved = true;
    }
    if (alias) {
      if (row.customer_id === t.customer_id) row.customer_id = alias;
      if (row.namespace === "ordering-idempotency" || row.namespace === "ordering-additionIdempotency") {
        row.document.sourcePath = [row.namespace.slice(9), row.id];
        row.document.retiredReceipt = true;
      }
      if (row.namespace === "ordering-groups") {
        for (const key of ["frozen","hostId","creationKey","creationHash","name"]) delete value[key];
        value.inviteToken = value.inviteHash = value.canonicalKey = "";
      }
      if (row.namespace === "ordering-participant") {
        delete value.actorId; delete value.capabilityHash; value.name = "";
      }
      if ("participantName" in value) value.participantName = "";
    }
    if (before !== JSON.stringify(row.document) || alias) await save(db, row);
  }
  if (alias) {
    await db.query("UPDATE ordering_entity_order_index SET customer_id=$2 WHERE id=$1", [t.id, alias]);
    await db.query("DELETE FROM realtime_entity_values WHERE source_kind='order' AND source_id=$1 AND scope_kind='customer'", [t.id]);
    if (t.current_group && t.group_id) {
      await db.query("UPDATE ordering_entity_group_index SET host_id=NULL WHERE id=$1", [t.group_id]);
      await detachGroup(db, t.group_id);
    }
  }
  if (t.payment) {
    await db.query("DELETE FROM ordering_entity_provider_targets WHERE kind='order' AND entity_id=$1", [t.id]);
    if (t.current_group) await db.query(`DELETE FROM ordering_entity_provider_targets p WHERE kind='group' AND entity_id=$1
      AND NOT EXISTS (SELECT FROM ordering_entity_records WHERE namespace='ordering-group-payment' AND group_id=$1
        AND document#>>'{value,providerId}'=p.provider_id)`, [t.group_id]);
  }
  await invalidate(db, "customer", t.customer_id);
  await invalidate(db, "store", t.store_id);
}
