import { z } from "zod";
import { schemaContract } from "../database-schema/contract";
import { deriveEntityRealtimeProjection } from "../realtime/entity-projection";
import { sourceFingerprint } from "./conversion";
import { decodeCanonicalSnapshot, encodeCanonicalSnapshot } from "./records";

const target = z.enum(["sandbox", "production"]);
const verified = z.string().trim().toLowerCase().pipe(z.email().max(254));
const tables = Object.keys(schemaContract).sort();
const technical = new Set([
  "ordering_storage_control", "phone_verification_migrations", "pizzaos_ai_tracking",
  "pizzaos_platform_integration_migrations", "pizzaos_sentry_events", "warehouse_source_state"
]);
const initialized = ["individual_ordering_state", "ordering_entity_records", "realtime_entity_state", "users", "customer_retention"];
const vacant = tables.filter(table => !technical.has(table) && !initialized.includes(table) && table !== "pizzaos_site_leads");

// Render only. The operator must independently verify the project, host and SuperAdmin identity.
// No URL or database connection enters this module. The SQL itself is private.
export function initializationSql(releaseTarget: string, verifiedSuperadminEmail: string): string {
  const database = "pizzaos_" + target.parse(releaseTarget);
  const emailHex = Buffer.from(verified.parse(verifiedSuperadminEmail)).toString("hex");
  const source = { stores: {}, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 };
  const fingerprint = sourceFingerprint(source);
  const records = encodeCanonicalSnapshot(source);
  const projection = deriveEntityRealtimeProjection(source);
  if (sourceFingerprint(decodeCanonicalSnapshot(records)) !== fingerprint || projection.grants.length || projection.revisions.length ||
      records.some(record => Object.keys(record.dimensions).length)) throw new Error("Archivio iniziale non valido.");
  const counts: Record<string, number> = {};
  for (const record of records) counts[record.ref.namespace] = (counts[record.ref.namespace] ?? 0) + 1;
  const empty = (names: string[]) => names.map(name => `EXISTS (SELECT FROM "${name}")`).join(" OR ");
  const lock = tables.map(table => `"${table}"`).join(",");
  return `DO $initialize$
DECLARE
  admin_email constant text := convert_from(decode('${emailHex}','hex'),'UTF8');
  frozen constant jsonb := '${JSON.stringify(source)}';
  expected constant jsonb := '${JSON.stringify(records)}';
  fingerprint constant text := '${fingerprint}';
  totals constant jsonb := '${JSON.stringify(counts)}';
  previous text;
  leads bigint;
BEGIN
  IF current_database() <> '${database}' OR current_schema() IS DISTINCT FROM 'public'
    OR current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Destinazione non consentita';
  END IF;
  SET LOCAL search_path TO pg_catalog, public, pg_temp;
  SET LOCAL lock_timeout='10s';
  PERFORM pg_advisory_xact_lock(hashtextextended('pizzaos-schema:'||current_database()||':public',0));
  LOCK TABLE ${lock} IN SHARE ROW EXCLUSIVE MODE;
  IF (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace
      AND relname=ANY(ARRAY[${tables.map(table => `'${table}'`).join(",")}])
      AND relkind='r' AND relowner=current_user::regrole AND NOT relrowsecurity) <> ${tables.length} THEN
    RAISE EXCEPTION 'Schema o proprietario non valido';
  END IF;
  SELECT count(*) INTO leads FROM pizzaos_site_leads;
  SELECT mode INTO STRICT previous FROM ordering_storage_control WHERE id=1 AND NOT writes_paused AND NOT rollback_open;
  IF ${empty(vacant)}
    OR NOT EXISTS (SELECT FROM warehouse_source_state WHERE id=1 AND bootstrapped_at IS NULL AND store_ids IS NULL)
    OR (SELECT count(*) FROM pizzaos_sentry_events) <> 1
    OR NOT EXISTS (SELECT FROM pizzaos_sentry_events WHERE revision=1 AND content='{"mode":"automatic"}')
    OR previous NOT IN ('snapshot','entities') THEN
    RAISE EXCEPTION 'Archivio non vuoto';
  END IF;
  IF previous='snapshot' THEN
    IF ${empty(initialized)} OR EXISTS (SELECT FROM ordering_storage_control
      WHERE source_hash IS NOT NULL OR restored_hash IS NOT NULL OR counts <> '{}') THEN
      RAISE EXCEPTION 'Archivio non vuoto';
    END IF;
    INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,frozen);
    INSERT INTO ordering_entity_records(namespace,id,version,document)
      SELECT ref->>'namespace',ref->>'id',1,document FROM jsonb_to_recordset(expected) AS entity(ref jsonb,document jsonb);
    INSERT INTO realtime_entity_state(id,model_version) VALUES(1,1);
    INSERT INTO users(email,"emailVerified") VALUES(admin_email,clock_timestamp());
    UPDATE ordering_storage_control SET mode='entities',source_hash=fingerprint,restored_hash=fingerprint,counts=totals WHERE id=1;
  END IF;
  -- An identical retry is read-only. Never repair, reset or resume an existing archive.
  IF NOT EXISTS (SELECT FROM ordering_storage_control WHERE id=1 AND mode='entities' AND NOT writes_paused AND NOT rollback_open
      AND source_hash=fingerprint AND restored_hash=fingerprint AND counts=totals)
    OR NOT EXISTS (SELECT FROM individual_ordering_state WHERE id=1 AND snapshot=frozen)
    OR NOT EXISTS (SELECT FROM realtime_entity_state WHERE id=1 AND model_version=1)
    OR (SELECT count(*) FROM ordering_entity_records) <> jsonb_array_length(expected)
    OR EXISTS (SELECT FROM jsonb_to_recordset(expected) AS entity(ref jsonb,document jsonb)
      WHERE NOT EXISTS (SELECT FROM ordering_entity_records r WHERE r.namespace=entity.ref->>'namespace'
        AND r.id=entity.ref->>'id' AND r.document=entity.document AND r.version=1
        AND r.store_id IS NULL AND r.customer_id IS NULL AND r.order_id IS NULL AND r.group_id IS NULL))
    OR (SELECT count(*) FROM users) <> 1 OR (SELECT count(*) FROM customer_retention) <> 1
    OR NOT EXISTS (SELECT FROM users u JOIN customer_retention c ON c.user_id=u.id WHERE u.email=admin_email
      AND u."emailVerified" IS NOT NULL AND u.adult_declared_at IS NULL AND NOT u.customer_registration_started
      AND NOT c.held AND c.warning_id IS NULL AND c.warned_at IS NULL)
    OR (SELECT count(*) FROM pizzaos_site_leads) <> leads THEN
    RAISE EXCEPTION 'Verifica archivio iniziale fallita';
  END IF;
END
$initialize$;`;
}
