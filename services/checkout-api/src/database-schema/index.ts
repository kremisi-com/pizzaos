import { Pool, type PoolClient } from "pg";
import { configureOrderingApplicationRole } from "../entity-ordering-repository";
import { databaseSchemaSql } from "./schema";
import { schemaContract, requiredIndexes } from "./contract";

export interface DatabaseReleaseConfiguration {
  requireEmpty?: boolean;
  migrationUrl: string;
  runtimeUrl: string;
  applicationRole: string;
}
const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const failure = () => new Error("Schema o privilegi database non conformi al rilascio.");
const validRole = (role: string) => /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(role) && role.toUpperCase() !== "PUBLIC";
const databaseHost = (hostname: string) => hostname.endsWith(".neon.tech") ? hostname.replace(/-pooler(?=\.)/, "") : hostname;
const runtimeRestrictions = {
  pizzaos_demo_transfer_receipts: ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  pizzaos_agreement_editions: ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  pizzaos_agreement_receipts: ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  pizzaos_agreement_checks: ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  warehouse_source_state: ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  analytics_store_brands: ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  analytics_price_proposals: ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  warehouse_export_outbox: ["SELECT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
} as const;

export function validateDatabaseTarget(value: string, expected: { hostname: string; database: string }): void {
  try {
    const url = new URL(value);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !expected.hostname || !expected.database
      || databaseHost(url.hostname) !== databaseHost(expected.hostname)
      || decodeURIComponent(url.pathname) !== `/${expected.database}`) throw failure();
  } catch { throw new Error("Il database non corrisponde alla destinazione attesa del rilascio."); }
}

export function validateReleaseConfiguration(configuration: DatabaseReleaseConfiguration): void {
  try {
    const { migrationUrl, runtimeUrl, applicationRole } = configuration;
    if (!migrationUrl || !runtimeUrl || !validRole(applicationRole)) throw failure();
    const owner = new URL(migrationUrl); const runtime = new URL(runtimeUrl);
    const postgres = (url: URL) => ["postgres:", "postgresql:"].includes(url.protocol)
      && Boolean(url.hostname && url.username && url.pathname.length > 1);
    if (!postgres(owner) || !postgres(runtime) || owner.hostname.includes("-pooler")) throw failure();
    // Neon pooled/direct endpoints identify the same compute; no TLS settings are rewritten.
    const endpoint = (url: URL) => databaseHost(url.hostname);
    if (endpoint(owner) !== endpoint(runtime) || (owner.port || "5432") !== (runtime.port || "5432")
      || decodeURIComponent(owner.pathname) !== decodeURIComponent(runtime.pathname)
      || decodeURIComponent(runtime.username) !== applicationRole || decodeURIComponent(owner.username) === applicationRole) throw failure();
  } catch { throw new Error("Configurazione migrazione non valida: verificare connessioni, destinazione e ruolo applicativo."); }
}

function permissions(table: string): string[] {
  if (["individual_ordering_state", "realtime_entity_state", "pizzaos_ai_tracking", "phone_verification_migrations", "pizzaos_platform_integration_legacy_operations", "pizzaos_platform_integration_migrations"].includes(table)) return ["SELECT"];
  if (table === "pizzaos_demo_transfer_receipts" || table.startsWith("pizzaos_agreement_")) return ["SELECT", "INSERT"];
  if (["pizzaos_site_versions", "pizzaos_site_publications", "pizzaos_site_images", "pizzaos_site_events", "customer_profile_audit", "customer_document_evidence", "ordering_entity_write_receipts", "ordering_menu_images", "pizzaos_platform_integration_audit", "pizzaos_platform_integration_operations"].includes(table)) return ["SELECT", "INSERT"];
  if (["pizzaos_site_leads", "customer_profiles", "customer_engagement_documents", "ordering_menu_image_generations", "pizzaos_ai_requests", "customer_ordering_contacts", "pizzaos_platform_integrations", "phone_verifications",
    "pizzaos_restaurant_onboarding", "pizzaos_restaurant_invoices", "pizzaos_restaurant_billing_vat_changes"].includes(table)) {
    return ["SELECT", "INSERT", "UPDATE"];
  }
  if (table === "pizzaos_agent_execution" || table === "pizzaos_sentry_events" || table === "pizzaos_agent_reports" || table === "pizzaos_agent_roadmap_versions") return ["SELECT", "INSERT"];
  if (table === "pizzaos_agent_runs" || table === "pizzaos_agent_power") return ["SELECT", "INSERT", "UPDATE"];
  if (table === "pizzaos_agent_reader" || table === "pizzaos_agent_publisher" || table === "customer_retention") return ["SELECT"];
  if (table === "order_note_holds" || table === "ordering_storage_control" || table === "warehouse_source_state" || table === "analytics_store_brands") return ["SELECT"];
  if (table === "analytics_price_proposals") return ["SELECT", "INSERT", "UPDATE"];
  if (table === "warehouse_export_outbox") return ["INSERT"];
  return ["SELECT", "INSERT", "UPDATE", "DELETE"];
}

async function verify(connection: PoolClient, applicationRole?: string): Promise<void> {
  const { rows: columns } = await connection.query<{ table: string; column: string; type: string; notNull: boolean }>(`SELECT c.relname AS table,a.attname AS column,
    format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS "notNull"
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
    WHERE n.nspname=current_schema() AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped`);
  const { rows: primaryKeys } = await connection.query<{ table: string; columns: string[] }>(`SELECT c.relname AS table,
    ARRAY(SELECT a.attname::text FROM unnest(k.conkey) WITH ORDINALITY AS key(attnum,position)
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=key.attnum ORDER BY key.position) AS columns
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname=current_schema() AND k.contype='p'`);
  for (const [table, expected] of Object.entries(schemaContract)) {
    for (const [column, definition] of Object.entries(expected.columns)) {
      const actual = columns.find(value => value.table === table && value.column === column);
      if (!actual || actual.type !== definition.type || actual.notNull !== definition.notNull) throw failure();
    }
    const key = primaryKeys.find(value => value.table === table)?.columns;
    if (JSON.stringify(key) !== JSON.stringify(expected.primaryKey)) throw failure();
  }
  const indexes = (await connection.query<{ name: string; unique: boolean; valid: boolean; definition: string }>(`SELECT c.relname AS name,i.indisunique AS unique,
    replace(pg_get_indexdef(i.indexrelid),quote_ident(current_schema())||'.','') AS definition,
    (i.indisvalid AND i.indisready) AS valid FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema()`)).rows;
  for (const [name, expected] of Object.entries(requiredIndexes)) {
    if (!indexes.some(index => index.name === name && index.valid && index.unique === expected.unique
      && index.definition === expected.definition)) throw failure();
  }
  if (applicationRole === undefined) return;
  if (!validRole(applicationRole)) throw failure();
  const role = (await connection.query<{ rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolbypassrls: boolean }>(
    "SELECT rolsuper,rolcreaterole,rolcreatedb,rolbypassrls FROM pg_roles WHERE rolname=$1", [applicationRole])).rows[0];
  if (!role || role.rolsuper || role.rolcreaterole || role.rolcreatedb || role.rolbypassrls) throw failure();
  const schema = (await connection.query<{ schema: string }>("SELECT current_schema() AS schema")).rows[0]?.schema;
  if (!schema) throw failure();
  const qualified = (table: string) => `${quote(schema)}.${quote(table)}`;
  const schemaAccess = (await connection.query<{ allowed: boolean }>(
    "SELECT has_schema_privilege($1,$2,'USAGE') AND NOT has_schema_privilege($1,$2,'CREATE') AS allowed", [applicationRole, schema])).rows[0]?.allowed;
  if (!schemaAccess) throw failure();
  for (const [table, forbidden] of Object.entries(runtimeRestrictions)) {
    const excess = await connection.query<{ forbidden: boolean }>(`SELECT EXISTS (
      SELECT 1 FROM unnest($3::text[]) p WHERE has_table_privilege($1,$2,p)
      OR CASE WHEN p IN ('SELECT','INSERT','UPDATE','REFERENCES') THEN has_any_column_privilege($1,$2,p) ELSE false END
    ) AS forbidden`, [applicationRole, qualified(table), forbidden]);
    if (excess.rows[0]?.forbidden) throw failure();
  }
  if (!(await connection.query<{allowed: boolean}>(
    "SELECT has_sequence_privilege($1,$2,'USAGE') AS allowed",
    [applicationRole, qualified("warehouse_export_outbox_id_seq")])).rows[0]?.allowed) throw failure();
  for (const table of Object.keys(schemaContract)) {
    for (const privilege of permissions(table)) {
      if (!(await connection.query<{ allowed: boolean }>("SELECT has_table_privilege($1,$2,$3) AS allowed", [applicationRole, qualified(table), privilege])).rows[0]?.allowed) throw failure();
    }
  }
  for (const sequence of ["users_id_seq", "accounts_id_seq", "sessions_id_seq", "customer_profile_audit_id_seq"]) {
    if (!(await connection.query<{ allowed: boolean }>("SELECT has_sequence_privilege($1,$2,'USAGE') AND has_sequence_privilege($1,$2,'SELECT') AS allowed",
      [applicationRole, qualified(sequence)])).rows[0]?.allowed) throw failure();
  }
  for (const table of ["pizzaos_agent_execution", "pizzaos_sentry_events", "pizzaos_agent_reader", "pizzaos_agent_roadmap_versions", "pizzaos_agent_reports", "pizzaos_agent_publisher", "pizzaos_agent_runs", "pizzaos_agent_power", "customer_retention", "customer_document_evidence", "order_note_holds", "phone_verification_migrations", "pizzaos_platform_integration_legacy_operations", "pizzaos_platform_integration_migrations", "pizzaos_platform_integration_audit", "pizzaos_platform_integration_operations"]) {
    const forbidden = (table === "pizzaos_agent_runs" || table === "pizzaos_agent_power") ? ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"] : permissions(table).length === 1 ? ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
      : ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
    const excess = await connection.query<{ forbidden: boolean }>(`SELECT EXISTS (
      SELECT 1 FROM unnest($3::text[]) p WHERE has_table_privilege($1,$2,p)
    ) AS forbidden`, [applicationRole, qualified(table), forbidden]);
    if (excess.rows[0]?.forbidden) throw failure();
  }
  for (const table of ["ordering_storage_control", "ordering_entity_write_receipts", "realtime_entity_state"]) {
    const forbidden = table === "ordering_entity_write_receipts" ? ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]
      : ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
    const result = await connection.query<{ forbidden: boolean }>(`SELECT
      EXISTS (SELECT 1 FROM unnest($3::text[]) p WHERE has_table_privilege($1,$2,p)) OR
      EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid=$2::regclass AND a.attnum>0 AND NOT a.attisdropped AND (
        (has_column_privilege($1,$2,a.attnum,'UPDATE') AND NOT ($4::boolean AND a.attname='id')) OR
        (has_column_privilege($1,$2,a.attnum,'INSERT') AND NOT $5::boolean) OR has_column_privilege($1,$2,a.attnum,'REFERENCES'))) OR
      ($4::boolean AND NOT has_column_privilege($1,$2,'id','UPDATE')) AS forbidden`,
    [applicationRole, qualified(table), forbidden, table === "ordering_storage_control", table === "ordering_entity_write_receipts"]);
    if (result.rows[0]?.forbidden) throw failure();
  }
}

export async function migrateDatabase(pool: Pool, options: { applicationRole?: string; requireEmpty?: boolean } = {}): Promise<void> {
  const sql = await databaseSchemaSql(); const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout='30s'");
    await connection.query("SET LOCAL statement_timeout='60s'");
    await connection.query("SELECT pg_advisory_xact_lock(hashtextextended('pizzaos-schema:'||current_database()||':'||current_schema(),0))");
    if (options.requireEmpty) {
      // Initial preparation of provisioned commercial DBs only. Keep the write barrier through COMMIT.
      await connection.query(`LOCK TABLE users, pizzaos_site_leads, pizzaos_restaurant_onboarding,
        individual_ordering_state, ordering_entity_records, ordering_entity_order_index IN SHARE ROW EXCLUSIVE MODE NOWAIT`);
      const { rows } = await connection.query(`SELECT 1 WHERE EXISTS (SELECT FROM users)
        OR EXISTS (SELECT FROM pizzaos_site_leads) OR EXISTS (SELECT FROM pizzaos_restaurant_onboarding)
        OR EXISTS (SELECT FROM individual_ordering_state)
        OR EXISTS (SELECT FROM ordering_entity_records) OR EXISTS (SELECT FROM ordering_entity_order_index)`);
      if (rows.length) throw failure();
    }
    await connection.query(sql);
    if (options.applicationRole !== undefined) {
      await configureOrderingApplicationRole(connection, options.applicationRole);
      const role = quote(options.applicationRole);
      for (const [table, forbidden] of Object.entries(runtimeRestrictions)) {
        await connection.query(`REVOKE ${forbidden.join(",")} ON TABLE ${quote(table)} FROM ${role}`);
      }
      for (const table of Object.keys(schemaContract).filter(table => !table.startsWith("ordering_entity_")
        && !["ordering_storage_control", "realtime_entity_state", "realtime_entity_values", "realtime_entity_grant_sources"].includes(table))) {
        if (["pizzaos_agent_execution", "pizzaos_sentry_events", "pizzaos_agent_reader", "pizzaos_agent_roadmap_versions", "pizzaos_agent_reports", "pizzaos_agent_publisher", "pizzaos_agent_runs", "pizzaos_agent_power", "customer_retention", "customer_document_evidence", "order_note_holds", "phone_verification_migrations", "pizzaos_platform_integration_legacy_operations", "pizzaos_platform_integration_migrations", "pizzaos_platform_integration_audit", "pizzaos_platform_integration_operations"].includes(table)) {
          await connection.query(`REVOKE ALL ON TABLE ${quote(table)} FROM ${role}`);
        }
        await connection.query(`GRANT ${permissions(table).join(",")} ON TABLE ${quote(table)} TO ${role}`);
      }
      await connection.query(`GRANT USAGE ON SEQUENCE warehouse_export_outbox_id_seq TO ${role}`);
      for (const sequence of ["users_id_seq", "accounts_id_seq", "sessions_id_seq", "customer_profile_audit_id_seq"]) {
        await connection.query(`GRANT USAGE,SELECT ON SEQUENCE ${quote(sequence)} TO ${role}`);
      }
    }
    await verify(connection, options.applicationRole);
    await connection.query("COMMIT");
  } catch {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw new Error("Migrazione database non completata. Verificare schema, connessione diretta e privilegi.");
  } finally { connection.release(); }
}

export async function verifyDatabaseSchema(pool: Pool, options: { applicationRole: string }): Promise<void> {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN READ ONLY");
    await connection.query("SET LOCAL statement_timeout='30s'");
    await connection.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('pizzaos-schema:'||current_database()||':'||current_schema(),0))");
    await verify(connection, options.applicationRole);
    await connection.query("COMMIT");
  } catch {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw failure();
  } finally { connection.release(); }
}

export async function prepareDatabaseRelease(configuration: DatabaseReleaseConfiguration): Promise<void> {
  validateReleaseConfiguration(configuration);
  const owner = new Pool({ connectionString: configuration.migrationUrl, connectionTimeoutMillis: 10000, query_timeout: 30000, max: 1 });
  const runtime = new Pool({ connectionString: configuration.runtimeUrl, connectionTimeoutMillis: 10000, query_timeout: 30000, max: 1 });
  try {
    const identity = async (pool: Pool) => (await pool.query<{ database: string; schema: string; role: string }>(
      'SELECT current_database() AS database,current_schema() AS schema,current_user AS role')).rows[0];
    const [ownerIdentity, runtimeIdentity] = await Promise.all([identity(owner), identity(runtime)]);
    if (!ownerIdentity || !runtimeIdentity || ownerIdentity.database !== runtimeIdentity.database
      || ownerIdentity.schema !== runtimeIdentity.schema || runtimeIdentity.role !== configuration.applicationRole
      || ownerIdentity.role === configuration.applicationRole) throw failure();
    await migrateDatabase(owner, { applicationRole: configuration.applicationRole, requireEmpty: configuration.requireEmpty });
    await verifyDatabaseSchema(runtime, { applicationRole: configuration.applicationRole });
  } catch { throw new Error("Database non pronto: pubblicazione bloccata. Verificare migrazione e accesso runtime."); }
  finally { await Promise.all([owner.end(), runtime.end()]); }
}
