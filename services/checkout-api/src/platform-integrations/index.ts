import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { IndividualActor, IntegrationSettings, IntegrationSettingsPatch, PlatformIntegration, PlatformIntegrations } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
export { platformLegacyOperationSchemaSql } from "./legacy-operations";

export const platformIntegrationSchemaSql = `
CREATE TABLE IF NOT EXISTS pizzaos_platform_integrations (
  id text PRIMARY KEY, settings jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pizzaos_platform_integration_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, integration_id text NOT NULL,
  actor_id text NOT NULL, changes jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pizzaos_platform_integration_operations (
  integration_id text NOT NULL, operation_key text NOT NULL, environment text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(integration_id,operation_key)
);
CREATE TABLE IF NOT EXISTS pizzaos_platform_integration_legacy_operations (
  integration_id text NOT NULL, operation_key text NOT NULL, PRIMARY KEY(integration_id,operation_key)
);`;

export interface PlatformIntegrationDefinition {
  id: string;
  label: string;
  requirements: string[];
  sandboxRequirements?: string[];
  defaults: IntegrationSettings;
}
export type PlatformIntegrationService = ReturnType<typeof createPlatformIntegrations>;
type Queryable = Pick<PoolClient, "query">;
const keys = ["mode", "testRecipients", "monthlyBudgetCents", "messageCostCents", "maxDailyAttempts"] as const;
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const plain = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
function invalid(): never { throw new OrderingError("invalid_input", "Configurazione integrazione non valida."); }
type PhoneProvider = NonNullable<PlatformIntegration["phoneProvider"]>;
function phoneProvider(id: string): PhoneProvider | undefined {
  return id === "meta_whatsapp" || id === "twilio_sms" ? id : undefined;
}
export function phonePolicyId(provider: PhoneProvider, storeId?: string) {
  if (storeId === undefined) return provider;
  if (typeof storeId !== "string" || !storeId.trim() || storeId.length > 200 || storeId.includes("\0")) invalid();
  return provider + "_" + Buffer.from(storeId).toString("base64url");
}
function scope(id: string) {
  if (typeof id !== "string") invalid();
  const match = /^(meta_whatsapp|twilio_sms)_([a-zA-Z0-9_-]+)$/.exec(id);
  if (!match) return { base: id };
  const storeId = Buffer.from(match[2], "base64url").toString();
  if (phonePolicyId(match[1] as PhoneProvider, storeId) !== id) invalid();
  return { base: match[1], storeId };
}
function validate(settings: IntegrationSettings, environment: "test" | "production", phone: boolean) {
  if (!["disabled", "testing", "live"].includes(settings.mode)
    || settings.mode === "live" && environment !== "production" || settings.mode === "testing" && environment !== "test" && !phone) invalid();
  if (!Array.isArray(settings.testRecipients) || settings.testRecipients.length > 200
    || settings.testRecipients.some(value => typeof value !== "string" || value.length > 254 || !value.trim() || value.includes("*"))) invalid();
  for (const key of ["monthlyBudgetCents", "messageCostCents", "maxDailyAttempts"] as const) {
    if (!Number.isSafeInteger(settings[key]) || settings[key] < 0 || settings[key] > 100_000_000) invalid();
  }
}

/** Authoritative policy; defaults are read-only until an intentional write occurs. */
export function createPlatformIntegrations(options: {
  storePolicies?: boolean; pool: Pool; environment: "test" | "production"; superadminEmails: string[]; definitions: PlatformIntegrationDefinition[];
}) {
  const definitions = new Map(options.definitions.map(definition => [definition.id, definition]));
  if (definitions.size !== options.definitions.length) throw new Error("Integrazioni duplicate.");
  function authorize(actor: IndividualActor | null): asserts actor is IndividualActor {
    if (!actor || !options.superadminEmails.includes(actor.email.toLowerCase())) throw new OrderingError("forbidden", "Funzione riservata al superadmin.");
  }
  function definition(id: string) {
    const { base, storeId } = scope(id);
    if (storeId && !options.storePolicies) invalid();
    const value = definitions.get(base);
    if (!value) throw new OrderingError("invalid_input", "Integrazione sconosciuta.");
    return value;
  }
  async function getSettings(id: string, connection: Queryable = options.pool): Promise<IntegrationSettings> {
    const current = definition(id);
    const { storeId } = scope(id);
    if (storeId) {
      const store = await connection.query("SELECT 1 FROM ordering_entity_records WHERE namespace='ordering-stores' AND id=$1 FOR KEY SHARE", [storeId]);
      if (!store.rowCount) invalid();
    }
    const saved = await connection.query<{ settings: IntegrationSettings }>("SELECT settings FROM pizzaos_platform_integrations WHERE id=$1", [id]);
    return structuredClone(saved.rows[0]?.settings ?? current.defaults);
  }
  function requirements(id: string, settings: IntegrationSettings) {
    const item = definition(id);
    const missing = [...(settings.mode === "testing" && options.environment === "production" && phoneProvider(item.id)
      ? item.sandboxRequirements ?? ["sandbox"] : item.requirements)];
    if (["phone", "meta_whatsapp", "twilio_sms"].includes(item.id)) {
      if (!settings.monthlyBudgetCents) missing.push("monthlyBudgetCents");
      if (!settings.messageCostCents) missing.push("messageCostCents");
      if (!settings.maxDailyAttempts) missing.push("maxDailyAttempts");
    }
    if (settings.mode === "testing" && id !== "stripe" && !settings.testRecipients.length) missing.push("testRecipients");
    return [...new Set(missing)];
  }
  async function snapshot(connection: Queryable = options.pool): Promise<PlatformIntegrations> {
    // One SELECT gives the console a consistent snapshot across all integrations.
    const rows = await connection.query<{ id: string; settings: IntegrationSettings }>("SELECT id,settings FROM pizzaos_platform_integrations");
    const saved = new Map(rows.rows.map(row => [row.id, row.settings]));
    const stores = options.storePolicies ? (await connection.query<{ id: string; name: string }>(
      "SELECT id, document->'value'->>'name' AS name FROM ordering_entity_records WHERE namespace='ordering-stores' ORDER BY name,id"
    )).rows : [];
    function card(item: PlatformIntegrationDefinition, store?: PlatformIntegration["store"]): PlatformIntegration {
      const provider = phoneProvider(item.id);
      const id = provider ? phonePolicyId(provider, store?.id) : item.id;
      const settings = structuredClone(saved.get(id) ?? item.defaults);
      const missing = requirements(id, settings);
      return { id, label: item.label, settings, requirements: missing, ready: missing.length === 0,
        ...(store && { store }), ...(provider && { phoneProvider: provider, credentialRequirements: {
          testing: options.environment === "test" ? item.requirements : item.sandboxRequirements ?? ["sandbox"],
          live: options.environment === "test" ? ["production"] : item.requirements
        } }) };
    }
    const items = [...definitions.values()];
    const integrations = [...items.map(item => card(item)), ...stores.flatMap(store =>
      items.filter(item => phoneProvider(item.id)).map(item => card(item, store)))];
    return { environment: options.environment, integrations };
  }
  async function assertEnabled(id: string, recipient?: string, connection?: PoolClient): Promise<IntegrationSettings> {
    if (connection) await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`platform-integration:${id}`]);
    const settings = await getSettings(id, connection);
    validate(settings, options.environment, Boolean(phoneProvider(scope(id).base)));
    if (settings.mode === "disabled" || requirements(id, settings).length
      || settings.mode === "testing" && id !== "stripe" && (!recipient || !settings.testRecipients.some(value => value.toLowerCase() === recipient.trim().toLowerCase()))) {
      // This rejection happens before any admission/provider effect. Ordering can
      // release its reservation instead of reporting an uncertain payment.
      throw Object.assign(new OrderingError("service_unavailable", "Integrazione non disponibile per questa operazione."), { definitive: true });
    }
    return settings;
  }
  return {
    /** Availability for client channel discovery; recipient policy is checked on every write. */
    async available(id: string) {
      const settings = await getSettings(id);
      return settings.mode !== "disabled" && requirements(id, settings).length === 0;
    },
    getSettings, assertEnabled,
    async allowed(id: string, recipient?: string) {
      try { await assertEnabled(id, recipient); return true; }
      catch (error) { if (error instanceof OrderingError && error.code === "service_unavailable") return false; throw error; }
    },
    async get(actor: IndividualActor | null) { authorize(actor); return snapshot(); },
    async save(actor: IndividualActor | null, id: string, raw: IntegrationSettingsPatch): Promise<PlatformIntegrations> {
      authorize(actor); definition(id);
      if (!plain(raw) || !Object.keys(raw).length || Object.keys(raw).some(key => !keys.includes(key as typeof keys[number]))) invalid();
      const connection = await options.pool.connect();
      try {
        await connection.query("BEGIN");
        await connection.query("SET LOCAL lock_timeout='4s'");
        await connection.query("SET LOCAL statement_timeout='8s'");
        await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`platform-integration:${id}`]);
        authorize(actor);
        const current = await getSettings(id, connection);
        const next = structuredClone(current);
        for (const key of keys) {
          const change = raw[key];
          if (change === undefined) continue;
          if (!plain(change) || Object.keys(change).length !== 2 || !Object.hasOwn(change, "expected") || !Object.hasOwn(change, "value")) invalid();
          if (!same(current[key], change.value) && !same(current[key], change.expected)) {
            throw new OrderingError("revision_conflict", "La configurazione è cambiata altrove. Le tue modifiche sono conservate.");
          }
          Object.assign(next, { [key]: structuredClone(change.value) });
        }
        validate(next, options.environment, Boolean(phoneProvider(scope(id).base)));
        if (["phone", "meta_whatsapp", "twilio_sms"].includes(scope(id).base) && next.testRecipients.some(value => !/^\+[1-9]\d{7,14}$/.test(value))) {
          throw new OrderingError("invalid_input", "Per il collaudo telefono usa numeri internazionali senza spazi, con prefisso +.");
        }
        if (["operational_email", "marketing_email"].includes(id)
          && next.testRecipients.some(value => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value))) {
          throw new OrderingError("invalid_input", "Inserisci indirizzi email validi per i destinatari di collaudo.");
        }
        if (next.mode !== "disabled" && requirements(id, next).length) throw new OrderingError("invalid_input", "Completa i requisiti prima di attivare l’integrazione.");
        if (!same(current, next)) {
          await connection.query(`INSERT INTO pizzaos_platform_integrations(id,settings) VALUES($1,$2)
            ON CONFLICT(id) DO UPDATE SET settings=EXCLUDED.settings,updated_at=now()`, [id, next]);
          await connection.query("INSERT INTO pizzaos_platform_integration_audit(integration_id,actor_id,changes) VALUES($1,$2,$3)", [id, actor.id, raw]);
        }
        const result = await snapshot(connection);
        await connection.query("COMMIT");
        return result;
      } catch (error) { await connection.query("ROLLBACK"); throw error; }
      finally { connection.release(); }
    },
    /** A persisted admission lets a possible provider commit be reconciled after suspension. */
    async admit(id: string, operationKey: string): Promise<void> {
      if (!operationKey || operationKey.length > 1000) invalid();
      const connection = await options.pool.connect();
      try {
        await connection.query("BEGIN");
        await connection.query("SET LOCAL lock_timeout='4s'");
        await connection.query("SET LOCAL statement_timeout='8s'");
        await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [`platform-integration:${id}`]);
        const existing = await connection.query<{ environment: string }>("SELECT environment FROM pizzaos_platform_integration_operations WHERE integration_id=$1 AND operation_key=$2", [id, operationKey]);
        if (existing.rows.length) {
          if (existing.rows[0].environment !== options.environment) throw new OrderingError("service_unavailable", "Operazione di un ambiente diverso.");
        } else {
          const legacy = await connection.query("SELECT 1 FROM pizzaos_platform_integration_legacy_operations WHERE integration_id=$1 AND operation_key=$2", [id, operationKey]);
          if (!legacy.rows.length) await assertEnabled(id, undefined, connection);
          await connection.query("INSERT INTO pizzaos_platform_integration_operations(integration_id,operation_key,environment) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [id, operationKey, options.environment]);
        }
        await connection.query("COMMIT");
      } catch (error) { await connection.query("ROLLBACK"); throw error; }
      finally { connection.release(); }
    }
  };
}

export function registerPlatformIntegrationRoutes(app: FastifyInstance, options: {
  integrations: PlatformIntegrationService; authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
}) {
  app.get("/v1/pilot/platform/integrations", async (request, reply) => {
    reply.header("cache-control", "no-store");
    return options.integrations.get(await options.authenticate(request));
  });
  app.patch<{ Querystring: { id: string }; Body: IntegrationSettingsPatch }>("/v1/pilot/platform/integrations", { bodyLimit: 65536 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return options.integrations.save(await options.authenticate(request), request.query.id, request.body);
  });
}
