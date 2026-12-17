import type { IndividualSlot, WeeklyOrderSchedule } from "@pizzaos/domain";
import type { Pool } from "pg";
import {forecastOrders} from "../seasonal-demand";
import { upcomingOrderSlots } from "../order-calendar";
import { weeklyPublication } from "./weekly-publication";

const modelVersion = "seasonal-median.v1";
const freshnessMs = 15 * 60_000;
const dayMs = 86_400_000;

type StoreSchedule = {
  split: number; departments: {id:string; name:string}[];
  acceptingOrders: boolean; timeZone: string; orderSchedule?: WeeklyOrderSchedule;
  slots?: IndividualSlot[]; protectedDates?: Record<string, IndividualSlot[]>;
};
interface StoreDue { store_id: string; value: StoreSchedule; target_date: string }
interface ObservedSlot { local_date: string; starts_at: Date; ends_at: Date; submitted_orders: string }
interface ForecastPublication { epoch: string; source_observed_at: Date; oldest_pending_at: Date | null }

export {forecastOrders};

export function comparableSlot(date: string, start: number, end: number, timeZone: string) {
  const format = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${new Date(date).getUTCDay()}:${format.format(start)}:${format.format(end)}:${end - start}`;
}

export async function publishWarehouseForecast(pool: Pool, now = new Date()): Promise<{ stores: number; slots: number }> {
  const connection = await pool.connect();
  let slots = 0;
  try {
    await connection.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await connection.query("SET LOCAL transaction_timeout='60s'");
    const lock = await connection.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtextextended('pizzaos-warehouse-forecast:'||current_database()||':'||current_schema(),0)) AS acquired");
    const publication = lock.rows[0].acquired ? (await connection.query<ForecastPublication>(
      "SELECT epoch,source_observed_at,oldest_pending_at FROM warehouse_publication WHERE id=1")).rows[0] : undefined;
    const tooOld = now.getTime() - freshnessMs;
    if (!publication || publication.source_observed_at.getTime() < tooOld ||
      (publication.oldest_pending_at && publication.oldest_pending_at.getTime() < tooOld)) {
      await connection.query("COMMIT");
      return { stores: 0, slots: 0 };
    }
    const stores = (await connection.query<StoreDue>(`
      SELECT c.store_id,(clock.local_now::date+1)::text AS target_date,
        jsonb_build_object('timeZone',c.time_zone,'acceptingOrders',c.accepting_orders,
          'orderSchedule',c.order_schedule,'slots',c.slots,'protectedDates',c.protected_dates,
          'split',c.meal_split,'departments',c.departments) AS value
      FROM warehouse_store_calendar c
      CROSS JOIN LATERAL (SELECT $2::timestamptz AT TIME ZONE c.time_zone AS local_now) clock
      WHERE c.accepting_orders AND clock.local_now::time >= time '03:00'
        AND NOT EXISTS (SELECT 1 FROM warehouse_forecast_runs r WHERE r.epoch=$1
          AND r.store_id=c.store_id AND r.target_date=clock.local_now::date+1)
      ORDER BY c.store_id LIMIT 100`, [publication.epoch, now])).rows;
    for (const { store_id, target_date, value } of stores) {
      const store = { id: store_id, timeZone: value.timeZone, orderSchedule: value.orderSchedule ?? undefined, slots: value.slots ?? [] };
      const target = Date.parse(target_date);
      const schedule = upcomingOrderSlots({ protectedOrderCalendars: { [store_id]: value.protectedDates ?? {} } }, store, now.getTime());
      const relevant = schedule.filter(slot => slot.endsAt && localDate(slot.startsAt, value.timeZone) === target_date && slot.capacity > 0);
      const history = (await connection.query<ObservedSlot>(`
        SELECT local_date::text,starts_at,ends_at,submitted_orders FROM warehouse_slot_activity
        WHERE store_id=$1 AND mode='all' AND ends_at IS NOT NULL AND capacity>0 AND occupied<capacity
          AND submitted_orders<capacity AND local_date BETWEEN $2::date-56 AND $2::date-1
          AND ends_at < $3::timestamptz AND observed_at <= $3::timestamptz
        ORDER BY local_date,starts_at,slot_id`, [store_id, target_date, now])).rows;
      const byWindow = new Map<string, Map<string, number>>();
      for (const row of history) {
        const key = comparableSlot(row.local_date, row.starts_at.getTime(), row.ends_at.getTime(), value.timeZone);
        const days = byWindow.get(key) ?? new Map<string, number>();
        if (!days.has(row.local_date) && Date.parse(row.local_date) + dayMs <= target) {
          days.set(row.local_date, Number(row.submitted_orders));
        }
        byWindow.set(key, days);
      }
      // Separate service calendars can offer identical pickup and delivery intervals.
      const unique = new Map(relevant.map(slot => [JSON.stringify([slot.startsAt, slot.endsAt]), slot]));
      const forecasts = [...unique.values()].map(slot => {
        const starts = Date.parse(slot.startsAt);
        const ends = Date.parse(slot.endsAt ?? slot.startsAt);
        const samples = [...byWindow.get(comparableSlot(target_date, starts, ends, value.timeZone))?.values() ?? []];
        const { expected, lower, upper } = forecastOrders(samples);
        return { starts_at: slot.startsAt, ends_at: slot.endsAt, capacity: slot.capacity,
          expected_orders: expected, lower_orders: lower, upper_orders: upper, samples };
      });
      const weekly = await weeklyPublication(connection, publication.epoch, store_id, now, target_date, schedule, value);
      const run = await connection.query(`INSERT INTO warehouse_forecast_runs(epoch,store_id,target_date,issued_at,source_observed_at,model_version,weekly)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) ON CONFLICT DO NOTHING`,
      [publication.epoch, store_id, target_date, now, publication.source_observed_at, modelVersion, JSON.stringify(weekly)]);
      if (run.rowCount && forecasts.length) {
        await connection.query(`INSERT INTO warehouse_slot_forecasts(epoch,store_id,target_date,starts_at,ends_at,capacity,
          expected_orders,lower_orders,upper_orders,samples)
          SELECT $1,$2,$3,f.* FROM jsonb_to_recordset($4::jsonb) AS f(starts_at timestamptz,ends_at timestamptz,capacity int,
            expected_orders int,lower_orders int,upper_orders int,samples int[])`,
        [publication.epoch, store_id, target_date, JSON.stringify(forecasts)]);
        slots += forecasts.length;
      }
    }
    await connection.query("COMMIT");
    return { stores: stores.length, slots };
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }
}

function localDate(iso: string, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(iso)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export async function scoreWarehouseForecast(pool: Pool) {
  return (await pool.query(`
    SELECT f.store_id,count(*)::integer AS evaluated,
      avg(abs(f.expected_orders-a.submitted_orders))::float8 AS mae,
      avg(f.expected_orders-a.submitted_orders)::float8 AS bias,
      avg(abs(f.samples[cardinality(f.samples)]-a.submitted_orders))::float8 AS naive_mae,
      avg((a.submitted_orders BETWEEN f.lower_orders AND f.upper_orders)::integer)::float8 AS interval_coverage
    FROM warehouse_slot_forecasts f JOIN warehouse_publication p USING (epoch)
    JOIN warehouse_slot_activity a ON a.store_id=f.store_id AND a.local_date=f.target_date AND a.mode='all'
      AND a.starts_at=f.starts_at AND a.ends_at=f.ends_at
    WHERE f.expected_orders IS NOT NULL AND a.ends_at < p.source_observed_at
      AND a.occupied < a.capacity AND a.submitted_orders < a.capacity
    GROUP BY f.store_id ORDER BY f.store_id`)).rows;
}
