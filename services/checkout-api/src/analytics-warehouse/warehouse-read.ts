import type { Pool } from "pg";
import type { PilotAnalyticsForecast, PilotAnalyticsProduct, PilotAnalyticsTotals, PilotAnalyticsWorkload } from "@pizzaos/domain";
import type { AnalyticsSlice } from "./access";
import { readWeeklyReport } from "./weekly-publication";

const scopeSql = `WITH scope AS (
  SELECT * FROM jsonb_to_recordset($1::jsonb) AS s(store_id text, from_date date, through_date date)
)`;
const inScope = (table: string, day: string) => `JOIN scope s ON s.store_id = ${table}.store_id AND ${table}.${day} BETWEEN s.from_date AND s.through_date`;

interface Publication {
  epoch: string;
  source_observed_at: Date;
  source_bootstrapped_at: Date | null;
  oldest_pending_at: Date | null;
}
interface TotalsRow { completed: string; cancelled: string; sales: string }
interface ProductRow { store_id: string; product_id: string; product_name: string; quantity: string }
interface WorkloadRow {
  store_id: string; local_date: string; starts_at: Date; ends_at: Date | null;
  capacity: number | null; occupied: number | null; submitted_orders: string;
}
interface ForecastRow {
  store_id: string; target_date: string; starts_at: Date; ends_at: Date; capacity: number;
  expected_orders: number | null; lower_orders: number | null; upper_orders: number | null; issued_at: Date;
}
interface CoverageRow { coverage_from: string | null }

export const emptyAnalyticsTotals: PilotAnalyticsTotals = {
  completedOrders: 0, salesCents: 0, averageOrderCents: 0, cancelledOrders: 0
};
export interface WarehouseAnalyticsSnapshot extends Partial<Awaited<ReturnType<typeof readWeeklyReport>>> {
  updatedAt: string;
  oldestPendingAt: string | null;
  coverageFrom: string | null;
  totals: PilotAnalyticsTotals;
  products: (PilotAnalyticsProduct & { storeId: string })[];
  workload: PilotAnalyticsWorkload[];
  forecast: PilotAnalyticsForecast[];
}

export async function readWarehouseAnalytics(pool: Pool, slices: AnalyticsSlice[], forecastSlices: AnalyticsSlice[],
  storeIds: readonly string[], expectedEpoch: string, now: Date, details = true, weekly = false): Promise<WarehouseAnalyticsSnapshot | null> {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const publication = (await connection.query<Publication>(`
      SELECT epoch, source_observed_at, source_bootstrapped_at, oldest_pending_at FROM warehouse_publication WHERE id = 1`)).rows[0];
    if (!publication?.source_bootstrapped_at || publication.epoch !== expectedEpoch) {
      await connection.query("COMMIT");
      return null;
    }
    const scoped = JSON.stringify(slices);
    const total = (await connection.query<TotalsRow>(`${scopeSql}
      SELECT coalesce(sum(completed_orders), 0)::text AS completed,
        coalesce(sum(cancelled_orders), 0)::text AS cancelled, coalesce(sum(sales_cents), 0)::text AS sales
      FROM warehouse_daily_sales a ${inScope("a", "local_date")}`, [scoped])).rows[0];
    const products = (await connection.query<ProductRow>(`${scopeSql}
      SELECT a.store_id,a.product_id,
        (array_agg(a.product_name ORDER BY a.latest_at DESC,a.latest_order_id ASC))[1] AS product_name,
        sum(a.quantity)::text AS quantity FROM warehouse_daily_products a ${inScope("a", "local_date")}
      GROUP BY a.store_id,a.product_id`, [scoped])).rows;
    const coverage = (await connection.query<CoverageRow>(`
      SELECT max(least(
        (SELECT min(local_date) FROM warehouse_daily_sales WHERE store_id = permitted.id),
        ($2::timestamptz AT TIME ZONE coalesce(c.time_zone, 'Europe/Rome'))::date
      ))::text AS coverage_from FROM unnest($1::text[]) AS permitted(id)
      LEFT JOIN warehouse_store_calendar c ON c.store_id=permitted.id`,
    [storeIds, publication.source_bootstrapped_at])).rows[0];

    const workload = details ? (await connection.query<WorkloadRow>(`${scopeSql}
      SELECT a.store_id,a.local_date::text,a.starts_at,a.ends_at,a.capacity,a.occupied,a.submitted_orders
        FROM warehouse_slot_activity a ${inScope("a", "local_date")}
        WHERE a.mode = 'all' ORDER BY a.starts_at,a.store_id,a.slot_id`, [scoped])).rows : [];
    const forecast = details ? (await connection.query<ForecastRow>(`${scopeSql}
      SELECT a.store_id,a.target_date::text,a.starts_at,a.ends_at,a.capacity,
        a.expected_orders,a.lower_orders,a.upper_orders,r.issued_at
      FROM warehouse_slot_forecasts a ${inScope("a", "target_date")}
      JOIN warehouse_forecast_runs r ON r.epoch=a.epoch AND r.store_id=a.store_id AND r.target_date=a.target_date
      JOIN warehouse_store_calendar c ON c.store_id=a.store_id
      WHERE a.epoch = $2::uuid AND a.target_date=($3::timestamptz AT TIME ZONE c.time_zone)::date+1 ORDER BY a.starts_at,a.store_id`,
    [JSON.stringify(forecastSlices), publication.epoch, now])).rows : [];
    const report = weekly && details && storeIds.length === 1
      ? await readWeeklyReport(connection, publication.epoch, storeIds[0], now, forecastSlices) : {};
    await connection.query("COMMIT");
    const completedOrders = Number(total.completed);
    const salesCents = Number(total.sales);
    return {
      updatedAt: publication.source_observed_at.toISOString(),
      ...report,
      oldestPendingAt: publication.oldest_pending_at?.toISOString() ?? null,
      coverageFrom: coverage.coverage_from,
      totals: { completedOrders, salesCents, averageOrderCents: completedOrders === 0 ? 0 : Math.round(salesCents / completedOrders),
        cancelledOrders: Number(total.cancelled) },
      products: products.map(row => ({ storeId: row.store_id, productId: row.product_id, name: row.product_name, quantity: Number(row.quantity) }))
        .sort((a, b) => b.quantity - a.quantity || a.productId.localeCompare(b.productId) || a.storeId.localeCompare(b.storeId)),
      workload: workload.map(row => ({ storeId: row.store_id, localDate: row.local_date, startsAt: row.starts_at.toISOString(),
        endsAt: (row.ends_at ?? row.starts_at).toISOString(), capacity: row.capacity, occupied: row.occupied,
        submittedOrders: Number(row.submitted_orders) })),
      forecast: forecast.map(row => ({ storeId: row.store_id, localDate: row.target_date, startsAt: row.starts_at.toISOString(),
        endsAt: row.ends_at.toISOString(), capacity: row.capacity, expectedOrders: row.expected_orders,
        lowerOrders: row.lower_orders, upperOrders: row.upper_orders, issuedAt: row.issued_at.toISOString() }))
    };
  } catch (error) {
    await connection.query("ROLLBACK");
    throw error;
  } finally { connection.release(); }
}
