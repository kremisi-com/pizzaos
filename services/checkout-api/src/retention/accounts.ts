import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type { OperationalEmailOptions } from "../operational-emails";
import { validRecipient } from "../operational-emails/validation";

export type Options = {
  apply: boolean; superadmins: string[]; mail?: OperationalEmailOptions;
  request?: { userId: number; email: string };
};
type Candidate = { id: number; email: string; warning_id: string | null; warned_at: Date | null; due: boolean };
type Notice = { id: number; email: string; claim: string };

export async function accounts(db: PoolClient, options: Options) {
  const { apply, request, superadmins, mail } = options;
  const notices: Notice[] = [];
  const counts = { warnings: 0, accounts: 0, protectedAccounts: 0, uncertain: 0, configurationMissing: 0 };
  const eligible = `SELECT u.id,u.email,t.warning_id,t.warned_at,
      t.active_at+interval '24 months'<=now() AND t.warned_at+interval '30 days'<=now() due
    FROM users u JOIN customer_retention t ON t.user_id=u.id
    WHERE (($1::integer IS NULL AND t.active_at+interval '23 months'<=now())
      OR (u.id=$1 AND lower(u.email)=lower($2)))
      AND NOT EXISTS (SELECT FROM customer_privacy_requests r WHERE r.user_id=u.id AND r.status<>'done')
      AND NOT t.held AND NOT EXISTS (SELECT FROM sessions s WHERE s."userId"=u.id AND expires>now())
      ORDER BY t.active_at,u.id`;
  const args = [request?.userId ?? null, request?.email ?? null];
  if (apply) {
    if (!(await db.query(eligible, args)).rows.length) return { counts, notices };
    await lockCustomers(db);
  }
  const candidates = await db.query<Candidate>(eligible, args);
  for (const user of candidates.rows) {
    if (!superadmins.length || superadmins.some(address => !validRecipient(address))) { counts.configurationMissing++; continue; }
    if (!validRecipient(user.email ?? "") || superadmins.includes(user.email.trim().toLowerCase())
      || await protectedIdentity(db, String(user.id), user.email)) { counts.protectedAccounts++; continue; }
    if (request || user.due && user.warned_at && user.warning_id) {
      counts.accounts++;
      if (apply) await erase(db, String(user.id), user.email);
    } else if (!user.warning_id) {
      counts.warnings++;
      if (!apply) continue;
      if (!mail?.sender || !mail.from || !(mail.mode === "live" && mail.environment === "production"
        || mail.mode === "test" && mail.testRecipients?.includes(user.email.trim().toLowerCase()))) {
        counts.configurationMissing++; continue;
      }
      const claim = randomUUID();
      await db.query("UPDATE customer_retention SET warning_id=$2 WHERE user_id=$1", [user.id, claim]);
      notices.push({ id: user.id, email: user.email, claim });
    } else if (!user.warned_at) counts.uncertain++;
  }
  return { counts, notices };
}

export async function lockCustomers(db: PoolClient) {
  await db.query(`LOCK TABLE users,sessions,accounts,customer_retention,customer_profiles,customer_profile_audit,
    customer_ordering_contacts,phone_verifications,customer_engagement_documents,pizzaos_assisted_carts,
    customer_privacy_requests,pizzaos_mcp_oauth_records,pizzaos_restaurant_onboarding,
    verification_token IN SHARE ROW EXCLUSIVE MODE`);
}

export async function protectedIdentity(db: PoolClient, id: string, email: string) {
  const result = await db.query(`SELECT 1 WHERE
    EXISTS (SELECT FROM pizzaos_restaurant_onboarding WHERE owner_id=$1 OR lower(owner_email)=lower($2))
    OR EXISTS (SELECT FROM ordering_entity_records WHERE
      (namespace IN ('ordering-memberships','ordering-delivery-riders') AND lower(document#>>'{value,email}')=lower($2))
      OR (customer_id=$1 AND namespace NOT IN ('ordering-foodPreferences','ordering-orderPush-subscriptions'))
      OR document#>>'{value,actorId}'=$1 OR document#>>'{value,hostId}'=$1
      OR document#>>'{value,actor,id}'=$1 OR document#>>'{value,payer,id}'=$1
      OR (document#>'{value,customerIds}') ? $1
      OR (document#>'{value,customers}') ? $1
      OR lower(document#>>'{value,recipient}')=lower($2))
    OR EXISTS (SELECT FROM ordering_entity_subscription_index s JOIN ordering_entity_push_index p ON s.id=p.subscription_id WHERE s.customer_id=$1)
    OR EXISTS (SELECT FROM ordering_entity_order_index WHERE customer_id=$1)
    OR EXISTS (SELECT FROM ordering_entity_wallet_totals WHERE customer_id=$1 AND (balance_points<>0 OR held_points<>0))
    OR EXISTS (SELECT FROM checkout_orders WHERE customer_id=$1)
    OR EXISTS (SELECT FROM customer_engagement_documents WHERE kind<>'preferences' AND
      (document->>'customerId'=$1 OR (document->'customerIds') ? $1 OR (document#>'{campaign,customerIds}') ? $1
       OR document->'deliveries' @> jsonb_build_array(jsonb_build_object('customerId',$1::text))))
    OR EXISTS (SELECT FROM phone_verifications WHERE customer_id=$1 AND (status='uncertain' OR checking_at IS NOT NULL OR expires_at>now()))
    OR EXISTS (SELECT FROM pizzaos_assisted_carts WHERE customer_id=$1 AND expires_at>now())
    OR EXISTS (SELECT FROM verification_token WHERE lower(identifier)=lower($2) AND expires>now())
    OR EXISTS (SELECT FROM pizzaos_mcp_oauth_records WHERE document->>'accountId'=$1 AND expires_at>now())`, [id, email]);
  return Boolean(result.rowCount);
}

export async function erase(db: PoolClient, id: string, email: string) {
  for (const table of ["customer_profiles","customer_profile_audit","customer_ordering_contacts","pizzaos_assisted_carts",
    "ordering_entity_subscription_index","ordering_entity_wallet_totals","checkout_idempotency"]) {
    await db.query("DELETE FROM " + table + " WHERE customer_id=$1", [id]);
  }
  await db.query("DELETE FROM ordering_entity_records WHERE customer_id=$1 AND namespace IN ('ordering-foodPreferences','ordering-orderPush-subscriptions')", [id]);
  await db.query("DELETE FROM verification_token WHERE lower(identifier)=lower($1)", [email]);
  await db.query("DELETE FROM pizzaos_mcp_oauth_records WHERE document->>'accountId'=$1", [id]);
  await db.query("DELETE FROM customer_engagement_documents WHERE kind='preferences' AND document->>'customerId'=$1", [id]);
  for (const table of ["realtime_grants","realtime_entity_grant_sources"]) {
    await db.query("DELETE FROM " + table + " WHERE (subject_kind='actor' AND subject_id=$1) OR (scope_kind='customer' AND scope_id=$2)", ["id:" + id, id]);
  }
  for (const table of ["realtime_revisions","realtime_entity_values"]) {
    await db.query("DELETE FROM " + table + " WHERE scope_kind='customer' AND scope_id=$1", [id]);
  }
  await db.query("DELETE FROM users WHERE id=$1", [id]);
}

export async function notify(pool: Pool, notices: Notice[], mail?: OperationalEmailOptions) {
  if (!mail?.sender || !mail.from) return 0;
  let confirmed = 0;
  for (const { id, email, claim } of notices) {
    if (!(await pool.query("SELECT FROM customer_retention t JOIN users u ON u.id=t.user_id WHERE t.user_id=$1 AND t.warning_id=$2 AND NOT t.held AND t.warned_at IS NULL AND u.email=$3", [id, claim, email])).rowCount) continue;
    if (mail.allowRecipient && !await mail.allowRecipient(email)) continue;
    await mail.sender.send({ to: email, from: mail.from, messageId: "<" + claim + "@pizzaos.invalid>",
      subject: "Il tuo account PizzaOS è inattivo",
      text: "Se vuoi mantenere il tuo account, accedi a PizzaOS entro 30 giorni. In caso contrario potremo cancellarlo dopo 24 mesi di inattività. Per assistenza scrivi a info@pizzaos.app." });
    confirmed += (await pool.query(`UPDATE customer_retention SET warned_at=clock_timestamp()
      WHERE user_id=$1 AND warning_id=$2 AND warned_at IS NULL AND NOT held
        AND EXISTS (SELECT FROM users WHERE id=$1 AND email=$3)`, [id, claim, email])).rowCount ?? 0;
  }
  return confirmed;
}
