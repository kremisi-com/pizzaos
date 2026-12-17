import { createHmac } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Pool } from "pg";
import { localTime, units } from "./planning-time";
import { forecastOrders } from "./seasonal-demand";
import { productType, type IndividualCart, type IndividualQuote, type IndividualSlot, type OperationalSetup } from "@pizzaos/domain";
import { departmentFor } from "./production-routing";
import type { IndividualStore, OperationalSettings } from "@pizzaos/domain";

type Load = Record<string, number>;
type Store = IndividualStore & { operationalSettings?: OperationalSettings };

export function requestedLoad(store: Store, lines: IndividualQuote["lines"], ovenUnits: number): Load {
  const settings = store.operationalSettings;
  const products = new Map(store.products.map(product => [product.id, product]));
  const load: Load = { samples: 1, pizzas: 0, ovenUnits, mapped: 1 };
  for (const { id, n, oven } of units(lines)) {
    const product = products.get(id);
    if (product && productType(product) === "pizza") load.pizzas += n;
    const department = settings && departmentFor(store, settings, id, oven);
    if (!department) load.mapped = 0;
    else {
      const key = "department:" + department;
      load[key] = (load[key] ?? 0) + n;
    }
  }
  return load;
}

type Sample = {
  load?: Load;
  orderRef?: string;
  createdAt?: string;
  store: string;
  day: string;
  hour: number;
  mode: string;
  preference: string | null;
  reason: string;
  offered: boolean;
  selected: string | null;
};
type Context = {
  id: string;
  commit: boolean;
  sample?: Sample;
  save?: (id: string, s: Sample, commit: boolean) => Promise<void>;
};
const request = new AsyncLocalStorage<Context>();

export function demandContext(id: unknown, route: string, next: () => void) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id) ||
    !/^\/v1\/pilot\/(quote|checkouts|groups\/:id\/(quote|checkout))$/.test(route)
  )
    return next();
  request.run({ id, commit: !route.endsWith("/quote") }, next);
}
export function observeDemand(
  save: NonNullable<Context["save"]>,
  cart: IndividualCart,
  zone: string | undefined,
  at: number,
  requested: IndividualSlot | undefined,
  selected: Pick<IndividualSlot, "startsAt"> | undefined,
  offered: boolean,
  automatic: boolean,
  measure: () => Load,
) {
  const ctx = request.getStore();
  if (!ctx) return;
  const time = localTime(
    requested ? Date.parse(requested.startsAt) : selected ? Date.parse(selected.startsAt) : at,
    zone,
  );
  let load: Load | undefined;
  try { load = measure(); } catch { /* Missing telemetry cannot block ordering. */ }
  ctx.save = save;
  ctx.sample = {
    load,
    store: cart.storeId,
    day: time.date,
    hour: Math.floor(time.time / 60),
    mode: cart.mode,
    preference: requested?.startsAt ?? null,
    selected: selected?.startsAt ?? null,
    offered,
    reason: selected ? "available" : !requested && cart.slotId ? "closed" : automatic ? "planning" : "oven",
  };
}
function orderRef(secret: string, store: string, id: string) {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["checkout-demand", store, id]))
    .digest("hex");
}
export function attachDemandOrder(demand: Demand, store: string, id: string, createdAt:string) {
  const ctx = request.getStore();
  if (ctx?.sample?.store === store) {ctx.sample.orderRef = demand.ref(store, id);ctx.sample.createdAt=createdAt;}
}
export async function finishDemand(status: number) {
  const ctx = request.getStore();
  if (!ctx?.sample || !ctx.save || (!ctx.sample.orderRef && (status >= 500 || (status >= 400 && ctx.sample.selected))))
    return;
  try {
    await ctx.save(ctx.id, ctx.sample, ctx.commit && !!ctx.sample.orderRef);
  } catch {
    /* Measurements must never change checkout results. */
  }
}

export async function expireDemand(pool: Pick<Pool, "query">, secret: string) {
  // Read only operational states and opaque IDs for the stores with expiring checkouts.
  const due = await pool.query<{
    // Keep SQL microseconds. A JS Date would round down and leave due sessions unprocessed.
    cutoff: string;
    store_id: string;
    id: string;
    payment: string;
    submitted_at: string | null;
    status: string;
  }>(`
    WITH due AS (SELECT store_id,min(expires_at)-interval '24 hours' since FROM checkout_demand
      WHERE expires_at<=now() AND order_ref IS NOT NULL GROUP BY store_id)
    SELECT now()::text cutoff,o.store_id,o.id,o.payment,o.status,o.submitted_at FROM (SELECT 1) anchor LEFT JOIN
      (SELECT i.* FROM ordering_entity_order_index i JOIN due d ON d.store_id=i.store_id
        WHERE i.created_at >= to_char(d.since AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS')) o ON true`);
  const outcomes = due.rows
    .filter((r) => r.id)
    .map((r) => ({
      ref: orderRef(secret, r.store_id, r.id),
      state: r.submitted_at ? "submitted" : r.payment === "failed" || r.status === "cancelled" ? "failed" : "pending",
      at: r.submitted_at,
    }));
  await pool.query(
    `WITH removed AS (
    DELETE FROM checkout_demand WHERE expires_at<=$1 RETURNING *
  ), expired AS (
    SELECT d.*,CASE WHEN d.order_ref IS NULL THEN d.converted ELSE o.state='submitted' AND o.at::timestamptz<=d.expires_at END AS accepted,
      o.state FROM removed d LEFT JOIN jsonb_to_recordset($2::jsonb) AS o(ref text,state text,at text) ON o.ref=d.order_ref
  ), loads AS (
    SELECT store_id,day,hour,service,reason,k,sum(v::bigint) total
    FROM expired CROSS JOIN LATERAL jsonb_each_text(requested_load) AS x(k,v)
    GROUP BY store_id,day,hour,service,reason,k
  ), measured AS (
    SELECT store_id,day,hour,service,reason,jsonb_object_agg(k,total) requested_load
    FROM loads GROUP BY store_id,day,hour,service,reason
  ), counts AS (
    SELECT store_id,day,hour,service,reason,count(*) attempts,count(*) FILTER(WHERE offered) offers,count(*) FILTER(WHERE accepted) conversions,
      count(*) FILTER(WHERE accepted AND preference IS NOT NULL AND preference<>selection) alternatives,
      count(*) FILTER(WHERE state='failed') failed,count(*) FILTER(WHERE order_ref IS NOT NULL AND accepted IS NOT TRUE AND state IS DISTINCT FROM 'failed') pending
    FROM expired GROUP BY store_id,day,hour,service,reason
  ) INSERT INTO checkout_demand_daily(store_id,day,hour,service,reason,attempts,offers,conversions,alternatives,failed,pending,requested_load)
    SELECT counts.*,measured.requested_load FROM counts LEFT JOIN measured USING(store_id,day,hour,service,reason)
    ORDER BY 1,2,3,4,5
    ON CONFLICT(store_id,day,hour,service,reason) DO UPDATE SET
      requested_load=(SELECT jsonb_object_agg(k,total) FROM (
        SELECT k,sum(v::bigint) total FROM (
          SELECT * FROM jsonb_each_text(checkout_demand_daily.requested_load)
          UNION ALL SELECT * FROM jsonb_each_text(excluded.requested_load)
        ) AS both_loads(k,v) GROUP BY k
      ) totals),
      attempts=checkout_demand_daily.attempts+excluded.attempts,offers=checkout_demand_daily.offers+excluded.offers,
      conversions=checkout_demand_daily.conversions+excluded.conversions,alternatives=checkout_demand_daily.alternatives+excluded.alternatives,
      failed=checkout_demand_daily.failed+excluded.failed,pending=checkout_demand_daily.pending+excluded.pending`,
    [due.rows[0]!.cutoff, JSON.stringify(outcomes)],
  );
}
export function checkoutDemand(pool: Pool, schedule: (time: string) => Promise<void>, secret: string) {
  return {
    ref: (store: string, id: string) => orderRef(secret, store, id),
    async save(id: string, s: Sample, commit: boolean) {
      const expires = new Date(Math.min(Date.now(),s.createdAt?Date.parse(s.createdAt):Infinity) + 86400000).toISOString();
      // The first observation admits the expiry task. Retries never extend retention.
      const existing = await pool.query(
        "SELECT expires_at FROM checkout_demand WHERE store_id=$1 AND session_id=$2",
        [s.store,id]
      );
      if (!existing.rowCount || commit) await schedule(expires);
      await pool.query(
        `INSERT INTO checkout_demand AS d(store_id,session_id,expires_at,day,hour,service,preference,reason,offered,selection,converted,order_ref,requested_load)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb WHERE $3::timestamptz>now()
        ON CONFLICT(store_id,session_id) DO UPDATE SET
          expires_at=least(d.expires_at,excluded.expires_at),
          requested_load=CASE WHEN d.preference IS NULL THEN excluded.requested_load ELSE d.requested_load END,
          preference=coalesce(d.preference,excluded.preference),
          day=CASE WHEN d.preference IS NULL THEN excluded.day ELSE d.day END,
          hour=CASE WHEN d.preference IS NULL THEN excluded.hour ELSE d.hour END,
          service=CASE WHEN d.preference IS NULL THEN excluded.service ELSE d.service END,
          reason=CASE WHEN d.preference IS NULL AND d.reason='available' THEN excluded.reason ELSE d.reason END,
          offered=d.offered OR excluded.offered, selection=excluded.selection,converted=excluded.converted,order_ref=excluded.order_ref
        WHERE NOT d.converted AND d.expires_at>now()`,
        [
          s.store,
          id,
          commit ? expires : existing.rows[0]?.expires_at ?? expires,
          s.day,
          s.hour,
          s.mode,
          s.preference,
          s.reason,
          s.offered,
          s.selected,
          commit,
          s.orderRef ?? null,
          s.load ? JSON.stringify(s.load) : null,
        ],
      );
    },
    async report(store: string): Promise<OperationalSetup["demand"]> {
      const { rows } = await pool.query<{
        weekday: number;
        hour: number;
        service: string;
        counts: number[];
        requests: number;
        converted: number;
        alternatives: number;
        excluded: number;
        offers: number;
        failed: number;
        pending: number;
      }>(
        `
        WITH days AS (SELECT day, hour, service, sum(attempts)::int requests, sum(conversions)::int converted,
          sum(failed)::int failed,sum(pending)::int pending,sum(alternatives)::int alternatives,sum(offers)::int offers,sum(CASE WHEN reason='available' THEN 0 ELSE attempts END)::int excluded
          FROM checkout_demand_daily WHERE store_id=$1 AND day>=current_date-56 AND day<current_date GROUP BY day,hour,service)
        SELECT extract(isodow from day)::int weekday,hour,service,array_agg(requests) counts,
          sum(requests)::int requests,sum(converted)::int converted,sum(alternatives)::int alternatives,
          sum(failed)::int failed,sum(pending)::int pending,sum(offers)::int offers,sum(excluded)::int excluded FROM days GROUP BY 1,2,3 ORDER BY 1,2,3`,
        [store],
      );
      return rows.map(({ counts, ...row }) => ({ ...row, expected: forecastOrders(counts).expected ?? null }));
    },
  };
}
export type Demand = ReturnType<typeof checkoutDemand>;
