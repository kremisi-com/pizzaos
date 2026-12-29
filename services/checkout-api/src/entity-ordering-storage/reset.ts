import type { Pool, PoolClient } from "pg";
import type { OrderingState } from "../ordering-contract";
import type { JsonDocument, JsonValue } from "../persistence";
import { deriveEntityRealtimeProjection } from "../realtime/entity-projection";
import { reconcileEntityRealtimeState } from "../realtime/entity-repository";
import { guardOrderingDatabase, insertCanonicalRecords, sourceFingerprint } from "./conversion";
import { readCanonicalMaintenanceState } from "./maintenance";
import { rebuildProjections } from "./projections";
import { decodeCanonicalSnapshot, encodeCanonicalSnapshot } from "./records";

export interface ResetDevelopmentDataOptions {
  environment: "test"; keepStoreId: string; superadminEmails: string[];
  apply: boolean; expectedFingerprint?: string;
}
export interface ResetDevelopmentDataReport {
  applied: boolean; fingerprint: string; preservedFingerprint: string;
  before: Record<string, number>; after: Record<string, number>;
}

const siteTables = ["pizzaos_site_events", "pizzaos_site_images", "pizzaos_site_leads", "pizzaos_site_publications", "pizzaos_site_versions"] as const;
const agentTables = ["pizzaos_agent_execution", "pizzaos_agent_power", "pizzaos_sentry_events", "pizzaos_agent_reader", "pizzaos_agent_roadmap_versions", "pizzaos_agent_reports", "pizzaos_agent_publisher", "pizzaos_agent_runs"] as const;
const agreementTables = ["pizzaos_proposals", "pizzaos_agreement_editions", "pizzaos_agreement_receipts", "pizzaos_agreement_checks"] as const;
const preservedTables = [...siteTables, ...agentTables, ...agreementTables, "checkout_route_usage", "pizzaos_demo_transfer_receipts", "pizzaos_restaurant_billing_vat_changes", "pizzaos_restaurant_invoices", "pizzaos_restaurant_onboarding", "analytics_store_brands"] as const;
const warehouseTables = ["analytics_price_proposals", "analytics_store_brands", "warehouse_export_outbox", "warehouse_source_state"] as const;
// Exhaustive inventory: new tables require an explicit retention decision.
const tables = [
  "customer_document_evidence",
  ...siteTables, ...agentTables, ...agreementTables,
  "accounts", "checkout_route_usage", "checkout_demand", "checkout_demand_daily", "checkout_idempotency", "checkout_orders", "customer_ordering_contacts", "delivery_tips", "delivery_tracking", "individual_ordering_state",
  "ordering_entity_coupon_totals", "ordering_entity_coupon_uses", "ordering_entity_email_index", "ordering_entity_email_store_sequence",
  "ordering_entity_group_creations", "ordering_entity_group_index", "ordering_entity_group_members", "ordering_entity_group_orders",
  "customer_privacy_requests", "customer_retention", "ordering_entity_retention_clock", "order_note_holds", "ordering_entity_note_retention", "ordering_entity_order_index", "ordering_entity_provider_targets", "ordering_entity_push_index", "ordering_entity_queues",
  "ordering_entity_records", "ordering_entity_resources", "ordering_entity_slot_occupations", "ordering_entity_slot_totals",
  "ordering_entity_stock_reservations", "ordering_entity_stock_totals", "ordering_entity_subscription_index", "ordering_entity_wallet_totals",
  "ordering_entity_write_receipts", "ordering_menu_images", "ordering_storage_control", "payment_attempts",
  "pizzaos_assisted_carts", "pizzaos_mcp_oauth_records",
  "pizzaos_demo_transfer_receipts", "pizzaos_restaurant_billing_vat_changes", "pizzaos_restaurant_invoices", "pizzaos_restaurant_onboarding",
  "realtime_entity_grant_sources", "realtime_entity_state", "realtime_entity_values", "realtime_grants", "realtime_revisions",
  "runtime_job_dispatches", "runtime_jobs", "runtime_stripe_events", "sessions", "users", "verification_token",
] as const;
const object = (value: JsonValue | undefined): JsonDocument => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const normalize = (email: string) => email.trim().toLowerCase();
const fail = (code: string): never => { throw Object.assign(new Error(code), { code }); };

function retainedState(state: OrderingState, storeId: string): JsonDocument {
  if (!Object.hasOwn(state.stores, storeId)) return fail("reset_store_not_found");
  const source = JSON.parse(JSON.stringify(state)) as JsonDocument;
  const result: JsonDocument = {
    stores: { [storeId]: object(source.stores)[storeId] },
    memberships: state.memberships.filter(item => item.storeId === storeId),
    orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  for (const field of ["menuDrafts", "protectedOrderCalendars"]) {
    const values = object(source[field]);
    if (Object.hasOwn(values, storeId)) result[field] = { [storeId]: values[storeId] };
  }
  if (source.promotions) {
    const promotions = object(source.promotions);
    const keep = (field: string): JsonDocument => {
      const values = object(promotions[field]);
      return Object.hasOwn(values, storeId) ? { [storeId]: values[storeId] } : {};
    };
    result.promotions = { programs: keep("programs"), coupons: keep("coupons"), terms: {}, movements: [] };
  }
  if (source.delivery) {
    const riders = Object.entries(object(object(source.delivery).riders)).filter(([, value]) => object(value).storeId === storeId);
    result.delivery = { riders: Object.fromEntries(riders), assignments: {}, issues: {} };
  }
  return result;
}

async function inventory(connection: PoolClient, includedTables: readonly string[]) {
  // Identifiers below come exclusively from the static table inventory.
  const rows = (await connection.query<{ name: string; count: number; hash: string }>(includedTables.map(table =>
    `SELECT '${table}' AS name,count(*)::int AS count,md5(COALESCE(string_agg(digest,'' ORDER BY digest),'')) AS hash
     FROM (SELECT md5(to_jsonb(t)::text) AS digest FROM "${table}" t) rows`).join(" UNION ALL "))).rows.sort((left, right) => left.name.localeCompare(right.name, "en"));
  return { counts: Object.fromEntries(rows.map(row => [row.name, row.count])),
    hashes: rows.map(row => [row.name, row.count, row.hash]),
    preserved: rows.filter(row => preservedTables.some(table => table === row.name)) };
}

async function identity(connection: PoolClient, emails: string[]) {
  const users = (await connection.query<JsonDocument>("SELECT * FROM users WHERE lower(btrim(email))=ANY($1::text[]) ORDER BY id", [emails])).rows;
  const ids = users.map(user => user.id);
  const accounts = (await connection.query<JsonDocument>('SELECT * FROM accounts WHERE "userId"=ANY($1::int[]) ORDER BY id', [ids])).rows;
  // PostgreSQL timestamps are Dates; the integrity contract hashes JSON data only.
  const evidence = (await connection.query<JsonDocument>(
    'SELECT * FROM customer_document_evidence WHERE user_id=ANY($1::int[]) ORDER BY user_id,action,version', [ids])).rows;
  return JSON.parse(JSON.stringify({ users, accounts, evidence })) as { users: JsonDocument[]; accounts: JsonDocument[]; evidence: JsonDocument[] };
}
async function mediaFingerprint(connection: PoolClient, storeId: string): Promise<{ count: number; hash: string }> {
  return (await connection.query<{ count: number; hash: string }>(`SELECT count(*)::int AS count,
    md5(COALESCE(string_agg(digest,'' ORDER BY digest),'')) AS hash
    FROM (SELECT md5(to_jsonb(t)::text) AS digest FROM ordering_menu_images t WHERE store_id=$1) images`, [storeId])).rows[0];
}

/** Administrative reset, never called by HTTP traffic. No provider or backup side effects. */
export async function resetDevelopmentData(pool: Pool, options: ResetDevelopmentDataOptions): Promise<ResetDevelopmentDataReport> {
  if (!options.keepStoreId || !options.superadminEmails.length || options.superadminEmails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalize(email)))) fail("reset_configuration_required");
  const connection = await pool.connect();
  try {
    await guardOrderingDatabase(connection, options.environment);
    await connection.query(options.apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await connection.query("SET LOCAL lock_timeout='10s'");
    await connection.query("SET LOCAL statement_timeout='30s'");
    const actual = (await connection.query<{ name: string }>("SELECT tablename AS name FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename")).rows.map(row => row.name);
    const hasWarehouse = warehouseTables.every(table => actual.includes(table));
    const includedTables = hasWarehouse ? [...tables, ...warehouseTables] : tables;
    if (sourceFingerprint({ tables: actual }) !== sourceFingerprint({ tables: [...includedTables].sort() })) fail("reset_schema_inventory_changed");
    if (options.apply) await connection.query(`LOCK TABLE ${includedTables.map(table => `"${table}"`).join(",")} IN ACCESS EXCLUSIVE MODE`);
    const control = (await connection.query<{ mode: string; writes_paused: boolean }>("SELECT mode,writes_paused FROM ordering_storage_control WHERE id=1")).rows[0];
    if ((await connection.query("SELECT 1 FROM order_note_holds UNION ALL SELECT 1 FROM customer_retention WHERE held LIMIT 1")).rowCount) fail("reset_order_dispute_active");
    if ((await connection.query("SELECT FROM customer_privacy_requests WHERE status<>'done' LIMIT 1")).rowCount) fail("reset_privacy_request_active");
    if (control?.mode !== "entities" || control.writes_paused) fail("reset_entities_required");
    if ((await connection.query("SELECT 1 FROM runtime_jobs WHERE status IN ('pending','running') LIMIT 1")).rowCount) fail("reset_jobs_active");
    if ((await connection.query("SELECT 1 FROM pizzaos_restaurant_onboarding WHERE store_id<>$1 OR NOT provisioned LIMIT 1",
      [options.keepStoreId])).rowCount) fail("reset_restaurant_onboarding_present");
    const before = await inventory(connection, includedTables);
    const state = await readCanonicalMaintenanceState(connection);
    const retained = retainedState(state, options.keepStoreId);
    const riders = Object.values(object(object(retained.delivery).riders));
    const emails = [...new Set([...options.superadminEmails, ...state.memberships.filter(item => item.storeId === options.keepStoreId).map(item => item.email),
      ...riders.map(rider => object(rider).email).filter((value): value is string => typeof value === "string")].map(normalize))].sort();
    const identities = await identity(connection, emails);
    const media = await mediaFingerprint(connection, options.keepStoreId);
    const preservedFingerprint = sourceFingerprint({ retained, identities, media, preserved: before.preserved });
    const fingerprint = sourceFingerprint({ hashes: before.hashes, keepStoreId: options.keepStoreId, emails });
    const records = encodeCanonicalSnapshot(retained);
    if (sourceFingerprint(decodeCanonicalSnapshot(records)) !== sourceFingerprint(retained)) fail("reset_preservation_failed");
    const projection = deriveEntityRealtimeProjection(retained);
    const unique = (values: unknown[]) => new Set(values.map(value => JSON.stringify(value))).size;
    const after: Record<string, number> = Object.fromEntries(includedTables.map(table => [table, 0]));
    Object.assign(after, {
      users: identities.users.length, accounts: identities.accounts.length, ordering_menu_images: media.count,
      customer_document_evidence: identities.evidence.length,
      individual_ordering_state: 1, ordering_storage_control: 1, ordering_entity_records: records.length,
      realtime_entity_state: 1, realtime_entity_values: projection.revisions.length, realtime_entity_grant_sources: projection.grants.length,
      realtime_revisions: unique(projection.revisions.map(row => [row.scopeKind, row.scopeId, row.topic])),
      realtime_grants: unique(projection.grants.map(row => [row.subjectKind, row.subjectId, row.scopeKind, row.scopeId, row.topic])),
    });
    for (const table of preservedTables) if (Object.hasOwn(after, table)) after[table] = before.counts[table];
    if (hasWarehouse) after.warehouse_source_state = 1;
    if (options.apply) {
      if (options.expectedFingerprint !== fingerprint) fail("reset_preview_changed");
      // Canonical records, resources, outboxes and all derived economic indexes are replaced atomically.
      for (const table of ["runtime_jobs", "runtime_job_dispatches", "runtime_stripe_events", "checkout_demand", "checkout_demand_daily", "payment_attempts", "checkout_idempotency", "checkout_orders",
        "customer_ordering_contacts", "delivery_tips", "delivery_tracking", "sessions", "verification_token", "pizzaos_assisted_carts", "pizzaos_mcp_oauth_records",
        "customer_privacy_requests", "customer_retention", "ordering_entity_retention_clock", "ordering_entity_note_retention", "ordering_entity_records", "ordering_entity_resources", "ordering_entity_write_receipts"]) {
        await connection.query(`DELETE FROM "${table}"`);
      }
      if (hasWarehouse) {
        await connection.query("DELETE FROM warehouse_export_outbox");
        await connection.query("DELETE FROM analytics_price_proposals");
        await connection.query("UPDATE warehouse_source_state SET epoch=gen_random_uuid(),bootstrapped_at=NULL WHERE id=1");
      }
      await connection.query("DELETE FROM realtime_revisions WHERE topic='delivery-tracking'");
      await connection.query('DELETE FROM users WHERE NOT(id=ANY($1::int[]))', [identities.users.map(user => user.id)]);
      await connection.query("DELETE FROM ordering_menu_images WHERE store_id<>$1", [options.keepStoreId]);
      await insertCanonicalRecords(connection, records);
      await rebuildProjections(connection, retained);
      await reconcileEntityRealtimeState(connection, retained as unknown as OrderingState);
      await connection.query("INSERT INTO realtime_entity_state(id,model_version) VALUES(1,1) ON CONFLICT(id) DO UPDATE SET model_version=1");
      // The uncommitted mode change permits the existing fence to sanitize the frozen source.
      // All tables stay exclusively locked; no other writer can observe or use this mode.
      await connection.query("UPDATE ordering_storage_control SET mode='snapshot',writes_paused=false WHERE id=1");
      await connection.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET snapshot=EXCLUDED.snapshot", [JSON.stringify(retained)]);
      const hash = sourceFingerprint(retained);
      const counts: Record<string, number> = {};
      for (const record of records) counts[record.ref.namespace] = (counts[record.ref.namespace] ?? 0) + 1;
      await connection.query("UPDATE ordering_storage_control SET mode='entities',writes_paused=false,rollback_open=false,source_hash=$1,restored_hash=$1,counts=$2 WHERE id=1", [hash, JSON.stringify(counts)]);
      const readback = JSON.parse(JSON.stringify(await readCanonicalMaintenanceState(connection))) as JsonDocument;
      const current = await inventory(connection, includedTables);
      if (sourceFingerprint({ retained: readback, identities: await identity(connection, emails),
        media: await mediaFingerprint(connection, options.keepStoreId), preserved: current.preserved }) !== preservedFingerprint) fail("reset_preservation_failed");
      if (sourceFingerprint(current.counts) !== sourceFingerprint(after)) fail("reset_counts_failed");
    }
    await connection.query(options.apply ? "COMMIT" : "ROLLBACK");
    return { applied: options.apply, fingerprint, preservedFingerprint, before: before.counts, after };
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }
}
