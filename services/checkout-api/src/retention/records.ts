import type { PoolClient } from "pg";
import type { JsonDocument, JsonValue } from "../persistence";
import { hash } from "../group-fingerprint";

export type RecordRow = { namespace: string; id: string; document: JsonDocument; customer_id: string | null };
export function object(value: JsonValue | undefined): JsonDocument {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export async function save(db: PoolClient, row: RecordRow) {
  await db.query(`UPDATE ordering_entity_records SET version=version+1,document=$3,customer_id=$4
    WHERE namespace=$1 AND id=$2`, [row.namespace, row.id, row.document, row.customer_id]);
}

export function scrub(value: JsonValue, history: string | null, payment: boolean) {
  if (Array.isArray(value)) { for (const item of value) scrub(item, history, payment); return; }
  if (!value || typeof value !== "object") return;
  if (value.frozen) {
    const frozen = object(value.frozen);
    if (frozen.input) frozen.inputDigest ??= hash(frozen.input);
  }
  delete value.address;
  if ("phone" in value) value.phone = "";
  if (history) {
    if ("customerId" in value) value.customerId = history;
    for (const field of ["contact", "payer", "actor"]) {
      const identity = object(value[field]);
      if ("id" in identity) identity.id = history;
      if ("name" in identity) identity.name = "";
      if ("email" in identity) identity.email = "";
    }
    if ("email" in value) value.email = "";
  }
  if (payment) {
    for (const field of ["providerIntentId", "refundId", "providerId", "stripeAccount", "refundKey", "clientSecret"]) {
      if (field in value) value[field] = null;
    }
  }
  for (const item of Object.values(value)) scrub(item, history, payment);
}

export async function invalidate(db: PoolClient, scope: string, id: string) {
  await db.query("UPDATE realtime_revisions SET revision=revision+1 WHERE scope_kind=$1 AND scope_id=$2", [scope, id]);
}

export async function detachGroup(db: PoolClient, id: string) {
  await db.query("DELETE FROM ordering_entity_group_members WHERE group_id=$1", [id]);
  await db.query("DELETE FROM ordering_entity_group_creations WHERE group_id=$1", [id]);
  await db.query(`UPDATE ordering_entity_records SET document=jsonb_set(document,'{value}','null'),version=version+1
    WHERE namespace='ordering-groupContexts' AND document->>'value'=$1`, [id]);
  await db.query("DELETE FROM realtime_entity_grant_sources WHERE scope_kind='group' AND scope_id=$1", [id]);
  await db.query("DELETE FROM realtime_grants WHERE scope_kind='group' AND scope_id=$1", [id]);
  await invalidate(db, "group", id);
}

export async function expireGroups(db: PoolClient, apply: boolean) {
  const groups = await db.query<{ id: string }>(`SELECT g.id FROM ordering_entity_group_index g
    JOIN ordering_entity_retention_clock c ON c.kind='group' AND c.id=g.id
    JOIN ordering_entity_records r ON namespace='ordering-groups' AND r.group_id=g.id
    WHERE c.observed_at+interval '7 days'<=now() AND c.stamp=r.document#>>'{value,revision}'
      AND g.status IN ('open','closed','cancelled') AND g.order_id IS NULL AND NOT g.visible
      AND NOT (r.document->'value' ?| ARRAY['frozen','orderId','retired'])
      AND coalesce(jsonb_array_length(r.document#>'{value,previousOrderIds}'),0)=0
      AND NOT EXISTS(SELECT FROM ordering_entity_records p WHERE p.group_id=g.id AND p.namespace IN
        ('ordering-group-payment','ordering-groupReservations','ordering-groupCheckouts','ordering-groupPaymentNotifications'))
      AND NOT EXISTS(SELECT FROM ordering_entity_group_orders WHERE group_id=g.id)
      AND NOT EXISTS(SELECT FROM customer_retention t WHERE held AND
        (t.user_id::text=g.host_id OR EXISTS (SELECT FROM ordering_entity_records m WHERE m.group_id=g.id AND m.document#>>'{value,actorId}'=t.user_id::text)))
    ORDER BY c.observed_at,g.id LIMIT 50`);
  if (apply) for (const group of groups.rows) {
    await db.query(`UPDATE ordering_entity_records SET version=version+1,
      document=jsonb_set(document,'{value}',CASE WHEN namespace='ordering-groups' THEN
        ((document->'value')-ARRAY['fulfillment','confirmed','name','hostId','priceWindow','creationKey','creationHash'])
        || jsonb_build_object('status','cancelled','retired',true,'revision',(document#>>'{value,revision}')::int+1,
        'inviteHash','','inviteToken','','canonicalKey','')
        ELSE jsonb_build_object('id',document#>>'{value,id}','name','','lines','[]'::jsonb,'host',false) END)
      WHERE group_id=$1 AND namespace IN ('ordering-groups','ordering-participant')`, [group.id]);
    await db.query("UPDATE ordering_entity_group_index SET status='cancelled',host_id=NULL WHERE id=$1", [group.id]);
    await detachGroup(db, group.id);
  }
  return groups.rows.length;
}
