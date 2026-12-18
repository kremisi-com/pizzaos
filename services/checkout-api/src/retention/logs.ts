import type { PoolClient } from "pg";
import { object, save, invalidate, type RecordRow } from "./records";

const held = `NOT EXISTS(SELECT FROM order_note_holds h JOIN ordering_entity_order_index o
  ON o.id=h.order_id AND h.store_id=o.store_id WHERE o.id=r.order_id OR o.group_id=r.order_id)
  AND NOT EXISTS(SELECT FROM customer_retention t JOIN users u ON u.id=t.user_id
    WHERE t.held AND (EXISTS(SELECT FROM ordering_entity_order_index o WHERE (o.id=r.order_id OR o.group_id=r.order_id) AND o.customer_id=t.user_id::text)
      OR lower(u.email)=lower(r.document#>>'{value,recipient}')
      OR EXISTS(SELECT FROM ordering_entity_subscription_index s WHERE s.customer_id=t.user_id::text AND s.id=r.document#>>'{value,subscriptionId}')))`;

export async function expireLogs(db: PoolClient, apply: boolean) {
  const emails = await db.query<RecordRow & { expired: boolean; store_id: string }>(`
    WITH messages AS (SELECT *, (document#>>'{value,sentAt}')::timestamptz sent FROM ordering_entity_records
      WHERE namespace='ordering-operationalEmails-messages' AND document#>>'{value,status}'='sent'
        AND document#>>'{value,claim}' IS NULL AND document#>>'{value,leaseUntil}' IS NULL)
    SELECT *,sent+interval '90 days'<=now() expired FROM messages r
      WHERE sent+interval '30 days'<=now() AND (document#>>'{value,text}'<>''
        OR (sent+interval '90 days'<=now() AND document#>>'{value,recipient}'<>''))
        AND ${held} ORDER BY sent LIMIT 100`);
  if (apply) for (const row of emails.rows) {
    const message = object(row.document.value);
    message.text = ""; message.excludesOrderNotes = true;
    if (row.expired) {
      // Retain an opaque idempotency receipt, never put sent work back in the queue.
      row.document.value = { id: message.id, key: message.key, status: "sent", storeId: message.storeId,
        orderId: message.orderId, sequence: message.sequence, text: "", recipient: "", excludesOrderNotes: true };
      await db.query("DELETE FROM ordering_entity_email_index WHERE id=$1 AND status='sent'", [message.id]);
      await invalidate(db, "store", row.store_id);
    }
    await save(db, row);
  }
  const push = await db.query<{ id: string }>(`SELECT r.id FROM ordering_entity_records r
    JOIN ordering_entity_retention_clock c ON c.kind='push' AND c.id=r.id
    WHERE namespace='ordering-orderPush-messages' AND c.stamp IN ('sent','skipped')
    AND c.stamp=r.document#>>'{value,status}' AND c.observed_at+interval '90 days'<=now()
    AND document#>>'{value,claim}' IS NULL AND document#>>'{value,leaseUntil}' IS NULL AND ${held}
    ORDER BY c.observed_at LIMIT 100`);
  if (apply && push.rows.length) {
    const ids = push.rows.map(row => row.id);
    await db.query("DELETE FROM ordering_entity_push_index WHERE id=ANY($1)", [ids]);
    await db.query("DELETE FROM ordering_entity_records WHERE namespace='ordering-orderPush-messages' AND id=ANY($1)", [ids]);
    await db.query("DELETE FROM ordering_entity_retention_clock WHERE kind='push' AND id=ANY($1)", [ids]);
  }
  const phones = await db.query(`${apply ? "DELETE" : "SELECT 1"} FROM phone_verifications p
    WHERE greatest(created_at,consumed_at)+interval '90 days'<=now() AND expires_at<=now()
    AND status<>'uncertain' AND checking_at IS NULL
    AND NOT EXISTS(SELECT FROM customer_retention t WHERE held AND t.user_id::text=p.customer_id)`);
  const carts = await db.query(`${apply ? "DELETE" : "SELECT 1"} FROM pizzaos_assisted_carts a
    WHERE expires_at<=now() AND NOT EXISTS(SELECT FROM customer_retention WHERE held AND user_id::text=a.customer_id)`);
  return { emailBodies: emails.rows.length, emailReceipts: emails.rows.filter(r => r.expired).length,
    push: push.rows.length, phones: phones.rowCount ?? 0, assisted: carts.rowCount ?? 0 };
}

export async function expireCoupons(db: PoolClient, apply: boolean) {
  const coupons = await db.query<RecordRow & { store_id: string }>(`SELECT * FROM ordering_entity_records r
    WHERE namespace='ordering-coupon' AND document#>>'{value,public}'='false'
      AND jsonb_array_length(document#>'{value,customerIds}')>0
      AND ((document#>>'{value,endsAt}')::timestamptz+interval '12 months'<=now()
        OR (document#>>'{value,globalLimit}'='1' AND EXISTS (SELECT FROM ordering_entity_coupon_uses u
          JOIN ordering_entity_note_retention n ON n.order_id=u.order_id AND n.store_id=u.store_id
          WHERE u.store_id=r.store_id AND u.coupon_id=r.document#>>'{value,id}' AND state='consumed'
            AND n.closed_at+interval '12 months'<=now())))
      AND NOT EXISTS(SELECT FROM ordering_entity_coupon_uses u LEFT JOIN order_note_holds h ON h.order_id=u.order_id
        WHERE u.coupon_id=r.document#>>'{value,id}' AND u.store_id=r.store_id AND (u.state='reserved' OR h.order_id IS NOT NULL))
      AND NOT EXISTS(SELECT FROM customer_retention t WHERE held AND (r.document#>'{value,customerIds}') ? t.user_id::text)
    LIMIT 100`);
  if (apply) for (const row of coupons.rows) {
    const coupon = object(row.document.value);
    coupon.active = false; coupon.customerIds = []; coupon.revision = Number(coupon.revision) + 1;
    await save(db, row);
    await invalidate(db, "store", row.store_id);
  }
  return coupons.rows.length;
}
