// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bootstrapRuntimeState } from "./bootstrap-state";
import { activateOrderingEntityStorage, convertOrderingStorage, entityOrderingSchemaSql } from "./entity-ordering-repository";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
if (databaseUrl && new URL(databaseUrl).pathname !== "/pizzaos_individual_test") throw new Error("Bootstrap tests require the dedicated pizzaos_individual_test database.");
const schema = `runtime_bootstrap_${randomUUID().replaceAll("-", "")}`;
const snapshot = {
  stores: { "store-a": { id: "store-a", name: "Sede", products: [], ingredients: [], slots: [], latitude: 45, longitude: 9, acceptingOrders: false, deliveryBands: [] } },
  memberships: [{ storeId: "store-a", email: "operator@example.test" }], orders: {}, events: [], cursor: 0, idempotency: {},
  groups: { "group-a": { id: "group-a", storeId: "store-a", status: "open", frozen: {}, participants: [], payments: [] } }
};
const now = new Date("2026-11-30T12:00:00Z");

describe.skipIf(!databaseUrl)("runtime bootstrap atomicity on PostgreSQL18", () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  });
  beforeEach(async () => {
    // Reset only this test's schema, never bypass the active writer's snapshot fence.
    await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
    await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)", [JSON.stringify(snapshot)]);
    await pool.query(entityOrderingSchemaSql);
    const preview = await convertOrderingStorage(pool, { environment: "test", apply: false });
    await convertOrderingStorage(pool, { environment: "test", apply: true, expectedSourceHash: preview.sourceHash });
    await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: preview.sourceHash, writersStopped: true });
  });
  afterAll(async () => { await pool.query(`DROP SCHEMA ${schema} CASCADE`); await pool.end(); });

  it("reports a dry run without projections, grants, admissions or domain writes", async () => {
    const result = await bootstrapRuntimeState(pool, { apply: false, environment: "test", now });
    expect(result).toMatchObject({ applied: false, jobs: 1, admissions: 1, kinds: { "group-checkout": 1 } });
    expect(result.revisions).toBeGreaterThan(0);
    expect((await pool.query("SELECT count(*)::int AS count FROM realtime_revisions")).rows[0].count).toBe(0);
    expect((await pool.query("SELECT count(*)::int AS count FROM runtime_jobs")).rows[0].count).toBe(0);
    expect((await pool.query("SELECT snapshot FROM individual_ordering_state")).rows[0].snapshot).toEqual(snapshot);
    expect(JSON.stringify(result)).not.toContain("operator@example.test");
  });

  it("seeds work once, removes stale grants and preserves surviving revision counters", async () => {
    let admitted = 0;
    const admission = { async admit() { admitted++; return { runId: "run-bootstrap" }; } };
    const first = await bootstrapRuntimeState(pool, { apply: true, environment: "test", admission, now });
    expect(first.jobs).toBe(1); expect(admitted).toBe(1);
    await pool.query("UPDATE realtime_revisions SET revision=7");
    await pool.query("INSERT INTO realtime_grants VALUES ('actor','obsolete','store','removed','catalog')");
    await pool.query("INSERT INTO realtime_revisions(scope_kind,scope_id,topic,value_hash) VALUES ('store','removed','catalog','obsolete')");
    const again = await bootstrapRuntimeState(pool, { apply: true, environment: "test", admission, now });
    expect(again.jobs).toBe(0); expect(again.admissions).toBe(0); expect(admitted).toBe(1);
    expect((await pool.query("SELECT revision::int FROM realtime_revisions")).rows.every(row => row.revision === 7)).toBe(true);
    expect((await pool.query("SELECT subject_id FROM realtime_grants WHERE subject_id='obsolete'")).rowCount).toBe(0);
    expect((await pool.query("SELECT generation FROM runtime_jobs")).rows).toEqual([{ generation: 1 }]);
  });

  it("rolls projection/grant cleanup and work back together on admission failure", async () => {
    await pool.query("INSERT INTO realtime_grants VALUES ('actor','obsolete','store','removed','catalog')");
    await expect(bootstrapRuntimeState(pool, { apply: true, environment: "test", now,
      admission: { async admit() { throw new Error("Admission unavailable"); } } })).rejects.toMatchObject({ statusCode: 503 });
    expect((await pool.query("SELECT subject_id FROM realtime_grants")).rows).toEqual([{ subject_id: "obsolete" }]);
    expect((await pool.query("SELECT key FROM runtime_jobs")).rowCount).toBe(0);
    expect((await pool.query("SELECT id FROM runtime_job_dispatches")).rowCount).toBe(0);
    expect((await pool.query("SELECT scope_id FROM realtime_revisions")).rowCount).toBe(0);
  });

  it("refuses production and an apply without durable admission", async () => {
    await expect(bootstrapRuntimeState(pool, { apply: false, environment: "production" })).rejects.toThrow("ambiente test");
    await expect(bootstrapRuntimeState(pool, { apply: true, environment: "test" })).rejects.toThrow("Ammissione durevole");
  });
});
