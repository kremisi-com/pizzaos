import type { Pool } from "pg";
import { readOrderingMaintenanceState, lockOrderingMaintenance, isOrderingTestDatabase } from "../entity-ordering-repository";
import { emptyOrderingState } from "../postgres-repository";
import type { AnalyticsState } from "../analytics/journal";
import { captureAnalyticsChanges } from "./capture";

export async function inspectAnalyticsSource(source: Pool) {
  const { rows } = await source.query<{
    active: boolean; bootstrapped: boolean; storeIds: string[] | null; terminalEntries: number; orders: number; stores: number;
  }>(`SELECT
    (SELECT mode='entities' FROM ordering_storage_control WHERE id=1) AS active,
    (state.bootstrapped_at IS NOT NULL) AS bootstrapped,state.store_ids AS "storeIds",
    count(*) FILTER(WHERE namespace='ordering-analytics-entries')::integer AS "terminalEntries",
    count(*) FILTER(WHERE namespace='ordering-orders')::integer AS orders,
    count(*) FILTER(WHERE namespace='ordering-stores')::integer AS stores
    FROM warehouse_source_state state
    LEFT JOIN ordering_entity_records records ON namespace IN('ordering-analytics-entries','ordering-orders','ordering-stores')
      AND (state.store_ids IS NULL OR coalesce(records.store_id,records.id)=ANY(state.store_ids))
    WHERE state.id=1 GROUP BY state.bootstrapped_at,state.store_ids`);
  if (!rows[0]) throw new Error("Sorgente analytics assente.");
  return rows[0];
}

/** Explicit maintenance. Writer exclusion gives the baseline a clean boundary with incremental exports. */
export async function bootstrapAnalyticsSource(source: Pool, options: { reset?: boolean; environment?: string; storeIds?: readonly string[] } = {}) {
  const connection = await source.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout='2s'");
    await connection.query("SET LOCAL transaction_timeout='60s'");
    if (options.reset && (options.environment !== "test" || !await isOrderingTestDatabase(connection))) {
      throw new Error("Il reset analytics richiede un database esplicitamente di test.");
    }
    await lockOrderingMaintenance(connection);
    const control = await connection.query<{mode: string}>("SELECT mode FROM ordering_storage_control WHERE id=1");
    if (control.rows[0]?.mode !== "entities") throw new Error("Entità ordini inattive.");
    const { rows } = await connection.query<{ bootstrapped_at: Date | null; store_ids: string[] | null }>(
      "SELECT bootstrapped_at,store_ids FROM warehouse_source_state WHERE id=1 FOR UPDATE");
    if (!rows[0]) throw new Error("Sorgente analytics assente.");
    if (rows[0].bootstrapped_at && !options.reset) throw new Error("Baseline analytics già registrata.");
    const storeIds = options.storeIds === undefined ? rows[0].store_ids : [...new Set(options.storeIds)].sort();
    const after = await readOrderingMaintenanceState(connection) as AnalyticsState;
    if (storeIds && (!storeIds.length || storeIds.some(id => !Object.hasOwn(after.stores,id)))) {
      throw new Error("Perimetro analytics con sedi assenti.");
    }
    const now = new Date();
    // A replacement epoch keeps old deliveries out, including delayed acknowledgements.
    await connection.query("UPDATE warehouse_source_state SET epoch=gen_random_uuid(),bootstrapped_at=$1,store_ids=$2 WHERE id=1", [now,storeIds]);
    if (options.reset) {
      await connection.query("DELETE FROM analytics_price_proposals");
      await connection.query("DELETE FROM warehouse_export_outbox");
    }
    await captureAnalyticsChanges(connection, { before: emptyOrderingState(), after, now });
    await connection.query("COMMIT");
    const includes = (id: string) => storeIds === null || storeIds.includes(id);
    return { storeIds, stores: Object.keys(after.stores).filter(includes).length,
      orders: Object.values(after.orders).filter(order => includes(order.storeId)).length,
      terminalEntries: Object.values(after.analytics?.entries ?? {}).filter(entry => includes(entry.storeId)).length };
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }
}

function businessDate(instant: string, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

interface SaleTotal { completed: number; cancelled: number; cents: number; }
interface ProductTotal { quantity: number; name: string; latestAt: number; latestOrderId: string; }
interface TerminalRow {
  id: string;
  store_id: string;
  occurred_at: string;
  time_zone: string;
  status: string;
  total_cents: number;
  refunded_cents: number;
  lines: { productId: string; name: string; quantity: number }[];
}

function difference(expected: Map<string, unknown>, actual: Map<string, unknown>) {
  let mismatched = 0;
  let missing = 0;
  let extra = 0;
  for (const [key, value] of expected) {
    if (!actual.has(key)) missing++;
    else if (JSON.stringify(value) !== JSON.stringify(actual.get(key))) mismatched++;
  }
  for (const key of actual.keys()) if (!expected.has(key)) extra++;
  return { sourceRows: expected.size, publishedRows: actual.size, missing, extra, mismatched };
}

export async function reconcileAnalyticsSales(source: Pool, warehouse: Pool) {
  const sourceConnection = await source.connect();
  const expectedSales = new Map<string, SaleTotal>();
  const expectedProducts = new Map<string, ProductTotal>();
  let sourceEpoch: string | null = null;
  let pending = true;
  try {
    await sourceConnection.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await sourceConnection.query("SET LOCAL transaction_timeout='60s'");
    const { rows: states } = await sourceConnection.query<{ epoch: string; pending: boolean; store_ids: string[] | null }>(`
      SELECT epoch,store_ids,EXISTS(SELECT 1 FROM warehouse_export_outbox outbox
        WHERE outbox.epoch=state.epoch AND outbox.delivered_at IS NULL) AS pending
      FROM warehouse_source_state state WHERE id=1 AND bootstrapped_at IS NOT NULL`);
    sourceEpoch = states[0]?.epoch ?? null;
    pending = states[0]?.pending ?? true;
    const { rows } = await sourceConnection.query<TerminalRow>(`SELECT entry.id,entry.store_id,
      entry.document->'value'->>'occurredAt' AS occurred_at,
      COALESCE(entry.document->'value'->>'timeZone',store.document->'value'->>'timeZone','Europe/Rome') AS time_zone,
      entry.document->'value'->>'status' AS status,
      (entry.document->'value'->>'totalCents')::integer AS total_cents,
      COALESCE((entry.document->'value'->>'refundedCents')::integer,0) AS refunded_cents,
      entry.document->'value'->'lines' AS lines
      FROM ordering_entity_records entry JOIN ordering_entity_records store
        ON store.namespace='ordering-stores' AND store.id=entry.store_id
      WHERE entry.namespace='ordering-analytics-entries'
        AND ($1::text[] IS NULL OR entry.store_id=ANY($1::text[]))`, [states[0]?.store_ids ?? null]);
    for (const row of rows) {
      const localDate = businessDate(row.occurred_at, row.time_zone);
      const key = JSON.stringify([row.store_id, localDate]);
      const total = expectedSales.get(key) ?? { completed: 0, cancelled: 0, cents: 0 };
      if (row.status === "completed") {
        total.completed++;
        total.cents += row.total_cents - Math.min(row.total_cents, Math.max(0, row.refunded_cents));
        const latestAt = Date.parse(row.occurred_at);
        for (const line of row.lines) {
          const productKey = JSON.stringify([row.store_id, localDate, line.productId]);
          const product = expectedProducts.get(productKey);
          const quantity = (product?.quantity ?? 0) + line.quantity;
          const isLatest = !product || latestAt > product.latestAt || latestAt === product.latestAt && row.id < product.latestOrderId;
          expectedProducts.set(productKey, isLatest
            ? { quantity, name: line.name, latestAt, latestOrderId: row.id }
            : { ...product, quantity });
        }
      } else if (row.status === "cancelled") total.cancelled++;
      expectedSales.set(key, total);
    }
    await sourceConnection.query("COMMIT");
  } catch (error) {
    await sourceConnection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { sourceConnection.release(); }

  const connection = await warehouse.connect();
  try {
    await connection.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await connection.query("SET LOCAL transaction_timeout='60s'");
    const { rows: publications } = await connection.query<{ epoch: string; backlog_count: string }>(
      "SELECT epoch,backlog_count FROM warehouse_publication WHERE id=1");
    const { rows: sales } = await connection.query<{
      store_id: string; local_date: string; completed_orders: string; cancelled_orders: string; sales_cents: string;
    }>(`SELECT store_id,local_date::text,completed_orders,cancelled_orders,sales_cents FROM warehouse_daily_sales`);
    const { rows: products } = await connection.query<{
      store_id: string; local_date: string; product_id: string; product_name: string;
      quantity: string; latest_at: Date; latest_order_id: string;
    }>(`SELECT store_id,local_date::text,product_id,product_name,quantity,latest_at,latest_order_id FROM warehouse_daily_products`);
    await connection.query("COMMIT");
    const salesDifference = difference(expectedSales, new Map(sales.map(row => [
      JSON.stringify([row.store_id, row.local_date]),
      { completed: Number(row.completed_orders), cancelled: Number(row.cancelled_orders), cents: Number(row.sales_cents) }
    ])));
    const productDifference = difference(expectedProducts, new Map(products.map(row => [
      JSON.stringify([row.store_id, row.local_date, row.product_id]),
      { quantity: Number(row.quantity), name: row.product_name, latestAt: row.latest_at.getTime(), latestOrderId: row.latest_order_id }
    ])));
    const comparable = !pending && publications[0]?.epoch === sourceEpoch && publications[0]?.backlog_count === "0";
    const matches = comparable && [salesDifference, productDifference].every(slice =>
      slice.missing === 0 && slice.extra === 0 && slice.mismatched === 0);
    return { comparable, matches, sales: salesDifference, products: productDifference };
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }
}
