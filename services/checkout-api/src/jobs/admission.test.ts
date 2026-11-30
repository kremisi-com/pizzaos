// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRuntimeJobHooks } from "./admission";
import { emptyOrderingState } from "../postgres-repository";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
if (databaseUrl && new URL(databaseUrl).pathname !== "/pizzaos_individual_test") throw new Error("Job tests require the dedicated pizzaos_individual_test database.");
const schema = `jobs_admission_${randomUUID().replaceAll("-", "")}`;
const now = new Date("2026-11-30T12:00:00Z");
const before = emptyOrderingState();
const after = { ...before, groups: { "group-a": { id: "group-a", frozen: {}, status: "open" } } };

describe.skipIf(!databaseUrl)("durable admission crash boundaries on PostgreSQL", () => {
  let pool: Pool;
  beforeAll(async () => {
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public`, max: 2 });
    await pool.query(`CREATE SCHEMA ${schema}`);
    await pool.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
    await pool.query("CREATE TABLE domain_write (id integer primary key, value text not null)");
  });
  beforeEach(async () => { await pool.query("TRUNCATE runtime_jobs, runtime_job_dispatches, domain_write"); });
  afterAll(async () => { await pool.query(`DROP SCHEMA ${schema} CASCADE`); await pool.end(); });

  it("commits the domain write and all jobs only after one dispatcher was admitted", async () => {
    const calls: string[][] = [];
    const hooks = createRuntimeJobHooks({ admission: { async admit(...args) { calls.push(args); return { runId: "run-a" }; } }, now: () => now });
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("INSERT INTO domain_write VALUES (1,'committed')");
      await hooks.beforeCommit(connection, { before, after, now });
      expect((await pool.query("SELECT id FROM domain_write")).rows).toEqual([]);
      await connection.query("COMMIT");
    } finally { connection.release(); }
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(2);
    expect((await pool.query("SELECT value FROM domain_write")).rows).toEqual([{ value: "committed" }]);
    expect((await pool.query("SELECT kind,status,generation FROM runtime_jobs")).rows).toEqual([{ kind: "group-checkout", status: "pending", generation: 1 }]);
    expect((await pool.query("SELECT run_id FROM runtime_job_dispatches")).rows).toEqual([{ run_id: "run-a" }]);
  });

  it("rolls domain and job intents back when admission fails or remains uncertain", async () => {
    const hooks = createRuntimeJobHooks({ admission: { async admit() { throw new Error("Uncertain external admission"); } } });
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("INSERT INTO domain_write VALUES (1,'must-not-commit')");
      await expect(hooks.beforeCommit(connection, { before, after, now })).rejects.toMatchObject({ statusCode: 503, code: "service_unavailable" });
      await connection.query("ROLLBACK");
    } finally { connection.release(); }
    expect((await pool.query("SELECT id FROM domain_write")).rowCount).toBe(0);
    expect((await pool.query("SELECT key FROM runtime_jobs")).rowCount).toBe(0);
    expect((await pool.query("SELECT id FROM runtime_job_dispatches")).rowCount).toBe(0);
  });

  it("bounds an unacknowledged admission and never commits its writes", async () => {
    const hooks = createRuntimeJobHooks({ admission: { admit: () => new Promise(() => {}) }, admissionTimeoutMs: 20 });
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await expect(hooks.beforeCommit(connection, { before, after, now })).rejects.toMatchObject({ statusCode: 503 });
      await connection.query("ROLLBACK");
    } finally { connection.release(); }
    expect((await pool.query("SELECT key FROM runtime_jobs")).rowCount).toBe(0);
  });

  it("uses a fresh attempt after an admitted transaction rolls back", async () => {
    const attempts: string[] = [];
    const hooks = createRuntimeJobHooks({ admission: { async admit(id) { attempts.push(id); return { runId: `run-${attempts.length}` }; } } });
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN"); await hooks.beforeCommit(connection, { before, after, now }); await connection.query("ROLLBACK");
      expect((await pool.query("SELECT id FROM runtime_job_dispatches WHERE id=$1", [attempts[0]])).rowCount).toBe(0);
      await connection.query("BEGIN"); await hooks.beforeCommit(connection, { before, after, now }); await connection.query("COMMIT");
    } finally { connection.release(); }
    expect(attempts).toHaveLength(2); expect(attempts[0]).not.toBe(attempts[1]);
    expect((await pool.query("SELECT id FROM runtime_job_dispatches")).rows).toEqual([{ id: attempts[1] }]);
  });

  it("does not readmit unchanged work and obsoletes work removed by a transition", async () => {
    let calls = 0;
    const hooks = createRuntimeJobHooks({ admission: { async admit() { calls++; return { runId: `run-${calls}` }; } } });
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN"); await hooks.beforeCommit(connection, { before, after, now }); await connection.query("COMMIT");
      await connection.query("BEGIN"); await hooks.beforeCommit(connection, { before: after, after, now: new Date(now.getTime() + 1000) }); await connection.query("COMMIT");
      expect(calls).toBe(1);
      await connection.query("BEGIN"); await hooks.beforeCommit(connection, { before: after, after: before, now }); await connection.query("COMMIT");
    } finally { connection.release(); }
    expect((await pool.query("SELECT status FROM runtime_jobs")).rows).toEqual([{ status: "obsolete" }]);
    expect(calls).toBe(1);
  });
});
