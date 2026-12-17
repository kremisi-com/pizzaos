// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { expect, it } from "vitest";
import { importXMenu, parseXMenu } from "./xmenu-import";
import { xmenuSchemaSql } from "./xmenu-schema";

const row = { date: "2026-03-01", minute: 1140, mode: "pickup", orders: 2, pizzas: 4, estimatedTimeOrders: 1 };
const sample = { version: 1, source: "xmenu", buckets: [row],
  coverage: { from: row.date, through: row.date, orders: 3, detailFrom: row.date, detailThrough: row.date } };

it("non ammette campi liberi, duplicati o quantità non coerenti", () => {
  expect(parseXMenu(sample)).toEqual([row]);
  for (const buckets of [[{ ...row, phone: "x" }], [row, row], [{ ...row, orderedAt: "x" }],
    [{ ...row, orders: 4 }], [{ ...row, estimatedTimeOrders: 3 }], [{ ...row, minute: 1141 }]]) {
    expect(() => parseXMenu({ ...sample, buckets })).toThrow();
  }
});

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
it.skipIf(!database)("importa una volta per sede ed epoca senza sovrascrivere una giornata diversa", async () => {
  const target = new URL(database ?? "");
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") throw new Error();
  const schema = "xmenu_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
  try {
    await pool.query(`CREATE SCHEMA ${schema};
      CREATE TABLE warehouse_publication (id int PRIMARY KEY,epoch uuid);
      INSERT INTO warehouse_publication VALUES(1,gen_random_uuid());
      CREATE TABLE warehouse_store_calendar(store_id text);
      INSERT INTO warehouse_store_calendar VALUES('a'),('b');
      ${xmenuSchemaSql}`);
    const results = await Promise.all([importXMenu(pool, "a", sample), importXMenu(pool, "a", sample)]);
    expect(results.map(r => r.inserted).sort()).toEqual([0, 1]);
    expect(await importXMenu(pool, "b", sample)).toEqual({ inserted: 1, total: 1 });
    await expect(importXMenu(pool, "absent", sample)).rejects.toThrow("Sede");
    await expect(importXMenu(pool, "a", { ...sample, buckets: [{ ...row, pizzas: 7 }] })).rejects.toThrow("giornata");
    await expect(importXMenu(pool, "a", { ...sample, buckets: [{ ...row, minute: 1185 }] })).rejects.toThrow("giornata");
    expect((await pool.query("SELECT pizzas FROM warehouse_xmenu_history")).rows).toEqual([{ pizzas: 4 }, { pizzas: 4 }]);
    await pool.query("UPDATE warehouse_publication SET epoch=gen_random_uuid()");
    expect((await importXMenu(pool, "a", sample)).inserted).toBe(1);
  } finally {
    try { await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); } finally { await pool.end(); }
  }
});
