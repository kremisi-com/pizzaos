import type { PoolClient } from "pg";
import type { PrivacyExport, PrivacyReceipt } from "@pizzaos/domain";

export const receiptFields = 'r.id,r.store_id AS "storeId",r.kind,r.status,r.created_at AS "createdAt"';

/** Explicit projections only. Shared orders never export another participant's cart or contacts. */
export async function exportCustomer(db: PoolClient, id: string): Promise<PrivacyExport> {
  const rows = async (sql: string) => (await db.query(sql, [id])).rows;
  const account = (await rows(`SELECT u.name AS nome,u.email,c.phone AS telefono,p.birth_date AS compleanno,
    p.billing AS fatturazione,p.birthday_platform AS "compleannoPizzaOS",p.birthday_stores AS "sediCompleanno",
    u.adult_declared_at AS "dichiarazioneMaggioreEtà",
    ARRAY(SELECT DISTINCT provider FROM accounts WHERE "userId"=u.id) AS accessi
    FROM users u LEFT JOIN customer_profiles p ON p.customer_id=u.id::text
    LEFT JOIN customer_ordering_contacts c ON c.customer_id=u.id::text WHERE u.id::text=$1`))[0];
  const data = {
    profilo: account,
    preferenzeAlimentari: await rows(`SELECT document->'value' AS preferenze FROM ordering_entity_records
      WHERE namespace='ordering-foodPreferences' AND customer_id=$1`),
    comunicazioni: await rows(`SELECT document->>'storeId' AS sede,document->'preferences' AS preferenze
      FROM customer_engagement_documents WHERE kind='preferences' AND document->>'customerId'=$1`),
    notifiche: await rows(`SELECT store_id AS sede,document#>'{value,active}' AS attive FROM ordering_entity_records
      WHERE namespace='ordering-orderPush-subscriptions' AND customer_id=$1`),
    ordini: await rows(`SELECT o.id,o.store_id AS sede,o.status AS stato,o.payment AS pagamento,
      r.document#>>'{value,createdAt}' AS data,r.document#>'{value,quote,totalCents}' AS "totaleCentesimi",
      CASE WHEN o.group_id IS NULL THEN r.document#>'{value,cart,address}' END AS indirizzo,
      CASE WHEN o.group_id IS NULL THEN r.document#>'{value,cart,lines}' END AS prodotti
      FROM ordering_entity_order_index o JOIN ordering_entity_records r ON r.namespace='ordering-orders'
        AND r.order_id=o.id AND r.store_id=o.store_id AND r.customer_id=o.customer_id WHERE o.customer_id=$1`),
    partecipazioni: await rows(`SELECT store_id AS sede,group_id AS gruppo,document#>'{value,lines}' AS prodotti
      FROM ordering_entity_records WHERE namespace='ordering-participant' AND document#>>'{value,actorId}'=$1`),
    anticipi: await rows(`SELECT store_id AS sede,group_id AS gruppo,document#>>'{value,status}' AS stato,
      document#>'{value,amountCents}' AS "importoCentesimi" FROM ordering_entity_records
      WHERE namespace='ordering-group-payment' AND document#>>'{value,kind}'='share' AND document#>>'{value,actor,id}'=$1`),
    punti: await rows(`SELECT store_id AS sede,balance_points AS saldo,held_points AS riservati
      FROM ordering_entity_wallet_totals WHERE customer_id=$1`),
    movimenti: await rows(`SELECT store_id AS sede,order_id AS ordine,document#>'{value,points}' AS punti,
      document#>>'{value,kind}' AS tipo,document#>>'{value,status}' AS stato FROM ordering_entity_records
      WHERE namespace='ordering-promotions-movements' AND customer_id=$1`),
    coupon: await rows(`SELECT store_id AS sede,document#>>'{value,code}' AS codice,document#>>'{value,endsAt}' AS scadenza
      FROM ordering_entity_records WHERE namespace='ordering-coupon' AND document#>'{value,customerIds}' ? $1`),
    piani: await rows(`SELECT store_id AS sede,document#>'{value,plan}' AS piano,document#>>'{value,status}' AS stato,
      document#>>'{value,startsAt}' AS inizio,document#>>'{value,endsAt}' AS scadenza,
      document#>'{value,cancelAtPeriodEnd}' AS "disdettaConfermata"
      FROM ordering_entity_records WHERE namespace='ordering-customerMemberships' AND customer_id=$1`)
  };
  const requests = (await db.query<PrivacyReceipt>(`SELECT ${receiptFields}, r.aliases FROM customer_privacy_requests r
    WHERE user_id::text=$1 ORDER BY created_at DESC`, [id])).rows;
  return { customerId: id, data, requests };
}
