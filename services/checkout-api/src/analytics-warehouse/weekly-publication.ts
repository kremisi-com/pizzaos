import { mealAt, type IndividualSlot, type PilotForecastResult, type PilotWeeklyForecastDay, type WeeklyOrderSchedule } from "@pizzaos/domain";
import type { PoolClient } from "pg";
import type { AnalyticsSlice } from "./access";
import { ovenCycles } from "../oven-capacity";
import { localTime } from "../planning-time";
import { collectDemand, offset, predictService, type DemandBucket } from "./weekly-demand";

type Actual = Pick<PilotForecastResult, "localDate" | "meal" | "actualOrders" | "actualPizzas">;
interface Run { days: PilotWeeklyForecastDay[]; actuals: Actual[]; split: number; version: string }

export async function weeklyPublication(connection: PoolClient, epoch: string, storeId: string, now: Date, tomorrow: string,
  slots: IndividualSlot[], config: { split: number; departments: {id:string; name:string}[]; timeZone: string; orderSchedule?: WeeklyOrderSchedule }) {
  const { split, departments, timeZone } = config;
  const rows = (await connection.query<DemandBucket>(`
    SELECT local_date::text AS date,
      (extract(hour FROM t)*60 + extract(minute FROM t))::integer AS minute, value->>'mode' AS mode,
      1 AS orders, (value#>>'{load,pizzas}')::integer AS pizzas, (value#>>'{load,ovenUnits}')::integer AS "ovenUnits",
      CASE WHEN value#>>'{load,mapped}'='1' THEN value->'load' END AS departments, 'native' AS source, 0 AS estimated
    FROM warehouse_current
    CROSS JOIN LATERAL (SELECT (value->>'startsAt')::timestamptz AT TIME ZONE (value->>'timeZone') AS t) clock
    WHERE epoch=$1 AND store_id=$2 AND kind='order' AND value IS NOT NULL AND observed_at <= $4
      AND local_date BETWEEN $3::date-120 AND $3::date+6
      AND value->>'status' IN ('accepted','preparing','ready','out_for_delivery','completed')
    UNION ALL
    SELECT local_date::text,minute,mode,orders,pizzas,NULL,NULL,'xmenu',estimated_time_orders
    FROM warehouse_xmenu_history WHERE epoch=$1 AND store_id=$2 AND imported_at <= $4
      AND local_date BETWEEN $3::date-120 AND $3::date-2`, [epoch, storeId, tomorrow, now])).rows;
  const history = collectDemand(rows, split);
  const days: PilotWeeklyForecastDay[] = [];
  const starts = slots.filter(slot => slot.capacity > 0).map(slot => localTime(Date.parse(slot.startsAt), timeZone));
  const calendar = config.orderSchedule?.services;
  for (let horizonDays = 1; horizonDays <= 7; horizonDays++) {
    const localDate = offset(tomorrow, horizonDays - 1);
    const cycles = calendar ? ovenCycles(calendar, localDate) : null;
    for (const meal of ["lunch", "dinner"] as const) {
      if (!starts.some(start => start.date === localDate && mealAt(start.time, split) === meal)) continue;
      const capacity = cycles?.filter(cycle => mealAt(cycle.start, split) === meal)
        .reduce((sum, cycle) => sum + cycle.free, 0) ?? null;
      days.push(predictService(history, { storeId, localDate, horizonDays, meal, capacity, issuedAt: now.toISOString() }, departments));
    }
  }
  const actuals = history.filter(day => day.source === "native" && day.date < offset(tomorrow, -1) && day.date >= offset(tomorrow, -32))
    .map(day => ({ localDate: day.date, meal: day.meal, actualOrders: day.orders, actualPizzas: day.pizzas }));
  return { days, actuals, split, version: "meal.v1" } satisfies Run;
}

/** Reconcile the frozen horizons with the latest completed native service days only. */
export function weeklyReport(records: { weekly: Run; target_date: string }[], tomorrow: string) {
  const latest = records.find(row => row.target_date === tomorrow)?.weekly;
  const forecastResults: PilotForecastResult[] = [];
  if (latest) for (const { weekly } of records) {
    if (weekly.split !== latest.split) continue;
    for (const day of weekly.days) {
      const actual = latest.actuals.find(entry => entry.localDate === day.localDate && entry.meal === day.meal);
      if (actual) forecastResults.push({ ...actual, storeId: day.storeId, horizonDays: day.horizonDays,
        expectedOrders: day.orders.expected, expectedPizzas: day.pizzas.expected });
    }
  }
  return { weeklyForecast: latest?.days ?? [], forecastResults };
}

export async function readWeeklyReport(connection: PoolClient, epoch: string, storeId: string, now: Date, scope: AnalyticsSlice[]) {
  const rows = (await connection.query<{ weekly: Run; target_date: string; tomorrow: string; issued: string }>(`
    SELECT r.weekly,r.target_date::text,(local_today+1)::text AS tomorrow,
      (r.issued_at AT TIME ZONE c.time_zone)::date::text AS issued
    FROM warehouse_forecast_runs r JOIN warehouse_store_calendar c USING (store_id)
    CROSS JOIN LATERAL (SELECT ($3::timestamptz AT TIME ZONE c.time_zone)::date AS local_today) clock
    WHERE r.epoch=$1 AND r.store_id=$2 AND r.weekly IS NOT NULL AND r.issued_at <= $3
      AND r.target_date BETWEEN local_today-38 AND local_today+1 ORDER BY r.target_date DESC`,
  [epoch, storeId, now])).rows;
  const allowed = (date: string) => scope.some(slice => slice.store_id === storeId &&
    slice.from_date <= date && date <= slice.through_date);
  const authorized = rows.filter(row => allowed(row.issued)).map(({ weekly, target_date }) => ({
    target_date, weekly: { ...weekly,
      days: weekly.days.filter(day => day.storeId === storeId && allowed(day.localDate)),
      actuals: weekly.actuals.filter(entry => allowed(entry.localDate)) }
  }));
  return weeklyReport(authorized, rows[0]?.tomorrow ?? "");
}
