import type { CustomerBilling, CustomerFieldChange, CustomerAccountProfile, CustomerProfileMutation, IndividualActor, PhoneVerificationChannel } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { OrderingError } from "../ordering-service";
import { consumePhoneVerification, normalizePhone } from "../phone-verification";

export const customerProfileSchemaSql = `
CREATE TABLE IF NOT EXISTS customer_profiles(customer_id text PRIMARY KEY,birth_date date,billing jsonb);
CREATE TABLE IF NOT EXISTS customer_profile_audit(id bigserial PRIMARY KEY,customer_id text NOT NULL,actor_id text NOT NULL,store_id text,previous_birth_date date,birth_date date,created_at timestamptz NOT NULL);
`;
export interface CustomerProfileAudit { actorId: string; storeId: string | null; previousBirthDate: string | null; birthDate: string | null; at: string; }
export interface CustomerProfileDocument { profile: CustomerAccountProfile; audit: CustomerProfileAudit[]; phoneVerification?: { id?: string; expected: string; value: string }; }
export interface CustomerProfileRepository {
  read(customerId: string, fallback: IndividualActor): Promise<CustomerAccountProfile>;
  transact<T>(customerId: string, fallback: IndividualActor, work: (document: CustomerProfileDocument) => T | Promise<T>): Promise<T>;
}
export interface CustomerProfileService {
  get(actor: IndividualActor | null): Promise<CustomerAccountProfile>;
  save(actor: IndividualActor | null, input: CustomerProfileMutation): Promise<CustomerAccountProfile>;
  correctBirthDate(actor: IndividualActor | null, storeId: string, customerId: string, change: CustomerFieldChange<string | null>): Promise<CustomerAccountProfile>;
}
export interface CustomerProfileOptions {
  repository: CustomerProfileRepository;
  authorizeCorrection?: (actor: IndividualActor, storeId: string, customerId: string) => Promise<void>;
  onBirthDateChanged?: (customerId: string) => Promise<void>;
  now?: () => Date;
}
const empty = (actor: IndividualActor): CustomerAccountProfile => ({ name: actor.name, email: actor.email, phone: "", birthDate: null, billing: null });
function failure(code: "invalid_input" | "revision_conflict" | "unauthorized" | "forbidden" | "not_found", message: string): never { throw new OrderingError(code, message); }
function user(actor: IndividualActor | null): IndividualActor { if (!actor) failure("unauthorized", "Accedi per gestire il profilo."); return actor; }
function plain(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (plain(value)) return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}
function change(value: unknown): asserts value is CustomerFieldChange<unknown> {
  if (!plain(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value, "expected") || !Object.hasOwn(value, "value")) failure("invalid_input", "Modifica del profilo non valida.");
}
function text(value: unknown, required = true, max = 100): asserts value is string {
  if (typeof value !== "string" || value.length > max || required && !value.trim()) failure("invalid_input", "Controlla i dati del profilo.");
}
function birth(value: unknown, now: Date): asserts value is string | null {
  if (value === null) return;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value || value > now.toISOString().slice(0, 10)) failure("invalid_input", "Inserisci una data di nascita valida.");
}
function billing(value: unknown): asserts value is CustomerBilling | null {
  if (value === null) return;
  const keys = ["kind", "name", "taxCode", "vatNumber", "address", "postalCode", "city", "province", "recipientCode", "pec"];
  if (!plain(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key)) || value.kind !== "private" && value.kind !== "company") failure("invalid_input", "Controlla i dati di fatturazione.");
  for (const key of keys.filter(key => key !== "kind")) text(value[key], ["name", "address", "city"].includes(key), 250);
  if (!/^\d{5}$/.test(String(value.postalCode)) || !/^[A-Z]{2}$/.test(String(value.province)) || value.kind === "private" && !/^[A-Z0-9]{16}$/.test(String(value.taxCode)) || value.kind === "company" && !/^\d{11}$/.test(String(value.vatNumber)) || value.kind === "company" && value.taxCode !== "" && !/^(?:[A-Z0-9]{16}|\d{11})$/.test(String(value.taxCode)) || value.recipientCode !== "" && !/^[A-Z0-9]{7}$/.test(String(value.recipientCode)) || value.pec !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value.pec))) failure("invalid_input", "Controlla i dati di fatturazione.");
}
function apply<T>(current: T, input: CustomerFieldChange<T>): T {
  if (stable(current) === stable(input.value)) return current;
  if (stable(current) !== stable(input.expected)) failure("revision_conflict", "Il dato è cambiato altrove. Le tue modifiche sono conservate.");
  return structuredClone(input.value);
}
function mutation(value: unknown, now: Date): CustomerProfileMutation {
  if (!plain(value) || !Object.keys(value).some(key => ["name", "phone", "birthDate", "billing"].includes(key)) || Object.keys(value).some(key => !["name", "phone", "birthDate", "confirmBirthDate", "billing", "phoneVerificationId"].includes(key)) || value.confirmBirthDate !== undefined && typeof value.confirmBirthDate !== "boolean"
    || value.phoneVerificationId !== undefined && (typeof value.phoneVerificationId !== "string" || value.phoneVerificationId.length > 200 || !value.phone)) failure("invalid_input", "Modifica del profilo non valida.");
  for (const key of ["name", "phone", "birthDate", "billing"] as const) {
    const field = value[key]; if (field === undefined) continue; change(field);
    if (key === "name" || key === "phone") { text(field.expected, false); text(field.value); }
    else if (key === "birthDate") { birth(field.expected, now); birth(field.value, now); }
    else { billing(field.expected); billing(field.value); }
  }
  return value as CustomerProfileMutation;
}
export function createCustomerProfileService(options: CustomerProfileOptions): CustomerProfileService {
  const now = options.now ?? (() => new Date());
  return {
    get: async actor => { const customer = user(actor); return options.repository.read(customer.id, customer); },
    async save(actor: IndividualActor | null, raw: CustomerProfileMutation) {
      const customer = user(actor);
      const input = mutation(raw, now());
      const saved = await options.repository.transact(customer.id, customer, document => {
        const profile = document.profile;
        if (input.name) profile.name = apply(profile.name, { ...input.name, value: input.name.value.trim() });
        if (input.phone) {
          const value = input.phoneVerificationId ? normalizePhone(input.phone.value) : input.phone.value.trim();
          const previous = profile.phone;
          profile.phone = apply(profile.phone, { ...input.phone, value });
          if (previous !== profile.phone) {
            document.phoneVerification = { id: input.phoneVerificationId, expected: input.phone.expected, value: profile.phone };
            if (profile.phoneVerificationStatus !== undefined || input.phoneVerificationId) profile.phoneVerificationStatus = "verified";
          }
        }
        if (input.billing) profile.billing = apply(profile.billing, input.billing);
        if (input.birthDate) {
          if (profile.birthDate !== null && profile.birthDate !== input.birthDate.value) failure("forbidden", "La data confermata può essere corretta dalla pizzeria.");
          if (profile.birthDate === null && input.birthDate.value !== null && !input.confirmBirthDate) failure("invalid_input", "Conferma la data di nascita prima di salvarla.");
          const previousBirthDate = profile.birthDate;
          profile.birthDate = apply(profile.birthDate, input.birthDate);
          if (previousBirthDate !== profile.birthDate) document.audit.push({ actorId: customer.id, storeId: null, previousBirthDate, birthDate: profile.birthDate, at: now().toISOString() });
        }
        return structuredClone(profile);
      });
      if (input.birthDate) await options.onBirthDateChanged?.(customer.id);
      return saved;
    },
    async correctBirthDate(actor, storeId, customerId, input) {
      const operator = user(actor); change(input); birth(input.expected, now()); birth(input.value, now());
      if (!options.authorizeCorrection) failure("forbidden", "Non puoi correggere questo profilo.");
      const saved = await options.repository.transact(customerId, { id: customerId, name: "", email: "" }, async document => {
        await options.authorizeCorrection?.(operator, storeId, customerId);
        const previousBirthDate = document.profile.birthDate;
        document.profile.birthDate = apply(previousBirthDate, input);
        if (previousBirthDate !== document.profile.birthDate) document.audit.push({ actorId: operator.id, storeId, previousBirthDate, birthDate: document.profile.birthDate, at: now().toISOString() });
        return structuredClone(document.profile);
      });
      await options.onBirthDateChanged?.(customerId); return saved;
    }
  };
}
export function createMemoryCustomerProfiles(initial: Record<string, CustomerAccountProfile> = {}): CustomerProfileRepository {
  const records = new Map(Object.entries(initial).map(([id, profile]) => [id, { profile: structuredClone(profile), audit: [] as CustomerProfileAudit[] }]));
  const locks = new Map<string, Promise<void>>();
  return {
    async read(id, fallback) { await locks.get(id); return structuredClone(records.get(id)?.profile ?? empty(fallback)); },
    async transact(id, fallback, work) {
      const prior = locks.get(id) ?? Promise.resolve(); let release = () => {};
      const lock = new Promise<void>(resolve => { release = resolve; }); locks.set(id, prior.then(() => lock)); await prior;
      try { const document = structuredClone(records.get(id) ?? { profile: empty(fallback), audit: [] }); const result = await work(document); records.set(id, document); return result; }
      finally { release(); }
    }
  };
}
async function load(connection: Pick<PoolClient, "query">, id: string, fallback: IndividualActor, emailAccessEnabled: boolean): Promise<CustomerAccountProfile> {
  const saved = await connection.query<{ name: string | null; email: string; phone: string | null; phoneVerificationStatus: "legacy" | "verified" | "missing" | null; birthDate: string | null; billing: CustomerBilling | null; accessMethods: "google"[] }>(`SELECT u.name,u.email,c.phone,c.verification_status AS "phoneVerificationStatus",p.birth_date::text AS "birthDate",p.billing,ARRAY(SELECT DISTINCT a.provider FROM accounts a WHERE a."userId"=u.id AND a.provider='google') AS "accessMethods" FROM users u LEFT JOIN customer_profiles p ON p.customer_id=u.id::text LEFT JOIN customer_ordering_contacts c ON c.customer_id=u.id::text WHERE u.id::text=$1`, [id]);
  const row = saved.rows[0]; if (!row) failure("not_found", "Account non disponibile.");
  return { name: row.name ?? fallback.name, email: row.email, phone: row.phone ?? "", phoneVerificationStatus: row.phoneVerificationStatus ?? "missing", birthDate: row.birthDate ?? null, billing: row.billing ?? null, accessMethods: [...row.accessMethods, ...(emailAccessEnabled ? ["email" as const] : [])] };
}
export function createPostgresCustomerProfiles(pool: Pool, options: { environment: "test" | "production"; emailAccessEnabled?: boolean; superadminEmails?: string[]; phoneVerificationChannels?: () => Promise<PhoneVerificationChannel[]>; now?: () => Date }): CustomerProfileRepository {
  return {
    async read(id, fallback) {
      const profile = await load(pool, id, fallback, options.emailAccessEnabled === true);
      return options.phoneVerificationChannels ? { ...profile, phoneVerificationChannels: await options.phoneVerificationChannels() } : profile;
    },
    async transact(id, fallback, work) {
      // Resolve public capability metadata before acquiring the transaction connection.
      const channels = await options.phoneVerificationChannels?.();
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-profile:${id}`]);
        const identity = await connection.query("SELECT id FROM users WHERE id::text=$1 FOR UPDATE", [id]);
        if (!identity.rowCount) failure("not_found", "Account non disponibile.");
        const document: CustomerProfileDocument = { profile: await load(connection, id, fallback, options.emailAccessEnabled === true), audit: [] };
        if (channels) document.profile.phoneVerificationChannels = channels;
        const before = stable(document.profile); const previousPhone = document.profile.phone;
        const result = await work(document);
        if (document.profile.phone !== previousPhone) {
          await consumePhoneVerification(connection, id, document.phoneVerification?.expected ?? previousPhone, document.profile.phone, options.environment, document.phoneVerification?.id, options.now?.());
          document.profile.phoneVerificationStatus = "verified";
        }
        // A correction must retain its operator permission and customer relationship
        // until commit, including when another request revokes them concurrently.
        for (const audit of document.audit.filter(item => item.storeId !== null)) {
          const storeId = audit.storeId;
          await connection.query("INSERT INTO ordering_entity_resources(namespace,id) VALUES('ordering-access',$1) ON CONFLICT DO NOTHING", [storeId]);
          await connection.query("SELECT id FROM ordering_entity_resources WHERE namespace='ordering-access' AND id=$1 FOR SHARE", [storeId]);
          await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:preferences:${JSON.stringify([storeId, id])}`]);
          const actorEmail = (await connection.query<{ email: string }>("SELECT email FROM users WHERE id::text=$1", [audit.actorId])).rows[0]?.email.toLowerCase();
          const privileged = actorEmail && options.superadminEmails?.some(email => email.toLowerCase() === actorEmail);
          const member = actorEmail && (await connection.query("SELECT 1 FROM ordering_entity_records WHERE namespace='ordering-memberships' AND store_id=$1 AND lower(document->'value'->>'email')=$2 LIMIT 1", [storeId, actorEmail])).rowCount;
          if (!privileged && !member) failure("forbidden", "Non hai più accesso a questa sede.");
          const relationship = await connection.query(`SELECT 1 FROM (
            SELECT customer_id FROM ordering_entity_order_index WHERE store_id=$1 AND customer_id=$2
            UNION SELECT customer_id FROM ordering_entity_records WHERE namespace='ordering-customerMemberships' AND store_id=$1 AND customer_id=$2
            UNION SELECT document->>'customerId' FROM customer_engagement_documents WHERE kind='preferences' AND document->>'storeId'=$1 AND document->>'customerId'=$2 AND (document#>>'{preferences,email}'='true' OR document#>>'{preferences,push}'='true')
          ) linked LIMIT 1`, [storeId, id]);
          if (!relationship.rowCount) failure("forbidden", "Il cliente non è più collegato alla sede.");
        }
        await connection.query("UPDATE users SET name=$2 WHERE id::text=$1", [id, document.profile.name]);
        if (document.profile.phone) await connection.query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES($1,$2,$3) ON CONFLICT(customer_id) DO UPDATE SET phone=EXCLUDED.phone,verification_status=EXCLUDED.verification_status", [id, document.profile.phone, document.profile.phoneVerificationStatus ?? "missing"]);
        await connection.query("INSERT INTO customer_profiles(customer_id,birth_date,billing) VALUES($1,$2,$3::jsonb) ON CONFLICT(customer_id) DO UPDATE SET birth_date=EXCLUDED.birth_date,billing=EXCLUDED.billing", [id, document.profile.birthDate, document.profile.billing === null ? null : JSON.stringify(document.profile.billing)]);
        for (const audit of document.audit) await connection.query("INSERT INTO customer_profile_audit(customer_id,actor_id,store_id,previous_birth_date,birth_date,created_at) VALUES($1,$2,$3,$4,$5,$6)", [id, audit.actorId, audit.storeId, audit.previousBirthDate, audit.birthDate, audit.at]);
        if (stable(document.profile) !== before) await connection.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES('customer',$1,'access','customer-profile') ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='customer-profile'", [id]);
        await connection.query("COMMIT"); return result;
      } catch (error) { await connection.query("ROLLBACK"); throw error; } finally { connection.release(); }
    }
  };
}
export function registerCustomerProfileRoutes(app: FastifyInstance, options: { profiles: CustomerProfileService; authenticate(request: FastifyRequest): Promise<IndividualActor | null> }) {
  app.get("/v1/pilot/customer-profile", async (request, reply) => { reply.header("cache-control", "no-store"); return options.profiles.get(await options.authenticate(request)); });
  app.patch<{ Body: CustomerProfileMutation }>("/v1/pilot/customer-profile", { bodyLimit: 8192 }, async (request, reply) => { reply.header("cache-control", "no-store"); return options.profiles.save(await options.authenticate(request), request.body); });
}
