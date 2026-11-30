// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectRealtimeChanges } from "./repository";

const schema = `realtime_repository_contract_${randomUUID().replaceAll("-", "")}`;
let admin: Pool;
let pool: Pool;

function snapshot(status = "pending_payment", withMembership = true) {
  return {
    stores: { "store-a": { id: "store-a", products: [], ingredients: [], slots: [] } },
    memberships: withMembership ? [{ storeId: "store-a", email: "operator@example.test" }] : [],
    orders: { "order-a": { id: "order-a", storeId: "store-a", customerId: "customer-a", status } },
    events: [], cursor: 0,
  };
}

async function revisions() {
  const result = await pool.query<{ revision: string; value_hash: string }>(
    "SELECT revision::text, value_hash FROM realtime_revisions WHERE scope_kind = $1 AND scope_id = $2 AND topic = $3",
    ["customer", "customer-a", "orders"],
  );
  expect(result.rows).toHaveLength(1);
  return result.rows[0];
}

beforeAll(async () => {
  const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!databaseUrl || new URL(databaseUrl).pathname !== "/pizzaos_individual_test") {
    throw new Error("PIZZAOS_TEST_DATABASE_URL must target pizzaos_individual_test");
  }
  admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  await pool.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
});

afterAll(async () => {
  await pool?.end();
  if (admin) {
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});

beforeEach(async () => {
  await pool.query("TRUNCATE realtime_revisions, realtime_grants");
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await projectRealtimeChanges(connection, { before: { stores: {}, memberships: [], orders: {}, events: [], cursor: 0 }, after: snapshot() });
    await connection.query("COMMIT");
  } finally {
    await connection.query("ROLLBACK");
    connection.release();
  }
});

describe("PostgreSQL realtime projection transaction contract", () => {
  it("commits revisions with increasing generations only when observable state changes", async () => {
    const connection = await pool.connect();
    try {
      const initial = await revisions();
      await connection.query("BEGIN");
      await projectRealtimeChanges(connection, { before: snapshot(), after: snapshot("completed") });
      await connection.query("COMMIT");
      const changed = await revisions();
      expect(BigInt(changed.revision)).toBeGreaterThan(BigInt(initial.revision));
      expect(changed.value_hash).not.toBe(initial.value_hash);
      const same = { ...snapshot("completed"), cursor: 5 };
      await connection.query("BEGIN");
      await projectRealtimeChanges(connection, { before: snapshot("completed"), after: same });
      await connection.query("COMMIT");
      expect(await revisions()).toEqual(changed);
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  });

  it("does not publish revisions after transaction rollback", async () => {
    const original = await revisions();
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await projectRealtimeChanges(connection, { before: snapshot(), after: snapshot("completed") });
      await connection.query("ROLLBACK");
      expect(await revisions()).toEqual(original);
    } finally {
      connection.release();
    }
  });

  it("revokes membership grants atomically and preserves them if revocation rolls back", async () => {
    const grants = () => pool.query<{ topic: string }>(
      "SELECT topic FROM realtime_grants WHERE subject_kind = $1 AND subject_id = $2 AND scope_kind = $3 AND scope_id = $4 ORDER BY topic",
      ["actor", "email:operator@example.test", "store", "store-a"],
    );
    const original = (await grants()).rows;
    expect(original.length).toBeGreaterThan(0);
    const connection = await pool.connect();
    try {
      await connection.query("BEGIN");
      await projectRealtimeChanges(connection, { before: snapshot(), after: snapshot("pending_payment", false) });
      await connection.query("ROLLBACK");
      expect((await grants()).rows).toEqual(original);
      await connection.query("BEGIN");
      await projectRealtimeChanges(connection, { before: snapshot(), after: snapshot("pending_payment", false) });
      await connection.query("COMMIT");
      expect((await grants()).rows).toEqual([]);
    } finally {
      await connection.query("ROLLBACK");
      connection.release();
    }
  });
});
