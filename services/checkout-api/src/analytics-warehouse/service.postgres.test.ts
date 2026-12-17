// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualActor, IndividualSession, MenuWorkspace } from "@pizzaos/domain";
import { buildOrderingApp } from "../http-app";
import { OrderingError } from "../ordering-error";
import type { OrderingService } from "../ordering-contract";
import { analyticsWarehouseSourceSchemaSql } from "./source-schema";
import { analyticsProposalSchemaSql } from "./proposal-schema";
import { installAnalyticsWarehouse } from "./storage";
import { publishWarehouseForecast, scoreWarehouseForecast } from "./forecast";
import { warehouseAnalytics } from "./service";
import { registerWarehouseAnalyticsRoutes } from "./http";
import { recordAnalyticsPriceConfirmation } from "./price-proposals";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database) {
  const target = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Prove analytics ammesse solo nel database loopback di test.");
  }
}
const suite = database ? describe : describe.skip;
const operator: IndividualActor = { id: "operator-1", email: "gestore@example.test", name: "Gestore" };
const instant = new Date("2026-12-11T03:30:00Z");
const disposals: (() => Promise<void>)[] = [];
afterEach(async () => { await Promise.all(disposals.splice(0).map(dispose => dispose())); });

async function fixture() {
  const id = randomUUID().replaceAll("-", "");
  const sourceSchema = `source_${id}`;
  const warehouseSchema = `warehouse_${id}`;
  const root = new Pool({ connectionString: database });
  const operational = new Pool({ connectionString: database, options: `-c search_path=${sourceSchema}` });
  const warehouse = new Pool({ connectionString: database, options: `-c search_path=${warehouseSchema}` });
  disposals.push(async () => {
    await Promise.all([operational.end(), warehouse.end()]);
    await root.query(`DROP SCHEMA "${sourceSchema}","${warehouseSchema}" CASCADE`);
    await root.end();
  });
  await root.query(`CREATE SCHEMA "${sourceSchema}"; CREATE SCHEMA "${warehouseSchema}"`);
  await operational.query(analyticsWarehouseSourceSchemaSql);
  await operational.query(analyticsProposalSchemaSql);
  await operational.query(`CREATE TABLE ordering_entity_records(namespace text,id text,document jsonb);
    INSERT INTO ordering_entity_records SELECT 'ordering-stores', id, '{"value":{"timeZone":"Europe/Rome"}}'::jsonb
    FROM unnest(ARRAY['a','b','c']) AS ids(id)`);
  await operational.query(`INSERT INTO analytics_store_brands(store_id,effective_from,brand_id) VALUES
    ('a','2026-01-01','red'),('b','2026-01-01','blue'),('b','2026-12-01','red'),('c','2026-01-01','blue')`);
  const epoch = (await operational.query<{ epoch: string }>(
    "UPDATE warehouse_source_state SET bootstrapped_at=$1 WHERE id=1 RETURNING epoch", [instant])).rows[0].epoch;
  await installAnalyticsWarehouse(warehouse);
  await warehouse.query(`INSERT INTO warehouse_publication VALUES (1,$1,$2,$2,$2,0,NULL)`, [epoch, instant]);
  await warehouse.query(`INSERT INTO warehouse_sales_snapshot VALUES
    ($1,'a','2026-12-11',1,0,1000),($1,'b','2026-12-11',2,1,4001),($1,'c','2026-12-11',1,0,9000),
    ($1,'b','2026-11-25',1,0,10000)`, [epoch]);
  await warehouse.query(`INSERT INTO warehouse_products_snapshot VALUES ($1,'a','2026-12-11','pizza','Margherita',4,$2,'o-1')`, [epoch, instant]);

  let allowed = ["a", "b", "c"];
  const session = vi.fn(async (actor: IndividualActor | null): Promise<IndividualSession> => ({ actor, superadmin: false, storeIds: allowed }));
  let price = 1000;
  let failCommit = false;
  const workspace = (): MenuWorkspace => ({ revision: 1, drafts: [], published: { id: "active", name: "Menu", sections: [],
    products: [{ id: "pizza", name: "Margherita", description: "", priceCents: price, available: true, allergens: [], ingredients: {}, options: [] }] } });
  const menu = {
    workspace: async () => workspace(),
    async updatePublished(actor: IndividualActor | null, storeId: string, input: { changes: { expected?: unknown; value?: unknown }[] }) {
      if (input.changes[0]?.expected !== price) throw new OrderingError("revision_conflict", "Prezzo cambiato.");
      const next = Number(input.changes[0]?.value);
      const connection = await operational.connect();
      try {
        await connection.query("BEGIN");
        await recordAnalyticsPriceConfirmation(connection, { kind: "store", operation: "update-published", storeId, actorId: actor?.id });
        if (failCommit) throw new Error("simulated failure after local write");
        await connection.query("COMMIT");
        price = next;
        return workspace();
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally { connection.release(); }
    }
  };
  const service = { session, menu } as unknown as OrderingService;
  const legacy = { report: vi.fn() };
  const onWarehouseError = vi.fn();
  const analytics = warehouseAnalytics({ operational, warehouse, service, legacy, usePublishedReport: true,
    now: () => instant, onWarehouseError });
  const app = buildOrderingApp({ service, authenticate: async () => operator });
  registerWarehouseAnalyticsRoutes(app, analytics, async () => operator);
  disposals.push(() => app.close());
  return { app, operational, warehouse, epoch, analytics, onWarehouseError, setStores: (value: string[]) => { allowed = value; },
    setPrice: (value: number) => { price = value; }, failNext: () => { failCommit = true; }, allowCommit: () => { failCommit = false; },
    currentPrice: () => price };
}
const overview = "/v1/pilot/stores/a/analytics/overview";
const proposals = "/v1/pilot/stores/a/analytics/price-proposals";

suite("warehouse e confini operativi su PostgreSQL", () => {
  it("consolida appartenenze storiche e correnti, ricalcola lo scontrino e ritira un epoch", async () => {
    const f = await fixture();
    const response = await f.app.inject({ method: "GET", url: `${overview}?period=last_30_days&scope=brand` });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "current", storeIds: ["a", "b"], brandAvailable: true,
      totals: { completedOrders: 3, cancelledOrders: 1, salesCents: 5001, averageOrderCents: 1667 } });
    expect(f.onWarehouseError).not.toHaveBeenCalled();
    f.setStores(["a", "c"]);
    expect((await f.app.inject({ method: "GET", url: `${overview}?period=today&scope=brand` })).json())
      .toMatchObject({ storeIds: ["a"], totals: { salesCents: 1000 }, brandAvailable: false });
    f.setStores(["c"]);
    expect((await f.app.inject({ method: "GET", url: `${overview}?period=today` })).statusCode).toBe(403);
    f.setStores(["a"]);
    await f.operational.query("UPDATE warehouse_source_state SET epoch=gen_random_uuid() WHERE id=1");
    expect((await f.app.inject({ method: "GET", url: `${overview}?period=today` })).json()).toMatchObject({ status: "unavailable" });
  });

  it("limita i risultati alle sedi della baseline", async () => {
    const f = await fixture();
    await f.operational.query("UPDATE warehouse_source_state SET store_ids=ARRAY['a'] WHERE id=1");
    const brand = await f.app.inject({ method: "GET", url: `${overview}?period=today&scope=brand` });
    expect(brand.json()).toMatchObject({ status: "current", storeIds: ["a"], brandAvailable: false, totals: { salesCents: 1000 } });
    const outside = await f.app.inject({ method: "GET", url: "/v1/pilot/stores/b/analytics/overview?period=today" });
    expect(outside.json()).toMatchObject({ status: "unavailable", products: [], forecast: [] });
  });

  it("riusa una bozza, annulla menu e conferma insieme e ritenta la conferma in modo idempotente", async () => {
    const f = await fixture();
    const draft = { method: "POST" as const, url: proposals, payload: { productId: "pizza", proposedPriceCents: 1100 } };
    const response = await f.app.inject(draft);
    expect(response.statusCode).toBe(201);
    const id = response.json().id;
    expect((await f.app.inject(draft)).json()).toMatchObject({ id, status: "pending" });
    expect(f.currentPrice()).toBe(1000);
    await f.operational.query("UPDATE analytics_price_proposals SET expires_at=clock_timestamp()+interval '30 minutes'");
    f.failNext();
    const confirm = { method: "POST" as const, url: `${proposals}/${id}/confirm` };
    expect((await f.app.inject(confirm)).statusCode).toBe(500);
    expect(f.currentPrice()).toBe(1000);
    expect((await f.app.inject({ method: "GET", url: `${overview}?period=today` })).json()).toMatchObject({ proposals: [{ id, status: "pending" }] });
    f.allowCommit();
    expect((await f.app.inject(confirm)).statusCode).toBe(204);
    expect((await f.app.inject(confirm)).statusCode).toBe(204);
    expect(f.currentPrice()).toBe(1100);
    const other = (await f.app.inject({ ...draft, payload: { productId: "pizza", proposedPriceCents: 1200 } })).json().id;
    f.setPrice(1050);
    expect((await f.app.inject({ ...confirm, url: `${proposals}/${other}/confirm` })).statusCode).toBe(409);
    expect(f.currentPrice()).toBe(1050);
  });

  it("limita consuntivi ed emissioni alla partecipazione autorizzata anche se il marchio cambia oggi e fra due giorni", async () => {
    const f = await fixture();
    await f.warehouse.query(`INSERT INTO warehouse_current(epoch,kind,store_id,entity_id,source_revision,observed_at,value)
      VALUES($1,'store','a','a',1,$2,'{"timeZone":"Europe/Rome","acceptingOrders":true}')`, [f.epoch, instant]);
    const day = (localDate: string) => ({ storeId: "a", meal: "dinner", localDate, horizonDays: 1,
      orders: { expected: 5 }, pizzas: { expected: 8 } });
    const original = { split: 960, days: [day("2026-12-10")], actuals: [] };
    const current = { split: 960, days: [day("2026-12-12"),day("2026-12-13")],
      actuals: [{ localDate:"2026-12-10", meal:"dinner", actualOrders:19, actualPizzas:35 }] };
    await f.warehouse.query(`INSERT INTO warehouse_forecast_runs(epoch,store_id,target_date,issued_at,source_observed_at,model_version,weekly)
      VALUES ($1,'a','2026-12-10','2026-12-09T03:30Z',$2,'test',$3), ($1,'a','2026-12-12',$2,$2,'test',$4)`,
      [f.epoch, instant, original, current]);
    const report = async () => (await f.app.inject({ method:"GET", url:`${overview}?period=today` })).json();
    expect(await report()).toMatchObject({ forecastResults:[{ actualOrders:19, actualPizzas:35 }] });
    await f.operational.query(`INSERT INTO analytics_store_brands(store_id,effective_from,brand_id)
      VALUES ('a','2026-12-11','blue'), ('a','2026-12-13','red')`);
    const filtered = await report();
    expect(filtered.forecastResults).toEqual([]);
    expect(filtered.weeklyForecast).toEqual([day("2026-12-12")]);
  });

  it("pubblica una previsione notturna una sola volta e usa finestre osservate comparabili", async () => {
    const f = await fixture();
    const schedule = { revision: 1, days: Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1,
      windows: index === 5 ? [{ startMinute: 1080, endMinute: 1140, capacity: 20 }] : [] })) };
    const store = { timeZone: "Europe/Rome", acceptingOrders: true, orderSchedule: schedule, slots: [], protectedDates: {} };
    await f.warehouse.query(`INSERT INTO warehouse_current(epoch,kind,store_id,entity_id,source_revision,observed_at,value)
      VALUES($1,'store','a','a',1,$2,$3::jsonb)`, [f.epoch, instant, JSON.stringify(store)]);
    for (const [date, count] of [["2026-11-14", 1], ["2026-11-21", 2], ["2026-11-28", 3], ["2026-12-05", 4]] as const) {
      await f.warehouse.query(`INSERT INTO warehouse_slots_snapshot VALUES
        ($1,'a',$2::date,($2::date)::text,$3,$4,'all',20,$5::integer,$5::integer,$4)`, [f.epoch, date, `${date}T17:00:00Z`, `${date}T18:00:00Z`, count]);
    }
    await f.warehouse.query(`INSERT INTO warehouse_xmenu_history
      SELECT $1,'a',date '2026-12-12' - 7*i,1140,'pickup',10,16,2,$2 FROM generate_series(1,4) i`, [f.epoch, instant]);
    await f.warehouse.query(`INSERT INTO warehouse_current(epoch,kind,store_id,entity_id,source_revision,observed_at,value,local_date)
      SELECT $1,'order',id,id,2,$2,$3::jsonb,'2026-12-12' FROM unnest(ARRAY['a','b']) id`,
      [f.epoch,instant,JSON.stringify({ startsAt:"2026-12-12T17:00:00Z",timeZone:"Europe/Rome",mode:"delivery",status:"accepted",
        load:{ pizzas:2, ovenUnits:2, mapped:1 } })]);
    expect(await publishWarehouseForecast(f.warehouse, instant)).toEqual({ stores: 1, slots: 1 });
    await f.warehouse.query("UPDATE warehouse_xmenu_history SET orders=99");
    expect(await publishWarehouseForecast(f.warehouse, instant)).toEqual({ stores: 0, slots: 0 });
    const data = (await f.app.inject({ method: "GET", url: `${overview}?period=today` })).json();
    expect(data).toMatchObject({ forecast: [{ localDate: "2026-12-12", expectedOrders: 3, lowerOrders: 1, upperOrders: 4, capacity: 20 }] });
    expect(data.weeklyForecast).toMatchObject([{ localDate:"2026-12-12", meal:"dinner", storeId:"a", source:"xmenu",
      orders:{expected:10,booked:1}, pizzas:{expected:16,booked:2}, estimatedTimeOrders:8 }]);
    const brand = await f.app.inject({ method:"GET", url:`${overview}?period=today&scope=brand` });
    expect(brand.json()).not.toHaveProperty("weeklyForecast");
    expect(await scoreWarehouseForecast(f.warehouse)).toEqual([]);
  });
});
