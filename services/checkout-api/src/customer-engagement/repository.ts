import type { Pool } from "pg";
import { marketingNoticeVersion, orderingSubdomainForHost, storePromotionLinkPath } from "@pizzaos/domain";
import type { IndividualActor } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import { acquireOrderingResources } from "../entity-ordering-storage/resources";
import { mapRef } from "../entity-ordering-storage/records";
import { activePublicOffer, offerHash, promotionTargetsMenu, type OfferCollection } from "../store-promotions/state";
export interface CampaignPromotionTarget { destinationKey: string; url: string; }

export const engagementSchemaSql = `
CREATE TABLE IF NOT EXISTS customer_engagement_documents(kind text NOT NULL,id text NOT NULL,document jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(kind,id));
CREATE INDEX IF NOT EXISTS customer_engagement_kind ON customer_engagement_documents(kind);
CREATE INDEX IF NOT EXISTS customer_engagement_document_lookup ON customer_engagement_documents USING gin(document jsonb_path_ops);
`;
/** Each document is one preference, campaign, annual benefit or birthday configuration. */
export interface EngagementWriteGuard {
  storeId: string; operator?: IndividualActor; customerId?: string; birthday?: string; channel?: "email" | "push" | "any";
  profiling?: boolean; requireCompletion?: boolean;
  promotion?: { id: string; at(): Date };
  configurations?: { kind: string; value: object; initial?: object }[];
}
export class EngagementConsentChangedError extends OrderingError {
  constructor() { super("forbidden", "Le preferenze sono cambiate prima dell'invio."); }
}
export interface EngagementRepository {
  completed?(storeId: string, customerId: string): Promise<boolean>;
  read<T extends object>(kind: string, id: string, initial: T): Promise<T>;
  campaignPromotion?(storeId: string, promotionId: string, at: Date): Promise<CampaignPromotionTarget | null>;
  transact<T extends object, R>(kind: string, id: string, initial: T, work: (document: T, promotion?: CampaignPromotionTarget | null) => R | Promise<R>, guard?: EngagementWriteGuard): Promise<R>;
  list<T extends object>(kind: string): Promise<T[]>;
  find<T extends object>(kind: string, filter: Record<string, string>): Promise<T[]>;
}
function consentAllowed(value: unknown, guard: EngagementWriteGuard): boolean {
  if (!value || typeof value !== "object" || !("version" in value) || value.version !== marketingNoticeVersion || !("preferences" in value)) return false;
  const preference = value.preferences;
  if (!preference || typeof preference !== "object") return false;
  if (guard.profiling && (!("profiling" in preference) || preference.profiling !== true)) return false;
  if (guard.birthday && (!("birthday" in preference) || canonical(preference.birthday) !== canonical({ consent: true, dayMonth: guard.birthday }))) return false;
  const { channel } = guard;
  return channel === "any" ? "email" in preference && preference.email === true || "push" in preference && preference.push === true :
    !!channel && channel in preference && preference[channel as keyof typeof preference] === true;
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).filter(([, child]) => child !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
function answered(document: object | undefined) {
  return !!document && "version" in document && document.version === marketingNoticeVersion
    && "preferences" in document && !!document.preferences && typeof document.preferences === "object"
    && "answered" in document.preferences && document.preferences.answered === true;
}

export function createMemoryEngagementRepository(completed: (storeId: string, customerId: string) => boolean = () => false): EngagementRepository {
  const rows = new Map<string, object>(); const locks = new Map<string, Promise<void>>();
  return {
    async completed(storeId, customerId) { return completed(storeId, customerId); },
    async read(kind, id, initial) { const key = `${kind}:${id}`; await locks.get(key); return structuredClone((rows.get(key) ?? initial) as typeof initial); },
    async list<T extends object>(kind: string) { return [...rows.entries()].filter(([key]) => key.startsWith(`${kind}:`)).map(([, value]) => structuredClone(value) as T); },
    async find<T extends object>(kind: string, filter: Record<string, string>) { return [...rows.entries()].filter(([key, value]) => key.startsWith(`${kind}:`) && Object.entries(filter).every(([field, expected]) => field in value && value[field as keyof typeof value] === expected)).map(([, value]) => structuredClone(value) as T); },
    async transact(kind, id, initial, work, guard) {
      const key = `${kind}:${id}`;
      const preference = guard?.customerId && guard.channel ? `preferences:${JSON.stringify([guard.storeId, guard.customerId])}` : null;
      const configurations = guard?.configurations?.map(item => ({ key: `${item.kind}:${guard.storeId}`, value: item.value, initial: item.initial })) ?? [];
      const keys = [...new Set([key, ...(preference ? [preference] : []), ...configurations.map(item => item.key)])].sort();
      const before = Promise.all(keys.map(candidate => locks.get(candidate) ?? Promise.resolve())); let release = () => {};
      const waiting = new Promise<void>(resolve => { release = resolve; });
      for (const candidate of keys) locks.set(candidate, before.then(() => waiting)); await before;
      try {
        for (const configuration of configurations) {
          const resource = rows.get(configuration.key);
          const current = resource && "configuration" in resource ? resource.configuration : configuration.initial;
          if (current === undefined || canonical(current) !== canonical(configuration.value)) throw new OrderingError("revision_conflict", "Le impostazioni dell'automazione sono cambiate.");
        }
        if (guard?.requireCompletion && !answered(rows.get(key)) && !completed(guard.storeId, guard.customerId!)) throw new EngagementConsentChangedError();
        if (preference && guard?.channel && !consentAllowed(rows.get(preference), guard)) throw new EngagementConsentChangedError();
        const row = structuredClone((rows.get(key) ?? initial) as typeof initial); const result = await work(row); rows.set(key, row); return result;
      } finally { release(); }
    }
  };
}
export function createPostgresEngagementRepository(pool: Pool, options: { superadminEmails?: string[]; orderingDomain?: string } = {}): EngagementRepository {
  async function completed(db: Pick<Pool, "query">, storeId: string, customerId: string) {
    return !!(await db.query(`SELECT 1 FROM ordering_entity_order_index o
      JOIN ordering_entity_records r ON r.namespace='ordering-orders' AND r.id=o.id
      WHERE o.store_id=$1 AND o.customer_id=$2 AND o.status='completed'
      AND (r.document#>>'{value,operator}') IS NULL
      AND (r.document#>>'{value,simulatedCard}') IS DISTINCT FROM 'true' LIMIT 1`, [storeId, customerId])).rowCount;
  }
  async function campaignPromotion(connection: Pick<Pool, "query">, storeId: string, promotionId: string, at: Date, lock = false): Promise<CampaignPromotionTarget | null> {
    if (!options.orderingDomain) return null;
    const result = await connection.query<{ store: OrderingState["stores"][string]; offers: OfferCollection | null }>(`
      SELECT s.document->'value' AS store, p.document->'value' AS offers
      FROM ordering_entity_records s
      LEFT JOIN ordering_entity_records p ON p.namespace='ordering-storeOffers' AND p.id=s.id
      WHERE s.namespace='ordering-stores' AND s.id=$1`, [storeId]);
    const entry = result.rows[0];
    const item = entry?.offers?.items.find(candidate => candidate.id === promotionId);
    const promotion = item?.published;
    if (!entry || !item || !promotion || entry.store.siteVisibility?.hidden || !activePublicOffer(item, at) || !promotionTargetsMenu(promotion, entry.store)) return null;
    const subdomain = entry.store.orderingSubdomain;
    const host = `${subdomain}.${options.orderingDomain}`;
    if (!subdomain || orderingSubdomainForHost(host, options.orderingDomain) !== subdomain) return null;
    const onboarding = await connection.query<{ published: boolean; adopting_existing_store: boolean }>(
      `SELECT published_at IS NOT NULL AS published, adopting_existing_store FROM pizzaos_restaurant_onboarding WHERE store_id=$1${lock ? " FOR SHARE" : ""}`, [storeId]);
    if (onboarding.rows.some(row => !row.adopting_existing_store && !row.published)) return null;
    const destinationKey = offerHash(promotion.kind === "category" ? ["category", promotion.categoryId] : ["offer", promotion.productId, promotion.offer]);
    return { destinationKey, url: `https://${host}${storePromotionLinkPath(storeId, promotionId)}` };
  }
  return {
    completed: (storeId, customerId) => completed(pool, storeId, customerId),
    ...(options.orderingDomain ? { campaignPromotion: (storeId: string, promotionId: string, at: Date) => campaignPromotion(pool, storeId, promotionId, at) } : {}),
    async read<T extends object>(kind: string, id: string, initial: T) { const result = await pool.query<{ document: T }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND id=$2", [kind, id]); return result.rows[0]?.document ?? structuredClone(initial); },
    async list<T extends object>(kind: string) { const result = await pool.query<{ document: T }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 ORDER BY id", [kind]); return result.rows.map(row => row.document); },
    async find<T extends object>(kind: string, filter: Record<string, string>) { const result = await pool.query<{ document: T }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND document @> $2::jsonb ORDER BY id", [kind, JSON.stringify(filter)]); return result.rows.map(row => row.document); },
    async transact(kind, id, initial, work, guard) {
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        const refs = guard ? [
          ...(guard.operator ? [{ namespace: "ordering-access", id: guard.storeId }] : []),
          ...(guard.promotion ? [mapRef("storeOffers", guard.storeId), mapRef("stores", guard.storeId)] : [])
        ] : [];
        await acquireOrderingResources(connection, refs.map(ref => ({ ref, mode: "shared" })));
        if (guard?.operator) {
          const email = guard.operator.email.trim().toLowerCase();
          const privileged = options.superadminEmails?.some(candidate => candidate.trim().toLowerCase() === email);
          const member = (await connection.query("SELECT 1 FROM ordering_entity_records WHERE namespace='ordering-memberships' AND store_id=$1 AND lower(document->'value'->>'email')=$2 LIMIT 1", [guard.storeId, email])).rowCount;
          if (!privileged && !member) throw new OrderingError("forbidden", "Non hai più accesso a questa sede.");
        }
        if (guard?.customerId && guard.channel) {
          const preferenceId = JSON.stringify([guard.storeId, guard.customerId]);
          await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:preferences:${preferenceId}`]);
          const preference = (await connection.query<{ document: unknown }>("SELECT document FROM customer_engagement_documents WHERE kind='preferences' AND id=$1", [preferenceId])).rows[0]?.document;
          if (!consentAllowed(preference, guard)) throw new EngagementConsentChangedError();
        }
        for (const configuration of [...(guard?.configurations ?? [])].sort((a, b) => a.kind.localeCompare(b.kind))) {
          await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`customer-engagement:${configuration.kind}:${guard!.storeId}`]);
          const resource = (await connection.query<{ document: { configuration?: object } }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND id=$2", [configuration.kind, guard!.storeId])).rows[0];
          if (canonical(resource?.document.configuration ?? configuration.initial) !== canonical(configuration.value)) throw new OrderingError("revision_conflict", "Le impostazioni dell'automazione sono cambiate.");
        }
        if (kind === "preferences" && "customerId" in initial && "storeId" in initial) {
          // Serialize even the first opt-in with erasure, before taking the preference lock.
          // The privacy writer and retention take this lock exclusively. A profile correction
          // can keep its own user lock while a consent revocation goes through.
          await connection.query("SELECT id FROM ordering_storage_control WHERE id=1 FOR SHARE");
          if (!(await connection.query("SELECT FROM users WHERE id::text=$1", [initial.customerId])).rowCount)
            throw new EngagementConsentChangedError();
          if ((await connection.query(`SELECT FROM customer_privacy_requests WHERE user_id::text=$1
            AND (store_id IS NULL OR store_id=$2) AND kind='erase' AND status<>'done'`, [initial.customerId, initial.storeId])).rowCount)
            throw new EngagementConsentChangedError();
        }
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-engagement:${kind}:${id}`]);
        const result = await connection.query<{ document: typeof initial }>("SELECT document FROM customer_engagement_documents WHERE kind=$1 AND id=$2 FOR UPDATE", [kind, id]);
        const document = result.rows[0]?.document ?? structuredClone(initial);
        if (guard?.requireCompletion && !answered(document) && !await completed(connection, guard.storeId, guard.customerId!)) {
          throw new OrderingError("forbidden", "Completa un ordine in questa pizzeria prima di scegliere le preferenze.");
        }
        const before = canonical(document);
        const promotion = guard?.promotion && options.orderingDomain
          ? await campaignPromotion(connection, guard.storeId, guard.promotion.id, guard.promotion.at(), true)
          : undefined;
        const output = await work(document, promotion);
        await connection.query("INSERT INTO customer_engagement_documents(kind,id,document) VALUES($1,$2,$3::jsonb) ON CONFLICT(kind,id) DO UPDATE SET document=EXCLUDED.document,updated_at=now()", [kind, id, JSON.stringify(document)]);
        if (!result.rows.length || canonical(document) !== before) {
          if ("storeId" in document && typeof document.storeId === "string") await connection.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES('store',$1,'promotions','customer-marketing') ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='customer-marketing'", [document.storeId]);
          if ("customerId" in document && typeof document.customerId === "string") await connection.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES('customer',$1,'access','customer-communications') ON CONFLICT(scope_kind,scope_id,topic) DO UPDATE SET revision=realtime_revisions.revision+1,value_hash='customer-communications'", [document.customerId]);
        }
        await connection.query("COMMIT"); return output;
      } catch (error) { await connection.query("ROLLBACK"); throw error; } finally { connection.release(); }
    }
  };
}
