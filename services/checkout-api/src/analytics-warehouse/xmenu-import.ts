import type { Pool } from "pg";
import { z } from "zod";

const count = z.int().min(0).max(2147483647);
const bucket = z.strictObject({
  date: z.iso.date(), minute: z.int().min(0).max(1439).multipleOf(15), mode: z.enum(["pickup", "delivery"]),
  orders: count.positive(), pizzas: count.nullable(), estimatedTimeOrders: count
});
const history = z.strictObject({
  version: z.literal(1), source: z.literal("xmenu"),
  coverage: z.strictObject({ from: z.iso.date(), through: z.iso.date(), orders: count.positive(),
    detailFrom: z.iso.date().nullable(), detailThrough: z.iso.date().nullable() }),
  buckets: z.array(bucket).min(1)
});

/** A single import is a complete snapshot for each included service date. */
export function parseXMenu(value: unknown) {
  const { coverage, buckets } = history.parse(value);
  const { from, through, detailFrom, detailThrough } = coverage;
  if (through < from || (detailFrom === null) !== (detailThrough === null) ||
    (detailFrom && detailThrough && (detailFrom < from || detailThrough > through || detailFrom > detailThrough))) {
    throw new Error("Copertura XMenu incoerente.");
  }
  const seen = new Set<string>();
  let total = 0;
  for (const row of buckets) {
    const key = [row.date, row.minute, row.mode].join("/");
    if (seen.has(key) || row.estimatedTimeOrders > row.orders || (!detailFrom && row.pizzas !== null)) {
      throw new Error("Fascia XMenu non valida o duplicata.");
    }
    total += row.orders;
    seen.add(key);
  }
  if (total > coverage.orders) throw new Error("Conteggio XMenu incoerente.");
  return buckets;
}

export async function importXMenu(pool: Pool, storeId: string, value: unknown) {
  const buckets = parseXMenu(value);
  if (!storeId.trim()) throw new Error("Indica la sede.");
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout='10s'");
    const { rows } = await connection.query<{ epoch: string }>(
      `SELECT epoch FROM warehouse_publication WHERE id=1 FOR SHARE`);
    const epoch = rows[0]?.epoch;
    if (!epoch || !(await connection.query("SELECT 1 FROM warehouse_store_calendar WHERE store_id=$1", [storeId])).rowCount) {
      throw new Error("Sede non pubblicata.");
    }
    await connection.query("SELECT pg_advisory_xact_lock(hashtextextended('xmenu:' || $1::text,0))", [storeId]);
    const incoming = JSON.stringify(buckets);
    const input = `SELECT date AS local_date,minute,mode,orders,pizzas,"estimatedTimeOrders" AS estimated_time_orders
       FROM jsonb_to_recordset($3::jsonb) AS b(date date, minute int, mode text, orders int, pizzas int, "estimatedTimeOrders" int)`;
    const conflict = await connection.query(`WITH incoming AS (${input}), prior AS (
      SELECT local_date,minute,mode,orders,pizzas,estimated_time_orders FROM warehouse_xmenu_history
      WHERE epoch=$1 AND store_id=$2 AND local_date IN (SELECT local_date FROM incoming)
    )
    SELECT 1 FROM (
      (TABLE prior EXCEPT TABLE incoming)
      UNION ALL
      (SELECT * FROM incoming WHERE local_date IN (SELECT local_date FROM prior) EXCEPT TABLE prior)
    ) mismatch LIMIT 1`, [epoch, storeId, incoming]);
    if (conflict.rowCount) throw new Error("Una giornata già importata ha valori differenti.");
    const result = await connection.query(`WITH incoming AS (${input})
      INSERT INTO warehouse_xmenu_history(epoch,store_id,local_date,minute,mode,orders,pizzas,estimated_time_orders)
      SELECT $1,$2,incoming.* FROM incoming ON CONFLICT DO NOTHING`, [epoch, storeId, incoming]);
    await connection.query("COMMIT");
    return { inserted: result.rowCount, total: buckets.length };
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally {
    connection.release();
  }
}
