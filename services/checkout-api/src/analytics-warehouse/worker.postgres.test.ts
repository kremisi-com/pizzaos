// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";
import type { IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { emptyOrderingState } from "../postgres-repository";
import { captureAnalyticsChanges, insertAnalyticsExports } from "./capture";
import type { AnalyticsExport } from "./contract";
import { reconcileAnalyticsSales } from "./maintenance";
import { analyticsWarehouseSourceSchemaSql } from "./source-schema";
import { installAnalyticsWarehouse } from "./storage";
import { syncAnalyticsWarehouse } from "./worker";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database) {
  const target = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Test warehouse consentiti solo su PostgreSQL loopback, database pizzaos_individual_test.");
  }
}
const describeDatabase = database ? describe : describe.skip;
const fallbackZone = "Europe/Rome";
const occurredAt = "2026-03-29T22:10:00.000Z";
const startsAt = "2026-03-29T22:00:00.000Z";
const endsAt = "2026-03-29T23:00:00.000Z";
const cleanup: Array<() => Promise<void>> = [];

async function fixture() {
  const administration = new Pool({ connectionString: database });
  const suffix = randomUUID().replaceAll("-", "");
  const sourceSchema = `source_${suffix}`;
  const warehouseSchema = `warehouse_${suffix}`;
  const source = new Pool({ connectionString: database, options: `-c search_path=${sourceSchema}` });
  const warehouse = new Pool({
    connectionString: database, options: `-c search_path=${warehouseSchema}`
  });
  cleanup.push(async () => {
    await Promise.all([warehouse.end(), source.end()]);
    try { await administration.query(`DROP SCHEMA IF EXISTS "${sourceSchema}","${warehouseSchema}" CASCADE`); }
    finally { await administration.end(); }
  });
  await administration.query(`CREATE SCHEMA "${sourceSchema}"; CREATE SCHEMA "${warehouseSchema}";`);
  await source.query(analyticsWarehouseSourceSchemaSql);
  await source.query(`CREATE TABLE ordering_entity_slot_totals(store_id text,slot_id text,occupied integer);
    UPDATE warehouse_source_state SET bootstrapped_at=clock_timestamp() WHERE id=1`);
  await installAnalyticsWarehouse(warehouse);
  return { source, warehouse };
}

function sale(entityId: string, totalCents: number, refundedCents = 0, name = "Margherita"): AnalyticsExport {
  return { kind: "sale", storeId: "sede-a", entityId, value: {
    timeZone: fallbackZone, occurredAt, totalCents, refundedCents, status: "completed",
    lines: [{ productId: "pizza", name, quantity: 2 }]
  } };
}

async function emit(source: Pool, events: AnalyticsExport[]) {
  const connection = await source.connect();
  try { await insertAnalyticsExports(connection, events); }
  finally { connection.release(); }
}

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map(dispose => dispose()));
});

describeDatabase("acquisizione e pubblicazione PostgreSQL del warehouse", () => {
  it("esporta solo campi ammessi e rispetta il confine di commit", async () => {
    const { source, warehouse } = await fixture();
    const before = emptyOrderingState();
    const store: IndividualStore = {
      id: "sede-a", name: "Sede A", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [],
      products: [{ id: "pizza", productType: "pizza", name: "Pizza", description: "", priceCents: 400,
        available: true, ingredients: {}, options: [], allergens: [] }],
      deliveryBands: [], slots: [{ id: "slot-a", startsAt, endsAt, capacity: 5 }], contactEmail: "operatore@example.test",
      orderSchedule: { revision: 1, days: Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1, windows: [] })) }
    };
    const contact = { name: "Cliente privato", email: "cliente@example.test", phone: "+39000000000" };
    const order: IndividualOrder = {
      id: "ordine-a", storeId: "sede-a", customerId: "utente-privato", contact, notes: "Nota privata", status: "completed",
      cart: { storeId: "sede-a", mode: "pickup", slotId: "slot-a", lines: [], notes: "Nota privata" },
      quote: { fingerprint: "token-privato", subtotalCents: 800, totalCents: 800, deliveryCents: 0,
        slotId: "original", slotStartsAt: startsAt, slotEndsAt: endsAt, lines: [
          { productId: "pizza", name: "Pizza", quantity: 2, unitCents: 400, notes: "Nota privata", optionIds: [] }
        ] },
      fulfillmentWindow: { slotId: "slot-a", slotStartsAt: startsAt, slotEndsAt: endsAt },
      payment: "cash_paid", method: "cash", submittedAt: occurredAt, createdAt: occurredAt, acceptanceDeadline: null,
      reservationExpiresAt: null, reservationReleased: true, unavailableProductIds: [], providerIntentId: "provider-privato",
      refundId: null, refundAttempt: 0, revision: 1
    };
    const protectedDates = { "2026-03-30": store.slots };
    const after = { ...before, stores: { [store.id]: store }, orders: { [order.id]: order },
      protectedOrderCalendars: { [store.id]: protectedDates }, analytics: { entries: {
      [order.id]: { storeId: store.id, orderId: order.id, occurredAt, status: "completed" as const, totalCents: 800,
        lines: [{ productId: "pizza", name: "Margherita", quantity: 2 }] }
    } } };
    const context = { before, after, now: new Date("2026-03-29T21:59:00Z") };
    const connection = await source.connect();
    try {
      await connection.query("BEGIN");
      await captureAnalyticsChanges(connection, context);
      expect((await source.query("SELECT id FROM warehouse_export_outbox")).rows).toEqual([]);
      await connection.query("ROLLBACK");
      expect((await source.query("SELECT id FROM warehouse_export_outbox")).rows).toEqual([]);

      await source.query("INSERT INTO ordering_entity_slot_totals VALUES('sede-a','slot-a',1)");
      await connection.query("BEGIN");
      await captureAnalyticsChanges(connection, context);
      await connection.query("COMMIT");
    } finally { connection.release(); }
    const { rows } = await source.query("SELECT payload FROM warehouse_export_outbox");
    expect(rows).toHaveLength(4);
    expect(rows.find(row => row.payload.kind === "order")?.payload.value).toMatchObject({
      slotId: "slot-a", load: { pizzas: 2, ovenUnits: 2, mapped: 0 }
    });
    expect(JSON.stringify(rows)).not.toMatch(/@example\.test|privat[oa]|\+39000000000/);
    await syncAnalyticsWarehouse(source, warehouse);
    expect((await warehouse.query(`SELECT store_id,time_zone,accepting_orders,order_schedule,slots,protected_dates
      FROM warehouse_store_calendar`)).rows).toEqual([{ store_id: store.id, time_zone: fallbackZone,
      accepting_orders: true, order_schedule: store.orderSchedule, slots: store.slots, protected_dates: protectedDates }]);
    expect((await warehouse.query(`SELECT mode,capacity,occupied,submitted_orders FROM warehouse_slot_activity
      WHERE slot_id='slot-a' ORDER BY mode`)).rows).toEqual([
      { mode: "all", capacity: 5, occupied: 1, submitted_orders: "1" },
      { mode: "delivery", capacity: null, occupied: null, submitted_orders: "0" },
      { mode: "pickup", capacity: null, occupied: null, submitted_orders: "1" }
    ]);
    await emit(source, [{ kind: "slot", storeId: store.id, entityId: "slot-a", value: {
      id: "slot-a", startsAt, endsAt, capacity: null, occupied: 0, timeZone: fallbackZone
    } }]);
    await syncAnalyticsWarehouse(source, warehouse);
    expect((await warehouse.query("SELECT capacity,occupied FROM warehouse_slot_activity WHERE mode='all' AND slot_id='slot-a'")).rows)
      .toEqual([{ capacity: 5, occupied: 0 }]);
  });

  it("ritenta una conferma persa e applica rimborsi senza duplicare quantità", async () => {
    const { source, warehouse } = await fixture();
    await emit(source, [sale("a", 900), sale("b", 1200, 0, "Pizza A")]);
    await source.query(`CREATE FUNCTION refuse_ack() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'conferma simulata persa'; END $$;
      CREATE TRIGGER refuse_ack AFTER UPDATE OF delivered_at ON warehouse_export_outbox
        FOR EACH ROW WHEN(NEW.delivered_at IS NOT NULL) EXECUTE FUNCTION refuse_ack()`);
    await expect(syncAnalyticsWarehouse(source, warehouse)).rejects.toThrow("conferma simulata persa");
    const initial = await warehouse.query("SELECT local_date::text,completed_orders,sales_cents FROM warehouse_daily_sales");
    expect(initial.rows).toEqual([{ local_date: "2026-03-30", completed_orders: "2", sales_cents: "2100" }]);
    await source.query(`DROP TRIGGER refuse_ack ON warehouse_export_outbox;
      UPDATE warehouse_export_outbox SET lease_until=clock_timestamp()-interval '1 second'`);
    await emit(source, [sale("b", 1200, 500, "Pizza A")]);
    expect(await syncAnalyticsWarehouse(source, warehouse)).toMatchObject({ acknowledged: 3, pending: 0 });
    expect((await warehouse.query("SELECT sales_cents FROM warehouse_daily_sales")).rows).toEqual([{ sales_cents: "1600" }]);
    expect((await warehouse.query("SELECT quantity,product_name,latest_order_id FROM warehouse_daily_products")).rows)
      .toEqual([{ quantity: "4", product_name: "Margherita", latest_order_id: "a" }]);
  });

  it("riconcilia quantità, ultimo nome e vendite per giorno di sede", async () => {
    const { source, warehouse } = await fixture();
    await source.query(`CREATE TABLE ordering_entity_records(namespace text,id text,store_id text,document jsonb);
      INSERT INTO ordering_entity_records VALUES('ordering-stores','sede-a','sede-a','{"value":{"timeZone":"Europe/Rome"}}')`);
    const exported = sale("a", 900);
    await source.query(`INSERT INTO ordering_entity_records VALUES('ordering-analytics-entries','a','sede-a',$1::jsonb)`,
      [JSON.stringify({ value: exported.value })]);
    const outside = { ...sale("b", 1500), storeId: "sede-b" };
    await source.query("UPDATE warehouse_source_state SET store_ids=ARRAY['sede-a']");
    await source.query(`INSERT INTO ordering_entity_records VALUES
      ('ordering-stores','sede-b','sede-b','{"value":{"timeZone":"Europe/Rome"}}'),
      ('ordering-analytics-entries','b','sede-b',$1::jsonb)`, [JSON.stringify({ value: outside.value })]);
    await emit(source, [exported,outside]);
    expect(await syncAnalyticsWarehouse(source, warehouse)).toMatchObject({ acknowledged: 1, pending: 0 });
    expect((await warehouse.query("SELECT DISTINCT store_id FROM warehouse_current")).rows).toEqual([{ store_id: "sede-a" }]);
    expect(await reconcileAnalyticsSales(source, warehouse)).toMatchObject({
      comparable: true, matches: true, sales: { sourceRows: 1, mismatched: 0 }, products: { sourceRows: 1, mismatched: 0 }
    });
    await warehouse.query("UPDATE warehouse_products_snapshot SET product_name='Titolo corrente'");
    expect(await reconcileAnalyticsSales(source, warehouse)).toMatchObject({
      comparable: true, matches: false, sales: { mismatched: 0 }, products: { mismatched: 1 }
    });
  });

  it("non perde revisioni tardive e pubblica il nuovo epoch solo dopo il completamento", async () => {
    const { source, warehouse } = await fixture();
    await emit(source, [sale("a", 900), sale("a", 900, 200)]);
    await source.query("UPDATE warehouse_export_outbox SET lease_until='infinity' WHERE id=1");
    expect(await syncAnalyticsWarehouse(source, warehouse, 1)).toMatchObject({ state: "loading", pending: 1 });
    expect((await warehouse.query("SELECT * FROM warehouse_publication")).rows).toEqual([]);
    await source.query("UPDATE warehouse_export_outbox SET lease_until=NULL WHERE id=1");
    await syncAnalyticsWarehouse(source, warehouse, 1);
    expect((await warehouse.query("SELECT sales_cents FROM warehouse_daily_sales")).rows)
      .toEqual([{ sales_cents: "700" }]);

    await source.query("UPDATE warehouse_source_state SET epoch=gen_random_uuid()");
    await emit(source, [sale("a", 400), sale("b", 600)]);
    expect(await syncAnalyticsWarehouse(source, warehouse, 1)).toMatchObject({ state: "loading", pending: 1 });
    expect((await warehouse.query("SELECT sales_cents FROM warehouse_daily_sales")).rows)
      .toEqual([{ sales_cents: "700" }]);
    expect(await syncAnalyticsWarehouse(source, warehouse, 1)).toMatchObject({ state: "available", pending: 0 });
    expect((await warehouse.query("SELECT sales_cents FROM warehouse_daily_sales")).rows)
      .toEqual([{ sales_cents: "1000" }]);
  });
});
