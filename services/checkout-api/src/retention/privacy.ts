import type { PoolClient } from "pg";
import type { PrivacyCase, PrivacyReceipt } from "@pizzaos/domain";
import { validRecipient } from "../operational-emails/validation";
import { erase, lockCustomers, protectedIdentity } from "./accounts";
import { invalidate, object, save, type RecordRow } from "./records";

type Target = { id: string; customer: string; email: string; store: string | null; held: boolean };
type Reason = PrivacyCase["reason"];
const scope = "($2::text IS NULL OR store_id=$2)";

async function restrictions(db: PoolClient, t: Target, superadmins: string[]): Promise<Reason | null> {
  if (t.held) return "hold";
  if (!t.store && (!validRecipient(t.email ?? "") || !superadmins.length || superadmins.some(email =>
    !validRecipient(email) || email.toLowerCase() === t.email.toLowerCase()) ||
    (await db.query(`SELECT 1 WHERE EXISTS (SELECT FROM pizzaos_restaurant_onboarding WHERE owner_id=$1 OR lower(owner_email)=lower($2))
      OR EXISTS (SELECT FROM ordering_entity_records WHERE namespace IN ('ordering-memberships','ordering-delivery-riders')
        AND lower(document#>>'{value,email}')=lower($2))`, [t.customer, t.email])).rowCount)) return "role";
  const held = await db.query(`SELECT 1 FROM ordering_entity_order_index o WHERE ($2::text IS NULL OR o.store_id=$2)
    AND (o.customer_id=$1 OR EXISTS(SELECT FROM ordering_entity_records m WHERE m.group_id=o.group_id AND $1 IN
      (m.document#>>'{value,actorId}',m.document#>>'{value,actor,id}',m.document#>>'{value,payer,id}')))
    AND (EXISTS(SELECT FROM order_note_holds h WHERE h.order_id=o.id AND h.store_id=o.store_id)
      OR EXISTS(SELECT FROM delivery_tips WHERE order_id=o.id AND adjustment='disputed')) LIMIT 1`, [t.customer, t.store]);
  return held.rowCount ? "hold" : null;
}

async function clearPreferences(db: PoolClient, t: Target) {
  const args = [t.customer, t.store];
  await db.query(`DELETE FROM customer_engagement_documents WHERE kind='preferences'
    AND document->>'customerId'=$1 AND ($2::text IS NULL OR document->>'storeId'=$2)`, args);
  // Do not touch deliveries with an unresolved claim, or campaign recipients in other stores.
  await db.query(`UPDATE customer_engagement_documents c SET updated_at=now(),
    document=jsonb_set(CASE WHEN jsonb_typeof(document#>'{campaign,customerIds}')='array'
      THEN jsonb_set(CASE WHEN document#>>'{campaign,status}'='draft'
        THEN jsonb_set(document,'{campaign,revision}',to_jsonb((document#>>'{campaign,revision}')::int + 1))
        ELSE document END,'{campaign,customerIds}',(document#>'{campaign,customerIds}') - $1::text)
      ELSE document END,'{deliveries}',coalesce((SELECT jsonb_agg(d ORDER BY n)
        FROM jsonb_array_elements(document->'deliveries') WITH ORDINALITY AS deliveries(d,n)
        WHERE d->>'customerId' IS DISTINCT FROM $1),'[]'))
    WHERE kind='campaign' AND ($2::text IS NULL OR document->>'storeId'=$2)
      AND (document->'deliveries' @> jsonb_build_array(jsonb_build_object('customerId',$1::text))
        OR document#>'{campaign,customerIds}' ? $1)
      AND NOT EXISTS(SELECT FROM jsonb_array_elements(document->'deliveries') AS d WHERE d->>'customerId'=$1
        AND (coalesce(d->>'status','') NOT IN ('sent','failed','skipped') OR d->>'leaseUntil' IS NOT NULL))`, args);
  await db.query(`DELETE FROM customer_engagement_documents WHERE kind='review-customer'
    AND document->>'customerId'=$1 AND ($2::text IS NULL OR document->>'storeId'=$2)
    AND document->>'pending' IS NULL
    AND NOT EXISTS(SELECT FROM jsonb_array_elements(document->'history') h WHERE h->>'status'='uncertain')`, args);
  await db.query(`DELETE FROM customer_engagement_documents WHERE kind='automation-delivery'
    AND document->>'customerId'=$1 AND ($2::text IS NULL OR document->>'storeId'=$2)
    AND (document->>'status' IN ('sent','failed','skipped')
      OR (document->>'status'='pending' AND (document->>'leaseUntil' IS NULL
        OR (document->>'phase'='assigning' AND document->>'key' IS NULL
          AND document->>'leaseUntil' < to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))))`, args);
  // The key is per store and month. Retain the result so the award cannot be issued again.
  await db.query(`UPDATE customer_engagement_documents SET updated_at=now(),
      document=document || '{"customerId":null,"points":null,"delivery":null}'::jsonb
    WHERE kind='customer-of-month-award' AND document->>'customerId'=$1
      AND ($2::text IS NULL OR document->>'storeId'=$2)
      AND document->>'notification' IN ('sent','failed','skipped','pending')
      AND document#>>'{delivery,claimUntil}' IS NULL`, args);
  await db.query(`DELETE FROM pizzaos_assisted_carts WHERE customer_id=$1 AND ${scope}`, args);
  if (t.store) {
    await db.query(`UPDATE customer_profiles SET birthday_stores=array_remove(birthday_stores,$2),
      birth_date=CASE WHEN NOT birthday_platform AND cardinality(array_remove(birthday_stores,$2))=0 THEN NULL ELSE birth_date END
      WHERE customer_id=$1 AND $2=ANY(birthday_stores)`, args);
    await db.query("DELETE FROM customer_profile_audit WHERE customer_id=$1 AND store_id=$2", args);
    await db.query(`UPDATE customer_profile_audit SET birthday_grants=jsonb_set(birthday_grants,'{stores}',
      (birthday_grants->'stores') - $2::text) WHERE customer_id=$1 AND birthday_grants->'stores' ? $2`, args);
  } else {
    for (const table of ["customer_profiles", "customer_profile_audit"]) await db.query("DELETE FROM " + table + " WHERE customer_id=$1", [t.customer]);
    await db.query("DELETE FROM ordering_entity_records WHERE namespace='ordering-foodPreferences' AND customer_id=$1", [t.customer]);
    await db.query("DELETE FROM pizzaos_mcp_oauth_records WHERE document->>'accountId'=$1", [t.customer]);
    await db.query("DELETE FROM verification_token WHERE lower(identifier)=lower($1)", [t.email]);
  }
  await db.query(`UPDATE ordering_entity_records SET version=version+1,document=document #- ARRAY['value','customers',$1]
    WHERE namespace='ordering-storeClassification' AND ${scope} AND (document#>'{value,customers}') ? $1`, args);
  const coupons = await db.query<RecordRow & { store_id: string }>(`SELECT * FROM ordering_entity_records r
    WHERE namespace='ordering-coupon' AND ${scope} AND (document#>'{value,customerIds}') ? $1
    AND NOT EXISTS (SELECT FROM ordering_entity_coupon_uses u WHERE u.store_id=r.store_id
      AND u.coupon_id=r.document#>>'{value,id}' AND u.customer_id=$1 AND u.state='reserved')`, args);
  for (const row of coupons.rows) {
    const coupon = object(row.document.value);
    if (!Array.isArray(coupon.customerIds)) continue;
    coupon.customerIds = coupon.customerIds.filter(id => id !== t.customer);
    if (!coupon.customerIds.length) { coupon.active = false; coupon.public = false; }
    coupon.revision = Number(coupon.revision) + 1;
    await save(db, row);
    await invalidate(db, "store", row.store_id);
  }
}

// Keep financial snapshots while a checkout, dispute, refund or reserved benefit is unresolved.
async function openOperations(db: PoolClient, t: Target) {
  return Boolean((await db.query(`SELECT 1 WHERE
    EXISTS (SELECT FROM ordering_entity_order_index WHERE customer_id=$1 AND ${scope}
      AND (status NOT IN ('completed','cancelled') OR needs_work OR payment NOT IN ('paid','cash_paid','refunded','failed','cash_due')
        OR payment='cash_due' AND status<>'cancelled'))
    OR EXISTS (SELECT FROM ordering_entity_wallet_totals WHERE customer_id=$1 AND ${scope} AND held_points<>0)
    OR EXISTS (SELECT FROM ordering_entity_coupon_uses WHERE customer_id=$1 AND ${scope} AND state='reserved')
    OR EXISTS (SELECT FROM ordering_entity_records WHERE customer_id=$1 AND ${scope} AND
      (namespace='ordering-addition' AND document#>>'{value,payment}' IN ('refund_failed','refund_pending','processing','requires_action')
      OR namespace='ordering-orders' AND (coalesce((document#>>'{value,settlement,refundPendingCents}')::integer,0)>0
        OR coalesce((document#>>'{value,settlement,refundFailedCents}')::integer,0)>0)))`, [t.customer,t.store])).rowCount);
}

async function settle(db: PoolClient, t: Target): Promise<"waiting" | Reason | null> {
  const args = [t.customer,t.store];
  if (await openOperations(db, t)) return "waiting";
  await db.query(`UPDATE ordering_entity_records r SET version=version+1,
    document=jsonb_set(document,'{value,monthlyAwards}',coalesce((SELECT jsonb_object_agg(k,v)
      FROM jsonb_each(r.document#>'{value,monthlyAwards}') AS awards(k,v) WHERE v->>'customerId' IS DISTINCT FROM $1),'{}'))
    WHERE namespace='ordering-storeOffers' AND ${scope}
      AND document#>'{value,monthlyAwards}' @? '$.*.customerId'
      AND EXISTS(SELECT FROM jsonb_each(r.document#>'{value,monthlyAwards}') WHERE value->>'customerId'=$1)`, args);
  await db.query(`DELETE FROM ordering_entity_records WHERE namespace='ordering-offerActivations' AND ${scope}
    AND document#>'{value,principals}'=jsonb_build_array('actor:'||$1::text) AND group_id IS NULL AND order_id IS NULL`, args);
  await db.query(`DELETE FROM ordering_entity_records WHERE customer_id=$1 AND ${scope}
    AND namespace='ordering-promotions-movements'`, args);
  await db.query(`DELETE FROM ordering_entity_wallet_totals WHERE customer_id=$1 AND ${scope}`, args);
  // Global usage counts survive. A consumed redemption can no longer be identified after history expires.
  await db.query(`DELETE FROM ordering_entity_coupon_uses u WHERE customer_id=$1 AND ${scope} AND state='consumed'
    AND EXISTS (SELECT FROM ordering_entity_note_retention n WHERE n.order_id=u.order_id AND n.store_id=u.store_id
      AND n.closed_at+interval '24 months'<=now())`, args);
  await db.query(`DELETE FROM ordering_entity_subscription_index s WHERE customer_id=$1 AND ${scope}
    AND NOT EXISTS (SELECT FROM ordering_entity_push_index p WHERE p.subscription_id=s.id)
    AND EXISTS (SELECT FROM ordering_entity_records r WHERE r.namespace='ordering-orderPush-subscriptions' AND r.id=s.id
      AND r.customer_id=s.customer_id AND r.store_id=s.store_id AND r.document#>>'{value,riderId}' IS NULL)`, args);
  await db.query(`DELETE FROM ordering_entity_records r WHERE customer_id=$1 AND ${scope}
    AND namespace='ordering-orderPush-subscriptions' AND document#>>'{value,riderId}' IS NULL
    AND NOT EXISTS (SELECT FROM ordering_entity_push_index p WHERE p.subscription_id=r.id)`, args);
  const members = await db.query<RecordRow & { store_id: string }>(`SELECT * FROM ordering_entity_records
    WHERE customer_id=$1 AND ${scope} AND namespace='ordering-customerMemberships'`, args);
  let outstanding = false;
  for (const row of members.rows) {
    const m = object(row.document.value);
    if (m.customerId !== t.customer || m.storeId !== row.store_id) return "dependency";
    if (m.withdrawal || (Array.isArray(m.previousContracts) && m.previousContracts.some(contract => object(contract).receipt))) return "dependency";
    if (m.status !== "refunded" && (m.refundRequestId || m.refundFailed)) return "dependency";
    if (m.status !== "expired" && m.status !== "refunded") {
      if (object(m.plan).recurring && !m.cancelAtPeriodEnd) return "renewal";
      if (m.status !== "active" || typeof m.endsAt !== "string" || !Number.isFinite(Date.parse(m.endsAt))) return "dependency";
      const uses = Object.values(object(m.uses)).map(object);
      const limit = object(m.plan).orderLimit;
      const spent = uses.filter(use => use.period === m.startsAt && use.status === "spent").length;
      if (uses.some(use => use.status === "reserved") ||
        Date.parse(m.endsAt) > Date.now() && (typeof limit !== "number" || spent < limit)) {
        outstanding = true;
        continue;
      }
    }
    await db.query("DELETE FROM ordering_entity_records WHERE namespace='ordering-customerMemberships' AND id=$1", [row.id]);
    await invalidate(db, "store", row.store_id);
  }
  if (outstanding || (await db.query(`SELECT FROM ordering_entity_order_index WHERE customer_id=$1 AND ${scope} LIMIT 1`, args)).rowCount) return "waiting";
  if ((await db.query(`SELECT 1 WHERE EXISTS(SELECT FROM customer_privacy_requests WHERE user_id::text=$1 AND kind='assistance'
      AND status<>'done' AND ($2::text IS NULL OR store_id=$2))
    OR EXISTS(SELECT FROM ordering_entity_records WHERE ${scope} AND (customer_id=$1 OR document#>>'{value,actorId}'=$1
      OR document#>>'{value,hostId}'=$1 OR document#>>'{value,payer,id}'=$1 OR document#>>'{value,actor,id}'=$1
      OR (document#>'{value,customerIds}') ? $1 OR (document#>'{value,principals}') ? ('actor:'||$1)))
    OR EXISTS(SELECT FROM customer_engagement_documents WHERE ($2::text IS NULL OR document->>'storeId'=$2)
      AND (document->>'customerId'=$1 OR document->'customerIds' ? $1 OR document#>'{campaign,customerIds}' ? $1
        OR document->'deliveries' @> jsonb_build_array(jsonb_build_object('customerId',$1::text))))`, args)).rowCount) return "dependency";
  if (!t.store && await protectedIdentity(db, t.customer, t.email)) return "dependency";
  await db.query(`DELETE FROM ordering_entity_coupon_totals WHERE customer_id=$1 AND ${scope}`, args);
  if (!t.store) await erase(db, t.customer, t.email);
  return null;
}

export async function processPrivacy(db: PoolClient, superadmins: string[]) {
  if (!(await db.query("SELECT FROM customer_privacy_requests WHERE kind='erase' AND status<>'done' LIMIT 1")).rowCount) return 0;
  await lockCustomers(db);
  const targets = await db.query<Target>(`SELECT r.id,u.id::text AS customer,u.email,r.store_id AS store,t.held
    FROM customer_privacy_requests r JOIN users u ON u.id=r.user_id JOIN customer_retention t ON t.user_id=u.id
    WHERE r.kind='erase' AND r.status<>'done' ORDER BY r.checked_at NULLS FIRST,r.created_at LIMIT 50`);
  for (const target of targets.rows) {
    if (!(await db.query("SELECT FROM customer_privacy_requests WHERE id=$1", [target.id])).rowCount) continue;
    let reason: Reason | "waiting" | null = await restrictions(db, target, superadmins);
    if (!reason) {
      await clearPreferences(db, target);
      await invalidate(db, "customer", target.customer);
      if (target.store) await invalidate(db, "store", target.store);
      reason = await settle(db, target);
    }
    const status: PrivacyReceipt["status"] = !reason ? "done" : reason === "waiting" ? "waiting" : "review";
    await db.query("UPDATE customer_privacy_requests SET status=$2,reason=$3,checked_at=now() WHERE id=$1",
      [target.id, status, status === "review" ? reason : null]);
  }
  return targets.rows.length;
}
