// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { databaseSchemaSql } from "../database-schema/schema";
import { readCanonicalMaintenanceState } from "./maintenance";
import { initializationSql } from "./initialization";

const email = "test@example.test";
const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(connectionString);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw Error("Solo locale");
async function isolated(action: (pool: Pool, render: (target: string, address?: string) => string) => Promise<void>) {
  const schema = "init_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString, options: "-c search_path=" + schema });
  // Only test fixtures may replace the fixed database and schema. The CLI has no such switch.
  const render = (name: string, address = email) => initializationSql(name, address)
    .replace("'pizzaos_" + name + "'", "'pizzaos_individual_test'").replace(/\bpublic\b/g, schema);
  try {
    await pool.query("CREATE SCHEMA " + schema);
    await pool.query(await databaseSchemaSql());
    await action(pool, render);
  } finally {
    try { await pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE"); }
    finally { await pool.end(); }
  }
}

it("limits generation to explicit commercial targets and a single verified email", () => {
  expect(() => initializationSql("pilot", email)).toThrow();
  expect(() => initializationSql("sandbox", "")).toThrow();
  expect(() => initializationSql("production", email + ",two@example.test")).toThrow();
  expect(initializationSql("production", email)).not.toContain(email);
});

it.each(["sandbox", "production"])("serializes first runs on %s and preserves leads and identity", { timeout: 30000 }, async name => {
  await isolated(async (pool, render) => {
    await pool.query("INSERT INTO pizzaos_site_leads(id,payload) VALUES('keep','{}')");
    await expect(pool.query(initializationSql(name, email))).rejects.toThrow("Destinazione");
    await Promise.all([pool.query(render(name)), pool.query(render(name))]);
    const db = await pool.connect();
    try {
      expect(await readCanonicalMaintenanceState(db)).toEqual({ stores: {}, orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0 });
    } finally { db.release(); }
    const before = (await pool.query('SELECT id,email,"emailVerified" FROM users')).rows;
    expect(before).toEqual([{ id: expect.any(Number), email, emailVerified: expect.any(Date) }]);
    await expect(pool.query(render(name, "other@example.test"))).rejects.toThrow("Verifica archivio");
    expect((await pool.query('SELECT id,email,"emailVerified" FROM users')).rows).toEqual(before);
    expect((await pool.query("SELECT id,payload FROM pizzaos_site_leads")).rows).toEqual([{ id: "keep", payload: {} }]);
    await pool.query("INSERT INTO ordering_entity_write_receipts DEFAULT VALUES");
    await expect(pool.query(render(name))).rejects.toThrow("Archivio non vuoto");
    expect((await pool.query("SELECT FROM ordering_entity_write_receipts")).rowCount).toBe(1);
  });
});

it("refuses partial archives and rolls back an interrupted activation", { timeout: 30000 }, async () => {
  await isolated(async (pool, render) => {
    const sql = render("sandbox");
    await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,'{}')");
    await expect(pool.query(sql)).rejects.toThrow("Archivio non vuoto");
    expect((await pool.query("SELECT snapshot FROM individual_ordering_state")).rows).toEqual([{ snapshot: {} }]);
    await pool.query("DELETE FROM individual_ordering_state");
    await pool.query("ALTER TABLE ordering_storage_control ADD CONSTRAINT stop_activation CHECK(mode='snapshot')");
    await expect(pool.query(sql)).rejects.toMatchObject({ constraint: "stop_activation" });
    for (const table of ["individual_ordering_state", "ordering_entity_records", "realtime_entity_state", "users", "customer_retention"]) {
      expect((await pool.query("SELECT FROM " + table)).rowCount).toBe(0);
    }
    await pool.query("ALTER TABLE ordering_storage_control DROP CONSTRAINT stop_activation");
    await pool.query(sql);
    expect((await pool.query("SELECT mode FROM ordering_storage_control")).rows).toEqual([{ mode: "entities" }]);
  });
});
