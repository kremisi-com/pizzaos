// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { migrateDatabase, prepareDatabaseRelease, validateDatabaseTarget, validateReleaseConfiguration, verifyDatabaseSchema } from "./database-schema";
import type { DatabaseReleaseConfiguration } from "./database-schema";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
}
const applicationRole = "pizzaos_entity_limited_test";
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
const fixtures: { schema: string; pools: Pool[] }[] = [];
async function setup() {
  const schema = `release_gate_${randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const owner = new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 3, connectionTimeoutMillis: 2000 });
  const runtime = new Pool({ connectionString: database, options: `-c search_path=${schema} -c role=${applicationRole}`, max: 2, connectionTimeoutMillis: 2000 });
  fixtures.push({ schema, pools: [owner, runtime] });
  return { schema, owner, runtime };
}
async function installed() {
  const fixture = await setup();
  await migrateDatabase(fixture.owner, { applicationRole });
  return fixture;
}
async function catalog(pool: Pool) {
  return (await pool.query(`SELECT c.relname,c.relkind,c.relacl::text,
    ARRAY(SELECT a.attname||':'||a.atttypid::text||':'||COALESCE(a.attacl::text,'') FROM pg_attribute a
      WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum) AS columns
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() ORDER BY c.relname`)).rows;
}
afterAll(async () => {
  try {
    for (const fixture of fixtures) {
      await Promise.all(fixture.pools.map(pool => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS "${fixture.schema}" CASCADE`);
    }
  } finally { await admin.end(); }
}, 20000);

const valid: DatabaseReleaseConfiguration = {
  migrationUrl: "postgresql://owner:owner-secret@ep-release.eu-central-1.aws.neon.tech/pizzaos_test?sslmode=verify-full",
  runtimeUrl: `postgresql://${applicationRole}:runtime-secret@ep-release-pooler.eu-central-1.aws.neon.tech/pizzaos_test?sslmode=verify-full`,
  applicationRole
};
describe("destinazione del rilascio database", () => {
  it("accetta endpoint Neon diretto/pooled, stesso database e ruoli distinti senza cambiare la configurazione", () => {
    const configuration = structuredClone(valid);
    expect(() => validateReleaseConfiguration(configuration)).not.toThrow();
    expect(configuration).toEqual(valid);
  });
  it("considera equivalente la porta PostgreSQL predefinita esplicita", () => {
    expect(() => validateReleaseConfiguration({ ...valid, migrationUrl: valid.migrationUrl.replace("/pizzaos_test", ":5432/pizzaos_test") })).not.toThrow();
  });
  const invalid: [string, Partial<DatabaseReleaseConfiguration>][] = [
    ["owner mancante", { migrationUrl: "" }],
    ["runtime mancante", { runtimeUrl: "" }],
    ["ruolo mancante", { applicationRole: "" }],
    ["URL malformato", { migrationUrl: "not-an-url-owner-secret" }],
    ["protocollo HTTP", { migrationUrl: valid.migrationUrl.replace("postgresql:", "https:") }],
    ["owner pooled", { migrationUrl: valid.migrationUrl.replace("ep-release.", "ep-release-pooler.") }],
    ["altro endpoint", { runtimeUrl: valid.runtimeUrl.replace("ep-release-pooler.", "ep-other-pooler.") }],
    ["altro database", { runtimeUrl: valid.runtimeUrl.replace("pizzaos_test", "pizzaos_production") }],
    ["altra porta", { runtimeUrl: valid.runtimeUrl.replace("/pizzaos_test", ":5433/pizzaos_test") }],
    ["ruolo runtime diverso", { applicationRole: "unexpected_role" }],
    ["owner usato dal runtime", { runtimeUrl: valid.runtimeUrl.replace(applicationRole, "owner"), applicationRole: "owner" }],
    ["nome ruolo invalido", { applicationRole: "invalid-role" }]
  ];
  for (const [label, change] of invalid) {
    it(`rifiuta ${label} senza esporre credenziali`, () => {
      let failure: unknown;
      try { validateReleaseConfiguration({ ...valid, ...change }); } catch (error) { failure = error; }
      expect(failure).toBeInstanceOf(Error);
      if (!(failure instanceof Error)) throw new Error("Validazione non fallita.");
      expect(failure.message).not.toContain("owner-secret");
      expect(failure.message).not.toContain("runtime-secret");
      expect(failure.message).not.toContain("postgresql://");
    });
  }
  it("il coordinatore rifiuta una destinazione differente prima di collegarsi", async () => {
    const connect = vi.spyOn(Pool.prototype, "connect").mockImplementation(() => { throw new Error("Connessione non prevista."); });
    try {
      await expect(prepareDatabaseRelease({ ...valid, runtimeUrl: valid.runtimeUrl.replace("pizzaos_test", "other_database") })).rejects.toBeInstanceOf(Error);
      expect(connect).not.toHaveBeenCalled();
    } finally { connect.mockRestore(); }
  });
});

describe("destinazione database attesa esplicitamente", () => {
  const expected = { hostname: "ep-release.eu-central-1.aws.neon.tech", database: "pizzaos_test" };
  it("accetta il target dichiarato preservando URL, credenziali e opzioni TLS", () => {
    const configuration = { url: valid.runtimeUrl, expected: structuredClone(expected) };
    const before = structuredClone(configuration);
    expect(() => validateDatabaseTarget(configuration.url, configuration.expected)).not.toThrow();
    expect(configuration).toEqual(before);
    expect(new URL(configuration.url).searchParams.get("sslmode")).toBe("verify-full");
  });
  it("accetta il target diretto rispetto all'aspettativa Neon pooled dello stesso endpoint", () => {
    expect(() => validateDatabaseTarget(valid.migrationUrl, { ...expected, hostname: "ep-release-pooler.eu-central-1.aws.neon.tech" })).not.toThrow();
  });
  it("accetta entrambi i protocolli PostgreSQL", () => {
    expect(() => validateDatabaseTarget(valid.runtimeUrl.replace("postgresql:", "postgres:"), expected)).not.toThrow();
  });
  const invalid: [string, string, { hostname: string; database: string }][] = [
    ["database diverso", valid.runtimeUrl.replace("pizzaos_test", "pizzaos_production"), expected],
    ["endpoint diverso", valid.runtimeUrl.replace("ep-release-pooler.", "ep-other-pooler."), expected],
    ["hostname con suffisso ingannevole", valid.runtimeUrl.replace(".neon.tech", ".neon.tech.attacker.example"), expected],
    ["hostname atteso assente", valid.runtimeUrl, { ...expected, hostname: "" }],
    ["database atteso assente", valid.runtimeUrl, { ...expected, database: "" }],
    ["entrambe le aspettative assenti", valid.runtimeUrl, { hostname: "", database: "" }],
    ["hostname atteso con protocollo", valid.runtimeUrl, { ...expected, hostname: `https://${expected.hostname}` }],
    ["URL assente", "", expected],
    ["URL malformato", "fixture-runtime-secret-not-a-url", expected],
    ["protocollo HTTP", valid.runtimeUrl.replace("postgresql:", "https:"), expected],
    ["protocollo file", "file:///pizzaos_test", expected],
    ["database URL assente", valid.runtimeUrl.replace("/pizzaos_test", "/"), expected],
    ["variante pooler non Neon", "postgresql://runtime:fixture-secret@database-pooler.internal/pizzaos_test?sslmode=verify-full", { hostname: "database.internal", database: "pizzaos_test" }]
  ];
  for (const [label, url, target] of invalid) {
    it(`rifiuta ${label} senza divulgare URL o credenziali`, () => {
      let failure: unknown;
      try { validateDatabaseTarget(url, target); } catch (error) { failure = error; }
      expect(failure).toBeInstanceOf(Error);
      if (!(failure instanceof Error)) throw new Error("Validazione non fallita.");
      expect(failure.message).not.toContain("runtime-secret");
      expect(failure.message).not.toContain("fixture-secret");
      expect(failure.message).not.toContain("postgresql://");
    });
  }
  for (const field of ["hostname", "database"]) {
    it(`rifiuta l'aspettativa ${field} omessa`, () => {
      const target = structuredClone(expected);
      Reflect.deleteProperty(target, field);
      expect(() => validateDatabaseTarget(valid.runtimeUrl, target)).toThrow();
    });
  }
});

describe("migrazione e verifica autorevole prima della pubblicazione", () => {
  it("limita i grant predefiniti del provider sulle nuove tabelle analytics", async () => {
    const { schema, owner, runtime } = await setup();
    await owner.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA "${schema}"
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${applicationRole}"`);
    await migrateDatabase(owner, { applicationRole });
    await expect(verifyDatabaseSchema(runtime, { applicationRole })).resolves.toBeUndefined();
    await runtime.query(`INSERT INTO warehouse_export_outbox(epoch,schema_version,payload)
      SELECT epoch,1,'{}' FROM warehouse_source_state WHERE id=1`);
    await expect(runtime.query("SELECT payload FROM warehouse_export_outbox")).rejects.toMatchObject({ code: "42501" });
    await runtime.query("SELECT * FROM pizzaos_agent_reports");
    await runtime.query("INSERT INTO pizzaos_agent_roadmap_versions VALUES (now())");
    await expect(runtime.query("DELETE FROM pizzaos_agent_roadmap_versions")).rejects.toMatchObject({ code: "42501" });
    await runtime.query(`INSERT INTO pizzaos_demo_transfer_receipts VALUES
      ('demo','00000000-0000-4000-8000-000000000001','{"demoId":"demo","requestId":"00000000-0000-4000-8000-000000000001"}')`);
    await expect(runtime.query("UPDATE pizzaos_demo_transfer_receipts SET document='{}'")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM pizzaos_demo_transfer_receipts")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM pizzaos_agent_reader")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM pizzaos_agent_reports")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("UPDATE warehouse_source_state SET bootstrapped_at=now()")).rejects.toMatchObject({ code: "42501" });
  }, 20000);

  it("inserisce eventi analytics dal checkout e riserva lettura e conferma al worker", async () => {
    const { runtime, owner } = await installed();
    await runtime.query(`INSERT INTO warehouse_export_outbox(epoch,schema_version,payload)
      SELECT epoch,1,'{}' FROM warehouse_source_state WHERE id=1`);
    await expect(runtime.query("SELECT payload FROM warehouse_export_outbox")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("UPDATE warehouse_export_outbox SET lease_id=gen_random_uuid()")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("INSERT INTO analytics_store_brands VALUES('a','2026-01-01','marchio')")).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM analytics_price_proposals")).rejects.toMatchObject({ code: "42501" });
    expect((await owner.query("SELECT schema_version FROM warehouse_export_outbox")).rows).toEqual([{ schema_version: 1 }]);
  });

  it("il ruolo runtime scrive integrazioni e audit con identità ma non riscrive prove o marcatori di migrazione", async () => {
    const { owner, runtime } = await installed();
    const settings = { mode: "disabled", testRecipients: [], monthlyBudgetCents: 0, messageCostCents: 0, maxDailyAttempts: 0 };
    await runtime.query("INSERT INTO pizzaos_platform_integrations(id,settings,updated_at) VALUES($1,$2,current_timestamp)", ["contract-integration", settings]);
    const audit = await runtime.query<{ id: string }>("INSERT INTO pizzaos_platform_integration_audit(integration_id,actor_id,changes,created_at) VALUES($1,$2,$3,current_timestamp) RETURNING id::text", ["contract-integration", "contract-admin", { mode: { expected: "disabled", value: "testing" } }]);
    expect(BigInt(audit.rows[0]!.id)).toBeGreaterThan(0n);
    await runtime.query("INSERT INTO pizzaos_platform_integration_operations(integration_id,operation_key,environment,created_at) VALUES($1,$2,$3,current_timestamp)", ["contract-integration", "contract-operation", "test"]);
    expect((await runtime.query("SELECT settings FROM pizzaos_platform_integrations WHERE id=$1", ["contract-integration"])).rows).toEqual([{ settings }]);

    await owner.query("INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key) VALUES($1,$2)", ["contract-integration", "legacy-operation"]);
    await owner.query("INSERT INTO pizzaos_platform_integration_migrations(id) VALUES($1)", ["contract-migration"]);
    await owner.query("INSERT INTO phone_verification_migrations(id) VALUES($1)", ["contract-migration"]);
    expect((await runtime.query("SELECT operation_key FROM pizzaos_platform_integration_legacy_operations WHERE integration_id=$1", ["contract-integration"])).rows).toEqual([{ operation_key: "legacy-operation" }]);
    for (const table of ["pizzaos_platform_integration_migrations", "phone_verification_migrations"]) {
      expect((await runtime.query(`SELECT id FROM ${table} WHERE id=$1`, ["contract-migration"])).rows).toEqual([{ id: "contract-migration" }]);
      await expect(runtime.query(`INSERT INTO ${table}(id) VALUES($1)`, ["runtime-forged-migration"])).rejects.toMatchObject({ code: "42501" });
      await expect(runtime.query(`UPDATE ${table} SET id=$1 WHERE id=$2`, ["runtime-forged-migration", "contract-migration"])).rejects.toMatchObject({ code: "42501" });
      await expect(runtime.query(`DELETE FROM ${table} WHERE id=$1`, ["contract-migration"])).rejects.toMatchObject({ code: "42501" });
    }
    await expect(runtime.query("INSERT INTO pizzaos_platform_integration_legacy_operations(integration_id,operation_key) VALUES($1,$2)", ["contract-integration", "forged-operation"])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("UPDATE pizzaos_platform_integration_legacy_operations SET operation_key=$1 WHERE integration_id=$2", ["forged-operation", "contract-integration"])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM pizzaos_platform_integration_legacy_operations WHERE integration_id=$1", ["contract-integration"])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("UPDATE pizzaos_platform_integration_audit SET changes=$1 WHERE id=$2", [{}, audit.rows[0]!.id])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM pizzaos_platform_integration_audit WHERE id=$1", [audit.rows[0]!.id])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("UPDATE pizzaos_platform_integration_operations SET environment='production' WHERE integration_id=$1", ["contract-integration"])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("DELETE FROM pizzaos_platform_integration_operations WHERE integration_id=$1", ["contract-integration"])).rejects.toMatchObject({ code: "42501" });
    expect((await owner.query("SELECT environment FROM pizzaos_platform_integration_operations WHERE integration_id=$1", ["contract-integration"])).rows).toEqual([{ environment: "test" }]);
    expect((await owner.query("SELECT changes FROM pizzaos_platform_integration_audit WHERE id=$1", [audit.rows[0]!.id])).rows).toEqual([{ changes: { mode: { expected: "disabled", value: "testing" } } }]);
  }, 20000);

  it("installa schema completo e consente la verifica anche dalla connessione runtime limitata", async () => {
    const { owner, runtime } = await installed();
    await expect(verifyDatabaseSchema(owner, { applicationRole })).resolves.toBeUndefined();
    await expect(verifyDatabaseSchema(runtime, { applicationRole })).resolves.toBeUndefined();
    for (const relation of ["customer_profiles", "customer_profile_audit", "customer_engagement_documents", "customer_ordering_contacts", "ordering_menu_image_generations", "users", "runtime_jobs", "ordering_entity_records", "realtime_entity_state"]) {
      expect((await owner.query("SELECT to_regclass($1) IS NOT NULL AS installed", [relation])).rows[0].installed).toBe(true);
    }
  }, 20000);
  it("rimuove l'anno da profilo e correzioni esistenti senza presumere consensi", async () => {
    const { owner } = await setup();
    await owner.query(`
      CREATE TABLE customer_profiles(customer_id text PRIMARY KEY,birth_date date,billing jsonb);
      CREATE TABLE customer_profile_audit(id bigserial PRIMARY KEY,customer_id text NOT NULL,actor_id text NOT NULL,store_id text,previous_birth_date date,birth_date date,created_at timestamptz NOT NULL);
      INSERT INTO customer_profiles(customer_id,birth_date) VALUES('legacy','2000-02-29');
      INSERT INTO customer_profile_audit(customer_id,actor_id,previous_birth_date,birth_date,created_at)
        VALUES('legacy','operator','1999-03-01','2000-02-29',now());
    `);
    await migrateDatabase(owner, { applicationRole });
    expect((await owner.query("SELECT birth_date,birthday_platform,birthday_stores FROM customer_profiles")).rows).toEqual([{ birth_date: "29/02", birthday_platform: false, birthday_stores: [] }]);
    expect((await owner.query("SELECT previous_birth_date,birth_date FROM customer_profile_audit")).rows).toEqual([{ previous_birth_date: "01/03", birth_date: "29/02" }]);
  }, 20000);
  it("ripete la migrazione senza cambiare dati o selezionare un writer diverso", async () => {
    const { owner } = await installed();
    await owner.query("INSERT INTO customer_profiles(customer_id,birth_date,billing,birthday_stores) VALUES('preserved','28/02',$1,ARRAY['store-a'])", [JSON.stringify({ recipient: "Preserved" })]);
    await owner.query("UPDATE ordering_storage_control SET mode='entities',writes_paused=true WHERE id=1");
    const before = (await owner.query("SELECT * FROM ordering_storage_control")).rows;
    await migrateDatabase(owner, { applicationRole });
    expect((await owner.query("SELECT customer_id,birth_date,billing,birthday_stores FROM customer_profiles")).rows).toEqual([{ customer_id: "preserved", birth_date: "28/02", birthday_stores: ["store-a"], billing: { recipient: "Preserved" } }]);
    expect((await owner.query("SELECT * FROM ordering_storage_control")).rows).toEqual(before);
  }, 20000);
  it("serializza due migrazioni concorrenti dello stesso schema", async () => {
    const { owner } = await setup();
    await Promise.all([migrateDatabase(owner, { applicationRole }), migrateDatabase(owner, { applicationRole })]);
    await expect(verifyDatabaseSchema(owner, { applicationRole })).resolves.toBeUndefined();
  }, 20000);
  it("ripete una migrazione senza attendere le letture runtime sulle colonne già installate", async () => {
    const { owner, runtime } = await installed();
    const reader = await runtime.connect();
    let migration: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await reader.query("BEGIN READ ONLY");
      await reader.query("SELECT writes_paused,rollback_open FROM ordering_storage_control");
      await reader.query("SELECT position FROM ordering_entity_push_index");
      await reader.query("SELECT adopting_existing_store FROM pizzaos_restaurant_onboarding");
      migration = migrateDatabase(owner, { applicationRole });
      const completed = await Promise.race([
        migration.then(() => true),
        new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 2000); })
      ]);
      expect(completed).toBe(true);
    } finally {
      clearTimeout(timer);
      await reader.query("ROLLBACK");
      reader.release();
      await migration;
    }
    await expect(verifyDatabaseSchema(runtime, { applicationRole })).resolves.toBeUndefined();
  }, 20000);
  it("mantiene disponibile la migrazione amministrativa senza ruolo opzionale", async () => {
    const { owner } = await setup();
    await expect(migrateDatabase(owner)).resolves.toBeUndefined();
    expect((await owner.query("SELECT to_regclass('customer_engagement_documents') IS NOT NULL AS installed")).rows[0].installed).toBe(true);
  }, 20000);
  it("aggiunge ancora le colonne mancanti di controlli, coda push e onboarding negli schemi precedenti", async () => {
    const { owner, runtime } = await installed();
    await owner.query("ALTER TABLE ordering_storage_control DROP COLUMN writes_paused,DROP COLUMN rollback_open");
    await owner.query("ALTER TABLE ordering_entity_push_index DROP COLUMN position CASCADE");
    await owner.query("ALTER TABLE pizzaos_restaurant_onboarding DROP COLUMN adopting_existing_store, DROP COLUMN transferred");
    await owner.query("CREATE UNIQUE INDEX pizzaos_registration_legacy_owner ON pizzaos_restaurant_onboarding(owner_id) WHERE commercial IS NULL");
    await migrateDatabase(owner, { applicationRole });
    await expect(verifyDatabaseSchema(runtime, { applicationRole })).resolves.toBeUndefined();
    expect((await runtime.query("SELECT writes_paused,rollback_open FROM ordering_storage_control WHERE id=1")).rows)
      .toEqual([{ writes_paused: false, rollback_open: false }]);
    await expect(runtime.query("SELECT position FROM ordering_entity_push_index")).resolves.toHaveProperty("rowCount", 0);
    await expect(runtime.query("SELECT adopting_existing_store,transferred FROM pizzaos_restaurant_onboarding")).resolves.toHaveProperty("rowCount", 0);
    expect((await runtime.query("SELECT to_regclass('pizzaos_registration_legacy_owner') AS legacy")).rows).toEqual([{ legacy: null }]);
  }, 20000);
  it("la verifica è di sola lettura e non cambia catalogo, grant o dati", async () => {
    const { owner } = await installed();
    await owner.query("INSERT INTO customer_profiles(customer_id) VALUES('preserved')");
    const before = await catalog(owner);
    await verifyDatabaseSchema(owner, { applicationRole });
    expect(await catalog(owner)).toEqual(before);
    expect((await owner.query("SELECT customer_id FROM customer_profiles")).rows).toEqual([{ customer_id: "preserved" }]);
  }, 20000);
  for (const relation of ["customer_profiles", "customer_profile_audit", "customer_engagement_documents", "customer_ordering_contacts", "ordering_menu_image_generations", "accounts", "runtime_jobs", "ordering_entity_records", "realtime_entity_state"]) {
    it(`blocca la pubblicazione quando manca ${relation}`, async () => {
      const { owner } = await installed();
      await owner.query(`DROP TABLE "${relation}" CASCADE`);
      await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
      expect((await owner.query("SELECT to_regclass($1) AS relation", [relation])).rows[0].relation).toBeNull();
    }, 20000);
  }
  it("rifiuta una colonna richiesta assente", async () => {
    const { owner } = await installed();
    await owner.query("ALTER TABLE customer_engagement_documents DROP COLUMN document");
    await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
  }, 20000);
  it("rifiuta un tipo incompatibile già presente", async () => {
    const { owner } = await installed();
    await owner.query("ALTER TABLE customer_profiles ALTER COLUMN birth_date TYPE varchar(10)");
    await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
  }, 20000);
  it("rifiuta un indice richiesto mancante", async () => {
    const { owner } = await installed();
    await owner.query("DROP INDEX customer_engagement_document_lookup");
    await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
  }, 20000);
  it("rifiuta una chiave primaria mancante", async () => {
    const { owner } = await installed();
    await owner.query("ALTER TABLE customer_profiles DROP CONSTRAINT customer_profiles_pkey");
    await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
  }, 20000);
  it("rifiuta permessi runtime insufficienti senza ripararli", async () => {
    const { owner, schema } = await installed();
    await owner.query(`REVOKE SELECT ON "${schema}".customer_engagement_documents FROM "${applicationRole}"`);
    await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
    expect((await owner.query("SELECT has_table_privilege($1,'customer_engagement_documents','SELECT') AS allowed", [applicationRole])).rows[0].allowed).toBe(false);
  }, 20000);
  it("rifiuta privilegi vietati ereditati da PUBLIC sulle risorse riservate", async () => {
    const { owner } = await installed();
    await owner.query("GRANT UPDATE(writes_paused) ON ordering_storage_control TO PUBLIC");
    await expect(verifyDatabaseSchema(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
    expect((await owner.query("SELECT has_column_privilege($1,'ordering_storage_control','writes_paused','UPDATE') AS allowed", [applicationRole])).rows[0].allowed).toBe(true);
  }, 20000);
  it("rifiuta il proprietario come ruolo runtime", async () => {
    const { owner } = await installed();
    const current = (await owner.query<{ name: string }>("SELECT current_user AS name")).rows[0].name;
    await expect(verifyDatabaseSchema(owner, { applicationRole: current })).rejects.toBeInstanceOf(Error);
  }, 20000);
  it("annulla il DDL precedente se la verifica scopre una tabella incompatibile", async () => {
    const { owner } = await setup();
    await owner.query("CREATE TABLE customer_profiles(customer_id text PRIMARY KEY,birth_date varchar(10),billing jsonb)");
    await owner.query("INSERT INTO customer_profiles(customer_id,birth_date) VALUES('preserved','legacy')");
    const before = await catalog(owner);
    await expect(migrateDatabase(owner, { applicationRole })).rejects.toBeInstanceOf(Error);
    expect(await catalog(owner)).toEqual(before);
    expect((await owner.query("SELECT * FROM customer_profiles")).rows).toEqual([{ customer_id: "preserved", birth_date: "legacy", billing: null }]);
  }, 20000);
  it("annulla il DDL se il ruolo applicativo non esiste", async () => {
    const { owner } = await setup();
    const before = await catalog(owner);
    await expect(migrateDatabase(owner, { applicationRole: `missing_${randomUUID().replaceAll("-", "")}` })).rejects.toBeInstanceOf(Error);
    expect(await catalog(owner)).toEqual(before);
  }, 20000);
  it("fallisce con connessione indisponibile", async () => {
    const unavailable = new Pool({ connectionString: "postgresql://postgres:test@127.0.0.1:1/pizzaos_individual_test", connectionTimeoutMillis: 250 });
    try { await expect(verifyDatabaseSchema(unavailable, { applicationRole })).rejects.toBeInstanceOf(Error); }
    finally { await unavailable.end(); }
  });
  it("conserva versioni, conferme e visure in sola aggiunta per il servizio", async () => {
    const { runtime } = await installed();
    for (const table of ["pizzaos_agreement_receipts", "pizzaos_agreement_editions", "pizzaos_agreement_checks"]) {
      await expect(runtime.query("DELETE FROM " + table)).rejects.toMatchObject({ code: "42501" });
      await expect(runtime.query("TRUNCATE " + table)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(runtime.query("UPDATE pizzaos_agreement_receipts SET accepted_at=now()")).rejects.toMatchObject({ code: "42501" });
  }, 20000);

  it("non espone un messaggio arbitrario generato dal database", async () => {
    const { owner } = await installed();
    await owner.query(`CREATE FUNCTION reject_release_fixture() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'fixture-password-do-not-log'; END; $$`);
    await owner.query("CREATE TRIGGER reject_release_fixture BEFORE INSERT ON ordering_storage_control FOR EACH ROW EXECUTE FUNCTION reject_release_fixture()");
    let failure: unknown;
    try { await migrateDatabase(owner, { applicationRole }); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(Error);
    if (!(failure instanceof Error)) throw new Error("Migrazione non fallita.");
    expect(failure.message).not.toContain("fixture-password-do-not-log");
  }, 20000);
});

it("rifiuta la prima preparazione anche con il solo snapshot storico", async () => {
  const { owner } = await installed();
  await owner.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,'{}')");
  await expect(migrateDatabase(owner, { applicationRole, requireEmpty: true })).rejects.toThrow();
  expect((await owner.query("SELECT id,snapshot FROM individual_ordering_state")).rows).toEqual([{ id: 1, snapshot: {} }]);
}, 30000);

it("prima preparazione commerciale solo con archivio vuoto e senza scritture concorrenti", async () => {
  const { owner } = await installed();
  const prepare = () => migrateDatabase(owner, { applicationRole, requireEmpty: true });
  await prepare();
  const client = await owner.connect();
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO pizzaos_site_leads(id,payload) VALUES ('draft','{}')");
    await expect(prepare()).rejects.toThrow();
    await client.query("ROLLBACK");
  } finally { client.release(); }
  await owner.query("INSERT INTO pizzaos_site_leads(id,payload) VALUES ('draft','{}')");
  const before = await catalog(owner);
  await expect(prepare()).rejects.toThrow();
  expect(await catalog(owner)).toEqual(before);
  expect((await owner.query("SELECT id FROM pizzaos_site_leads")).rows).toEqual([{ id: "draft" }]);
}, 30000);
