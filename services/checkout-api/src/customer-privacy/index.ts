import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { IndividualActor, PrivacyCase, PrivacyIntent, PrivacyReceipt } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import { admitRuntimeJobBatch } from "../jobs/admission";
import type { DurableAdmission } from "../jobs/contract";
import { planRuntimeJobs } from "../jobs/planner";
import { exportCustomer, receiptFields } from "./export";

interface Options {
  pool: Pool;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  superadmins: string[];
  admission: DurableAdmission;
}

function invalid(): never { throw new OrderingError("invalid_input", "Controlla ambito e conferme della richiesta."); }
function conflict(): never { throw new OrderingError("revision_conflict", "La richiesta è cambiata. Rileggi lo stato prima di proseguire."); }
function uuid(value: unknown) {
  return typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
}
function intent(input: unknown): PrivacyIntent {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid();
  const data = input as Record<string, unknown>;
  if (!uuid(data.requestId) || typeof data.expectedCustomerId !== "string"
    || data.storeId !== null && (typeof data.storeId !== "string" || !data.storeId.trim() || data.storeId.length > 200)) invalid();
  if (data.kind === "erase") {
    if (Object.keys(data).length !== 6 || data.forfeitPointsAndCoupons !== true
      || data.confirmScope !== (data.storeId === null ? "account" : "store")) invalid();
  } else if (data.kind !== "assistance" || Object.keys(data).length !== 4) invalid();
  return input as PrivacyIntent;
}

async function stopRenewals(db: PoolClient, id: string, input: PrivacyIntent, admission: DurableAdmission) {
  // Same marker and planner as the membership service. No Stripe calls under locks.
  const changed = await db.query(`UPDATE ordering_entity_records SET version=version+1,
    document=jsonb_set(document,'{value,cancelRequestId}',to_jsonb($3::text))
    WHERE namespace='ordering-customerMemberships' AND customer_id=$1 AND document#>>'{value,customerId}'=$1
      AND document#>>'{value,storeId}'=store_id AND ($2::text IS NULL OR store_id=$2)
      AND document#>>'{value,plan,recurring}'='true' AND document#>>'{value,status}' IN ('active','pending','past_due')
      AND document#>>'{value,cancelAtPeriodEnd}' IS DISTINCT FROM 'true'
      AND document#>>'{value,cancelRequestId}' IS NULL RETURNING document->'value' AS member`,
    [id, input.storeId, input.requestId]);
  const jobs = planRuntimeJobs({ customerMemberships: changed.rows.map(row => row.member) }, new Date());
  await admitRuntimeJobBatch(db, jobs, { admission });
}

async function submit(db: PoolClient, customer: IndividualActor, input: PrivacyIntent, admission: DurableAdmission) {
  const prior = (await db.query<PrivacyReceipt>(`SELECT ${receiptFields} FROM customer_privacy_requests r
    WHERE user_id::text=$1 AND (id=$2 OR $2=ANY(aliases) OR (status<>'done' AND kind=$3 AND store_id IS NOT DISTINCT FROM $4))
    ORDER BY (id=$2 OR $2=ANY(aliases)) DESC LIMIT 1`, [customer.id, input.requestId, input.kind, input.storeId])).rows[0];
  if (prior) {
    if (prior.kind !== input.kind || prior.storeId !== input.storeId) conflict();
    if (prior.id !== input.requestId) await db.query(
      "UPDATE customer_privacy_requests SET aliases=array_append(aliases,$2) WHERE id=$1 AND NOT ($2=ANY(aliases))",
      [prior.id, input.requestId]);
    return prior;
  }
  if (input.storeId !== null && !(await db.query(`SELECT FROM ordering_entity_records
    WHERE namespace='ordering-stores' AND id=$1`, [input.storeId])).rowCount) invalid();
  const support = input.kind === "assistance";
  const result = await db.query<PrivacyReceipt>(`INSERT INTO customer_privacy_requests AS r(id,user_id,store_id,kind,status,reason)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING ${receiptFields}`,
    [input.requestId, customer.id, input.storeId, input.kind, support ? "review" : "queued", support ? "assistance" : null]);
  if (!result.rowCount) conflict();
  if (!support) {
    await stopRenewals(db, customer.id, input, admission);
    const preferences = await db.query<{ id: string }>(`SELECT id FROM customer_engagement_documents
      WHERE kind='preferences' AND document->>'customerId'=$1 AND ($2::text IS NULL OR document->>'storeId'=$2) ORDER BY id`,
      [customer.id, input.storeId]);
    for (const row of preferences.rows) await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      ["customer-engagement:preferences:" + row.id]);
    // Stop all optional processing at admission, even if a dispute delays physical erasure.
    await db.query(`UPDATE customer_engagement_documents SET document=jsonb_set(
      jsonb_set(document,'{preferences}', (document->'preferences') ||
        '{"email":false,"push":false,"profiling":false,"birthday":null}'::jsonb),
      '{history}',coalesce(document->'history','[]') || jsonb_build_array(jsonb_build_object(
        'actorId',$1::text,'at',now(),'version',document->'version',
        'changes','{"email":false,"push":false,"profiling":false,"birthday":false}'::jsonb))),updated_at=now()
      WHERE kind='preferences' AND document->>'customerId'=$1 AND ($2::text IS NULL OR document->>'storeId'=$2)`,
      [customer.id, input.storeId]);
    await db.query(`UPDATE realtime_revisions SET revision=revision+1 WHERE scope_kind='customer' AND scope_id=$1`, [customer.id]);
  }
  return result.rows[0];
}

export function registerCustomerPrivacy(app: FastifyInstance, options: Options) {
  const path = "/v1/pilot/customer-privacy";
  const admin = "/v1/pilot/restaurant-onboarding/platform/privacy";
  async function transaction<T>(request: FastifyRequest, expected: unknown, work: (db: PoolClient, user: IndividualActor) => Promise<T>) {
    const actor = await options.authenticate(request);
    if (!actor) throw new OrderingError("unauthorized", "Accedi per continuare.");
    const privileged = request.routeOptions.url === admin;
    if (privileged ? !options.superadmins.some(email => email.toLowerCase() === actor.email.toLowerCase()) : expected !== actor.id)
      throw new OrderingError("forbidden", "Accesso non consentito.");
    const db = await options.pool.connect();
    const write = request.method === "POST";
    try {
      await db.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await db.query("SET LOCAL lock_timeout='3s'");
      if (write && !privileged) {
        const control = await db.query("SELECT rollback_open FROM ordering_storage_control WHERE id=1 AND mode='entities' AND NOT writes_paused FOR UPDATE");
        if (!control.rowCount) throw new OrderingError("service_unavailable", "Servizio temporaneamente non disponibile.");
        if (control.rows[0].rollback_open) await db.query("INSERT INTO ordering_entity_write_receipts DEFAULT VALUES");
      }
      const account = await db.query("SELECT id FROM users WHERE id::text=$1 AND lower(email)=lower($2)" + (write ? " FOR UPDATE" : ""), [actor.id, actor.email]);
      if (!account.rowCount) throw new OrderingError("unauthorized", "Accedi nuovamente.");
      const result = await work(db, actor);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally { db.release(); }
  }
  app.get<{ Querystring: { expectedCustomerId?: string } }>(path, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    return transaction(request, request.query.expectedCustomerId, (db, user) => exportCustomer(db, user.id));
  });
  app.post(path, { bodyLimit: 2048 }, async request => {
    const input = intent(request.body);
    return transaction(request, input.expectedCustomerId, (db, user) => submit(db, user, input, options.admission));
  });
  app.route({ method: ["GET", "POST"], url: admin, bodyLimit: 1024, async handler(request, reply) {
    reply.header("Cache-Control", "private, no-store");
    return transaction(request, null, async db => {
      if (request.method === "POST") {
        const input = request.body as Record<string, unknown> | null;
        if (!input || !uuid(input.id) || input.expected !== "review" || Object.keys(input).length !== 2) invalid();
        const closed = await db.query(`UPDATE customer_privacy_requests SET status='done',checked_at=now()
          WHERE id=$1 AND status='review' AND kind='assistance'`, [input.id]);
        if (!closed.rowCount) conflict();
      }
      return (await db.query<PrivacyCase>(`SELECT ${receiptFields},u.email,r.reason FROM customer_privacy_requests r
        JOIN users u ON u.id=r.user_id WHERE r.status='review' ORDER BY r.created_at`)).rows;
    });
  } });
}
