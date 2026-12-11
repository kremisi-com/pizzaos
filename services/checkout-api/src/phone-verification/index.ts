import { createHash, randomUUID } from "node:crypto";
import type { IndividualActor, PhoneVerification, PhoneVerificationChannel, PhoneVerificationStart } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { OrderingError } from "../ordering-error";
import type { PhoneVerificationProvider } from "./provider";
import { normalizePhone } from "./phone";
export { phoneVerificationSchemaSql } from "./schema";
export { normalizePhone } from "./phone";
export { createTwilioVerificationProvider, readPhoneVerificationConfiguration } from "./provider";
export type { PhoneVerificationProvider } from "./provider";

interface Settings { maxDailyAttempts: number; monthlyBudgetCents: number; messageCostCents: number; }
export interface PhoneVerificationPolicy { assertEnabled(id: string, recipient?: string, connection?: PoolClient): Promise<Settings>; }
interface Row {
  id: string; customer_id: string; request_id: string; phone: string; expected_phone: string; channel: PhoneVerificationChannel;
  status: PhoneVerification["status"]; provider_id: string | null; environment: "test" | "production";
  created_at: Date; expires_at: Date; resend_at: Date; check_attempts: number; checking_at: Date | null;
  consumed_at: Date | null;
}
export interface PhoneVerificationService {
  start(actor: IndividualActor | null, input: PhoneVerificationStart, ip: string): Promise<PhoneVerification>;
  get(actor: IndividualActor | null, id: string): Promise<PhoneVerification>;
  check(actor: IndividualActor | null, id: string, code: string): Promise<PhoneVerification>;
}
const unavailable = (message: string): never => { throw new OrderingError("service_unavailable", message); };
function identity(actor: IndividualActor | null): IndividualActor {
  if (!actor) throw new OrderingError("unauthorized", "Accedi per verificare il telefono.");
  return actor;
}
function validId(value: unknown): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 200) throw new OrderingError("invalid_input", "Richiesta di verifica non valida.");
}
function view(row: Row, now: Date): PhoneVerification {
  return { id: row.id, phone: row.phone, expectedPhone: row.expected_phone, channel: row.channel,
    status: row.expires_at <= now && row.status === "pending" ? "expired" : row.status,
    expiresAt: row.expires_at.toISOString(), resendAt: row.resend_at.toISOString() };
}
async function transaction<T>(pool: Pool, work: (connection: PoolClient) => Promise<T>): Promise<T> {
  const connection = await pool.connect();
  try { await connection.query("BEGIN"); const result = await work(connection); await connection.query("COMMIT"); return result; }
  catch (error) { await connection.query("ROLLBACK"); throw error; } finally { connection.release(); }
}
async function contact(connection: Pick<PoolClient, "query">, customerId: string): Promise<string> {
  return (await connection.query<{ phone: string }>("SELECT phone FROM customer_ordering_contacts WHERE customer_id=$1", [customerId])).rows[0]?.phone ?? "";
}
async function readRow(connection: Pick<PoolClient, "query">, customerId: string, id: string): Promise<Row> {
  validId(id);
  const row = (await connection.query<Row>("SELECT * FROM phone_verifications WHERE id=$1", [id])).rows[0];
  if (!row || row.customer_id !== customerId) throw new OrderingError("forbidden", "Verifica non disponibile per questo account.");
  return row;
}
export function createPhoneVerificationService(options: { pool: Pool; integrations: PhoneVerificationPolicy; provider: PhoneVerificationProvider; environment: "test" | "production"; channels?: PhoneVerificationChannel[]; now?: () => Date }): PhoneVerificationService {
  const { pool, integrations, provider } = options;
  const now = options.now ?? (() => new Date());
  async function reconcile(customerId: string, id: string) {
    let row = await readRow(pool, customerId, id);
    if (row.checking_at && now().getTime() - row.checking_at.getTime() > 30_000 && row.status === "pending") {
      await pool.query("UPDATE phone_verifications SET status='uncertain' WHERE id=$1 AND status='pending' AND checking_at=$2", [row.id, row.checking_at]);
      row = await readRow(pool, customerId, id);
    }
    if (row.status === "uncertain" && row.provider_id && provider.status) {
      try {
        const status = await provider.status(row.provider_id);
        await pool.query("UPDATE phone_verifications SET status=$2,checking_at=NULL WHERE id=$1 AND status='uncertain'", [row.id, status]);
        row = await readRow(pool, customerId, id);
      } catch { /* An uncertain result remains explicit until a provider read confirms it. */ }
    }
    return row;
  }
  return {
    async start(actor, raw, ip) {
      const customer = identity(actor);
      if (!raw || typeof raw !== "object" || Object.keys(raw).some(key => !["requestId", "phone", "expectedPhone", "channel"].includes(key))) throw new OrderingError("invalid_input", "Richiesta di verifica non valida.");
      validId(raw.requestId);
      if (typeof raw.expectedPhone !== "string" || raw.expectedPhone.length > 100 || !["sms", "whatsapp"].includes(raw.channel) || options.channels && !options.channels.includes(raw.channel)) throw new OrderingError("invalid_input", "Canale o numero di verifica non valido.");
      const phone = normalizePhone(raw.phone); const at = now();
      const ipHash = createHash("sha256").update(ip).digest("hex");
      const reserved = await transaction(pool, async connection => {
        // A global budget lock also serializes all account/number/network limits.
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended('phone-verification:quotas',0))");
        const previous = (await connection.query<Row>("SELECT * FROM phone_verifications WHERE customer_id=$1 AND request_id=$2", [customer.id, raw.requestId])).rows[0];
        if (previous) {
          if (previous.phone !== phone || previous.expected_phone !== raw.expectedPhone || previous.channel !== raw.channel) throw new OrderingError("revision_conflict", "Questa richiesta riguarda già un altro numero o canale.");
          return { row: previous, send: false };
        }
        const settings = await integrations.assertEnabled("phone", phone, connection);
        if (settings.messageCostCents <= 0 || settings.monthlyBudgetCents <= 0 || settings.maxDailyAttempts <= 0) unavailable("Configura budget e limiti prima di inviare codici.");
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-profile:${customer.id}`]);
        if (await contact(connection, customer.id) !== raw.expectedPhone) throw new OrderingError("revision_conflict", "Il telefono è cambiato altrove. Rileggi il contatto salvato.");
        const recent = await connection.query("SELECT 1 FROM phone_verifications WHERE created_at>$1 AND (customer_id=$2 OR phone=$3 OR ip_hash=$4) LIMIT 1", [new Date(at.getTime() - 60_000), customer.id, phone, ipHash]);
        if (recent.rowCount) unavailable("Attendi un minuto prima di richiedere un altro codice.");
        const counts = (await connection.query<{ account: string; phone: string; network: string }>(`SELECT count(*) FILTER(WHERE customer_id=$2)::text AS account,count(*) FILTER(WHERE phone=$3)::text AS phone,count(*) FILTER(WHERE ip_hash=$4)::text AS network FROM phone_verifications WHERE created_at>=$1 AND (customer_id=$2 OR phone=$3 OR ip_hash=$4)`, [new Date(at.getTime() - 86_400_000), customer.id, phone, ipHash])).rows[0];
        if (counts && [counts.account, counts.phone, counts.network].some(value => Number(value) >= settings.maxDailyAttempts)) unavailable("Limite giornaliero di verifiche raggiunto. Riprova più tardi.");
        const month = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
        const spent = (await connection.query<{ cents: string }>("SELECT coalesce(sum(reserved_cents),0)::text AS cents FROM phone_verifications WHERE created_at>=$1", [month])).rows[0];
        if (Number(spent?.cents ?? 0) + settings.messageCostCents > settings.monthlyBudgetCents) unavailable("Budget delle verifiche esaurito. Contatta l’assistenza.");
        const result = await connection.query<Row>(`INSERT INTO phone_verifications(id,customer_id,request_id,phone,expected_phone,channel,status,environment,ip_hash,reserved_cents,created_at,expires_at,resend_at) VALUES($1,$2,$3,$4,$5,$6,'uncertain',$7,$8,$9,$10,$11,$12) RETURNING *`, [randomUUID(), customer.id, raw.requestId, phone, raw.expectedPhone, raw.channel, options.environment, ipHash, settings.messageCostCents, at, new Date(at.getTime() + 600_000), new Date(at.getTime() + 60_000)]);
        return { row: result.rows[0]!, send: true };
      });
      if (!reserved.send) return view(await reconcile(customer.id, reserved.row.id), at);
      try {
        // Recheck revocation immediately before the external effect; no provider call holds a SQL lock.
        await integrations.assertEnabled("phone", phone);
        const started = await provider.start(phone, raw.channel);
        await pool.query("UPDATE phone_verifications SET provider_id=$2,status='pending' WHERE id=$1 AND status='uncertain' AND provider_id IS NULL", [reserved.row.id, started.id]);
      } catch (error) {
        if (error instanceof OrderingError && error.code === "invalid_input") await pool.query("UPDATE phone_verifications SET status='failed' WHERE id=$1 AND provider_id IS NULL", [reserved.row.id]);
        // The reservation remains charged after errors: delivery may already have occurred.
        if (error instanceof OrderingError && error.code === "invalid_input") throw error;
      }
      return view(await readRow(pool, customer.id, reserved.row.id), now());
    },
    async get(actor, id) { return view(await reconcile(identity(actor).id, id), now()); },
    async check(actor, id, code) {
      const customer = identity(actor);
      if (typeof code !== "string" || !/^\d{4,10}$/.test(code)) throw new OrderingError("invalid_input", "Inserisci il codice ricevuto.");
      const reconciled = await reconcile(customer.id, id);
      if (reconciled.status === "approved") return view(reconciled, now());
      const row = await transaction(pool, async connection => {
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`phone-check:${id}`]);
        const current = await readRow(connection, customer.id, id);
        if (current.environment !== options.environment) unavailable("Verifica appartenente a un altro ambiente.");
        if (current.expires_at <= now()) throw new OrderingError("invalid_input", "Codice scaduto. Richiedine uno nuovo.");
        if (current.status !== "pending" || !current.provider_id || current.checking_at) unavailable("Esito della verifica da riconciliare prima di riprovare.");
        if (current.check_attempts >= 5) unavailable("Troppi tentativi. Richiedi un nuovo codice.");
        if (await contact(connection, customer.id) !== current.expected_phone) throw new OrderingError("revision_conflict", "Il telefono è cambiato altrove. La verifica precedente non può sostituirlo.");
        await integrations.assertEnabled("phone", current.phone, connection);
        const checkingAt = now();
        await connection.query("UPDATE phone_verifications SET check_attempts=check_attempts+1,checking_at=$2 WHERE id=$1", [id, checkingAt]);
        return { ...current, check_attempts: current.check_attempts + 1, checking_at: checkingAt };
      });
      let approved = false;
      try { await integrations.assertEnabled("phone", row.phone); approved = await provider.check(row.provider_id!, code); }
      catch {
        await pool.query("UPDATE phone_verifications SET status='uncertain' WHERE id=$1 AND status='pending' AND check_attempts=$2 AND checking_at=$3", [id, row.check_attempts, row.checking_at]);
        unavailable("Esito del controllo da verificare. Rileggi prima di riprovare.");
      }
      const result = await transaction(pool, async connection => {
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-profile:${customer.id}`]);
        if (approved && await contact(connection, customer.id) !== row.expected_phone) {
          await connection.query("UPDATE phone_verifications SET status='failed',checking_at=NULL WHERE id=$1 AND check_attempts=$2 AND checking_at=$3", [id, row.check_attempts, row.checking_at]);
          return null;
        }
        const updated = await connection.query<Row>("UPDATE phone_verifications SET status=CASE WHEN status='approved' THEN status ELSE $2 END,checking_at=NULL WHERE id=$1 AND check_attempts=$3 AND checking_at=$4 RETURNING *", [id, approved ? "approved" : "pending", row.check_attempts, row.checking_at]);
        return updated.rows[0] ?? readRow(connection, customer.id, id);
      });
      if (!result) throw new OrderingError("revision_conflict", "Il telefono è cambiato altrove. Le tue modifiche sono conservate.");
      if (!approved) throw new OrderingError("invalid_input", "Codice non corretto. Controlla il messaggio ricevuto.");
      return view(result, now());
    }
  };
}

/** Validate possession in the same transaction that writes the account contact. */
export async function consumePhoneVerification(connection: PoolClient, customerId: string, expectedPhone: string, phone: string, verificationId?: string, at: Date = new Date()): Promise<void> {
  if (!verificationId) throw new OrderingError("invalid_input", "Verifica il nuovo numero prima di salvarlo.");
  const row = await readRow(connection, customerId, verificationId);
  if (row.status !== "approved" || row.phone !== normalizePhone(phone) || row.expected_phone !== expectedPhone || row.expires_at <= at || row.consumed_at) throw new OrderingError("invalid_input", "Verifica il numero attuale prima di confermare.");
  await connection.query("UPDATE phone_verifications SET consumed_at=coalesce(consumed_at,now()) WHERE id=$1", [verificationId]);
}

export function registerPhoneVerificationRoutes(app: FastifyInstance, options: { verifications: PhoneVerificationService; authenticate(request: FastifyRequest): Promise<IndividualActor | null> }) {
  app.post<{ Body: PhoneVerificationStart }>("/v1/pilot/phone-verifications", { bodyLimit: 4096 }, async (request, reply) => {
    const network = request.headers["x-pizzaos-client-network"];
    const networkKey = typeof network === "string" && /^[a-f0-9]{64}$/.test(network) ? network : request.ip;
    reply.header("cache-control", "no-store"); return options.verifications.start(await options.authenticate(request), request.body, networkKey);
  });
  app.get<{ Params: { id: string } }>("/v1/pilot/phone-verifications/:id", async (request, reply) => {
    reply.header("cache-control", "no-store"); return options.verifications.get(await options.authenticate(request), request.params.id);
  });
  app.post<{ Params: { id: string }; Body: { code: string } }>("/v1/pilot/phone-verifications/:id/check", { bodyLimit: 1024 }, async (request, reply) => {
    if (!request.body || typeof request.body !== "object" || Object.keys(request.body).some(key => key !== "code")) throw new OrderingError("invalid_input", "Codice non valido.");
    reply.header("cache-control", "no-store"); return options.verifications.check(await options.authenticate(request), request.params.id, request.body.code);
  });
}
