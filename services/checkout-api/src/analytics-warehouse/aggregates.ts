import type { PoolClient } from "pg";

export interface SalesSlice { store_id: string; local_date: string; }
export interface SlotSlice { store_id: string; slot_id: string; }

export async function refreshSales(connection: PoolClient, epoch: string, slices: readonly SalesSlice[]) {
  if (!slices.length) return;
  const parameters = [epoch, JSON.stringify(slices)];
  await connection.query(`DELETE FROM warehouse_sales_snapshot sales
    USING jsonb_to_recordset($2::jsonb) slice(store_id text,local_date date)
    WHERE sales.epoch=$1 AND (sales.store_id,sales.local_date)=(slice.store_id,slice.local_date)`, parameters);
  await connection.query(`DELETE FROM warehouse_products_snapshot product
    USING jsonb_to_recordset($2::jsonb) slice(store_id text,local_date date)
    WHERE product.epoch=$1 AND (product.store_id,product.local_date)=(slice.store_id,slice.local_date)`, parameters);
  await connection.query(`INSERT INTO warehouse_sales_snapshot
    SELECT current.epoch,current.store_id,current.local_date,
      count(*) FILTER(WHERE value->>'status'='completed'),
      count(*) FILTER(WHERE value->>'status'='cancelled'),
      COALESCE(sum((value->>'totalCents')::bigint-(value->>'refundedCents')::bigint)
        FILTER(WHERE value->>'status'='completed'),0)
    FROM warehouse_current current
    JOIN jsonb_to_recordset($2::jsonb) slice(store_id text,local_date date) USING(store_id,local_date)
    WHERE current.epoch=$1 AND kind='sale' AND value IS NOT NULL
    GROUP BY current.epoch,current.store_id,current.local_date`, parameters);
  await connection.query(`WITH lines AS (
      SELECT current.epoch,current.store_id,current.local_date,current.entity_id,
        (value->>'occurredAt')::timestamptz AS occurred_at,line.ordinality,
        line.data->>'productId' AS product_id,line.data->>'name' AS product_name,
        (line.data->>'quantity')::bigint AS quantity
      FROM warehouse_current current
      JOIN jsonb_to_recordset($2::jsonb) slice(store_id text,local_date date) USING(store_id,local_date)
      CROSS JOIN LATERAL jsonb_array_elements(value->'lines') WITH ORDINALITY AS line(data,ordinality)
      WHERE current.epoch=$1 AND kind='sale' AND value IS NOT NULL AND value->>'status'='completed'
    ), grouped AS (
      SELECT *,sum(quantity) OVER(PARTITION BY epoch,store_id,local_date,product_id) AS total_quantity,
        row_number() OVER(PARTITION BY epoch,store_id,local_date,product_id
          ORDER BY occurred_at DESC,entity_id COLLATE "C",ordinality) AS recency
      FROM lines
    )
    INSERT INTO warehouse_products_snapshot
      SELECT epoch,store_id,local_date,product_id,product_name,total_quantity,occurred_at,entity_id
      FROM grouped WHERE recency=1`, parameters);
}

export async function refreshSlots(connection: PoolClient, epoch: string, slices: readonly SlotSlice[]) {
  if (!slices.length) return;
  const parameters = [epoch, JSON.stringify(slices)];
  await connection.query(`DELETE FROM warehouse_slots_snapshot slots
    USING jsonb_to_recordset($2::jsonb) slice(store_id text,slot_id text)
    WHERE slots.epoch=$1 AND (slots.store_id,slots.slot_id)=(slice.store_id,slice.slot_id)`, parameters);
  await connection.query(`WITH candidates AS (
      SELECT facts.epoch,facts.store_id,facts.local_date,facts.slot_id,facts.kind,facts.observed_at,
        (facts.value->>'startsAt')::timestamptz AS starts_at,(facts.value->>'endsAt')::timestamptz AS ends_at,
        (facts.value->>'capacity')::integer AS capacity,(facts.value->>'occupied')::integer AS occupied,
        facts.value->>'mode' AS mode,facts.value->>'submittedAt' AS submitted_at
      FROM warehouse_current facts
      JOIN jsonb_to_recordset($2::jsonb) slice(store_id text,slot_id text) USING(store_id,slot_id)
      WHERE facts.epoch=$1 AND facts.kind IN ('slot','order') AND facts.value IS NOT NULL
        AND (facts.kind='slot' OR facts.value->>'submittedAt' IS NOT NULL)
    ), descriptors AS (
      SELECT DISTINCT ON(store_id,slot_id) *
      FROM candidates ORDER BY store_id,slot_id,(kind='slot') DESC,observed_at DESC, starts_at
    ), totals AS (
      SELECT store_id,slot_id,count(*) FILTER(WHERE kind='order') AS submitted,
        count(*) FILTER(WHERE mode='pickup') AS pickup, count(*) FILTER(WHERE mode='delivery') AS delivery
      FROM candidates GROUP BY store_id,slot_id
    )
    INSERT INTO warehouse_slots_snapshot
      SELECT epoch,descriptors.store_id,local_date,descriptors.slot_id,starts_at,ends_at,mode_tallies.mode,
        CASE WHEN mode_tallies.mode='all' THEN capacity END,
        CASE WHEN mode_tallies.mode='all' THEN occupied END, mode_tallies.submitted,observed_at
      FROM descriptors JOIN totals USING(store_id,slot_id)
      CROSS JOIN LATERAL (VALUES ('all',totals.submitted),('pickup',totals.pickup),('delivery',totals.delivery)) mode_tallies(mode,submitted)`, parameters);
}
