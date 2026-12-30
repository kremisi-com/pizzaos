import type { Pool, PoolClient } from "pg";
import type { ReleaseEntry } from "@pizzaos/domain";
import { conflict } from "./contracts";

type Db = Pool | PoolClient;
export async function locked<T>(pool: Pool, fn: (db: PoolClient) => Promise<T>) {
  const conn = await pool.connect();
  try {
    await conn.query("BEGIN");
    await conn.query("SET LOCAL statement_timeout = '6s'");
    await conn.query("SELECT pg_advisory_xact_lock(93012607)");
    const value = await fn(conn);
    await conn.query("COMMIT");
    return value;
  } catch (error) {
    await conn.query("ROLLBACK");
    throw error;
  } finally {
    conn.release();
  }
}
type Group = "release-history" | "release-version" | "release-monitor";
export async function save(db: Db, namespace: Group, id: string, document: unknown) {
  await db.query(
    `INSERT INTO ordering_entity_records(namespace,id,version,document) VALUES($1,$2,1,$3)
    ON CONFLICT(namespace,id) DO UPDATE SET document=excluded.document,version=ordering_entity_records.version+1`,
    [namespace, id, JSON.stringify(document)]
  );
}
export async function list<T>(db: Db, namespace: Group) {
  const { rows } = await db.query<{ document: T }>(
    `SELECT document FROM ordering_entity_records WHERE namespace=$1
    ORDER BY COALESCE(document->>'created',document->>'date') DESC,id DESC`,
    [namespace]
  );
  return rows.map((row) => row.document);
}
export async function getRequest(db: Db, id: string) {
  const { rows } = await db.query<{ document: ReleaseEntry }>(
    "SELECT document FROM ordering_entity_records WHERE namespace='release-history' AND id=$1",
    [id]
  );
  return rows[0]?.document;
}
export async function update(pool: Pool, id: string, fn: (entry: ReleaseEntry) => ReleaseEntry) {
  return locked(pool, async (db) => {
    const entry = await getRequest(db, id);
    if (!entry) conflict();
    const next = fn(entry);
    await save(db, "release-history", id, next);
    return next;
  });
}
