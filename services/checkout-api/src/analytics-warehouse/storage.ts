import type { Pool } from "pg";
import { warehouseForecastSchemaSql } from "./forecast-schema";
import { xmenuSchemaSql } from "./xmenu-schema";
import { warehouseMenuTelemetrySchemaSql } from "./telemetry-schema";

const warehouseSchemaSql = `
CREATE TABLE IF NOT EXISTS warehouse_export_stage (
  epoch uuid NOT NULL,
  source_revision bigint NOT NULL,
  schema_version integer NOT NULL,
  recorded_at timestamptz NOT NULL,
  payload jsonb NOT NULL,
  PRIMARY KEY(epoch,source_revision)
);
CREATE TABLE IF NOT EXISTS warehouse_current (
  epoch uuid NOT NULL,
  kind text NOT NULL,
  store_id text NOT NULL,
  entity_id text NOT NULL,
  source_revision bigint NOT NULL,
  observed_at timestamptz NOT NULL,
  value jsonb,
  local_date date,
  slot_id text,
  PRIMARY KEY(epoch,kind,store_id,entity_id)
);
CREATE INDEX IF NOT EXISTS warehouse_current_local_sales ON warehouse_current(epoch,store_id,local_date)
  WHERE kind='sale' AND value IS NOT NULL;
CREATE INDEX IF NOT EXISTS warehouse_current_local_orders ON warehouse_current(epoch,store_id,local_date)
  WHERE kind='order' AND value IS NOT NULL;
CREATE INDEX IF NOT EXISTS warehouse_current_slot ON warehouse_current(epoch,store_id,slot_id)
  WHERE kind IN ('slot','order') AND value IS NOT NULL;
CREATE TABLE IF NOT EXISTS warehouse_publication (
  id integer PRIMARY KEY CHECK(id=1),
  epoch uuid NOT NULL,
  published_at timestamptz NOT NULL,
  source_observed_at timestamptz NOT NULL,
  source_bootstrapped_at timestamptz NOT NULL,
  backlog_count bigint NOT NULL,
  oldest_pending_at timestamptz
);
CREATE TABLE IF NOT EXISTS warehouse_sales_snapshot (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  local_date date NOT NULL,
  completed_orders bigint NOT NULL,
  cancelled_orders bigint NOT NULL,
  sales_cents bigint NOT NULL,
  PRIMARY KEY(epoch,store_id,local_date)
);
CREATE TABLE IF NOT EXISTS warehouse_products_snapshot (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  local_date date NOT NULL,
  product_id text NOT NULL,
  product_name text NOT NULL,
  quantity bigint NOT NULL,
  latest_at timestamptz NOT NULL,
  latest_order_id text NOT NULL,
  PRIMARY KEY(epoch,store_id,local_date,product_id)
);
CREATE TABLE IF NOT EXISTS warehouse_slots_snapshot (
  epoch uuid NOT NULL,
  store_id text NOT NULL,
  local_date date NOT NULL,
  slot_id text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  mode text NOT NULL CHECK(mode IN ('all','pickup','delivery')),
  capacity integer,
  occupied integer,
  submitted_orders bigint NOT NULL,
  observed_at timestamptz NOT NULL,
  PRIMARY KEY(epoch,store_id,slot_id,mode)
);
CREATE INDEX IF NOT EXISTS warehouse_slots_local_date ON warehouse_slots_snapshot(epoch,store_id,local_date);
CREATE OR REPLACE VIEW warehouse_daily_sales AS
  SELECT store_id,local_date,completed_orders,cancelled_orders,sales_cents
  FROM warehouse_sales_snapshot JOIN warehouse_publication USING(epoch);
CREATE OR REPLACE VIEW warehouse_daily_products AS
  SELECT store_id,local_date,product_id,product_name,quantity,latest_at,latest_order_id
  FROM warehouse_products_snapshot JOIN warehouse_publication USING(epoch);
CREATE OR REPLACE VIEW warehouse_slot_activity AS
  SELECT store_id,local_date,slot_id,starts_at,ends_at,mode,capacity,occupied,submitted_orders,observed_at
  FROM warehouse_slots_snapshot JOIN warehouse_publication USING(epoch);
CREATE OR REPLACE VIEW warehouse_store_calendar AS
  SELECT store_id,value->>'timeZone' AS time_zone,(value->>'acceptingOrders')::boolean AS accepting_orders,
    NULLIF(value->'orderSchedule','null'::jsonb) AS order_schedule,value->'slots' AS slots,value->'protectedDates' AS protected_dates,
    coalesce((value->>'split')::int,960) AS meal_split,coalesce(value->'departments','[]'::jsonb) AS departments
  FROM warehouse_current JOIN warehouse_publication USING(epoch) WHERE kind='store' AND value IS NOT NULL;
`;

export async function installAnalyticsWarehouse(pool: Pool): Promise<void> {
  const connection = await pool.connect();
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL lock_timeout='10s'");
    await connection.query(`SELECT pg_advisory_xact_lock(hashtextextended('pizzaos-warehouse-schema:'||current_database()||':'||current_schema(),0))`);
    await connection.query(warehouseSchemaSql);
    await connection.query(warehouseForecastSchemaSql);
    await connection.query(xmenuSchemaSql);
    await connection.query(warehouseMenuTelemetrySchemaSql);
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }
}
