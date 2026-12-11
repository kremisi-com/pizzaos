import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { readAnalyticsExport } from "./contract";
import { refreshSales, refreshSlots, type SalesSlice, type SlotSlice } from "./aggregates";

interface SourceState { epoch: string; bootstrapped_at: Date | null; }
interface OutboxRow { id: string; schema_version: number; recorded_at: Date; payload: unknown; }
interface Pending { count: string; oldest: Date | null; observed_at: Date; }
interface CurrentSlice { local_date: string | null; slot_id: string | null; }

async function readSourceState(source: Pool) {
  const { rows } = await source.query<SourceState>("SELECT epoch,bootstrapped_at FROM warehouse_source_state WHERE id=1");
  if (!rows[0]) throw new Error("Sorgente analytics assente.");
  return rows[0];
}

async function claim(source: Pool, epoch: string, maximum: number, lease: string) {
  const { rows } = await source.query<OutboxRow>(`WITH available AS (
    SELECT id FROM warehouse_export_outbox WHERE epoch=$1 AND delivered_at IS NULL
      AND (lease_until IS NULL OR lease_until<clock_timestamp())
    ORDER BY id LIMIT $2 FOR UPDATE SKIP LOCKED
  )
  UPDATE warehouse_export_outbox outbox
    SET lease_id=$3,lease_until=clock_timestamp()+interval '2 minutes'
    FROM available WHERE outbox.id=available.id
    RETURNING outbox.id,outbox.schema_version,outbox.recorded_at,outbox.payload`, [epoch, maximum, lease]);
  return rows.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
}

async function applyBatch(connection: PoolClient, epoch: string, rows: readonly OutboxRow[]) {
  const sales = new Map<string, SalesSlice>();
  const slots = new Map<string, SlotSlice>();
  for (const row of rows) {
    const event = readAnalyticsExport(row.schema_version, row.payload);
    const staged = await connection.query(`INSERT INTO warehouse_export_stage(epoch,source_revision,schema_version,recorded_at,payload)
      VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT DO NOTHING`,
    [epoch, row.id, row.schema_version, row.recorded_at, JSON.stringify(event)]);
    if (!staged.rowCount) continue;
    const entity = [epoch, event.kind, event.storeId, event.entityId];
    const previous = (await connection.query<CurrentSlice>(`
      SELECT local_date::text,slot_id FROM warehouse_current
      WHERE (epoch,kind,store_id,entity_id)=($1,$2,$3,$4)`, entity)).rows[0];
    const value = event.value === null ? null : JSON.stringify(event.value);
    const instant = event.value === null || event.kind === "store" ? null
      : event.kind === "sale" ? event.value.occurredAt : event.value.startsAt;
    const slot = event.value !== null && event.kind === "order" ? event.value.slotId
      : event.value !== null && event.kind === "slot" ? event.entityId : null;
    const updated = (await connection.query<CurrentSlice>(`INSERT INTO warehouse_current(
      epoch,kind,store_id,entity_id,source_revision,observed_at,value,local_date,slot_id)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,($8::timestamptz AT TIME ZONE $9)::date,$10)
      ON CONFLICT(epoch,kind,store_id,entity_id) DO UPDATE SET
        source_revision=EXCLUDED.source_revision,observed_at=EXCLUDED.observed_at,
        value=CASE WHEN EXCLUDED.kind='slot' AND EXCLUDED.value->>'capacity' IS NULL
          AND warehouse_current.value->>'capacity' IS NOT NULL
          AND (EXCLUDED.value->>'startsAt',EXCLUDED.value->>'endsAt')
            IS NOT DISTINCT FROM (warehouse_current.value->>'startsAt',warehouse_current.value->>'endsAt')
          THEN jsonb_set(EXCLUDED.value,'{capacity}',warehouse_current.value->'capacity')
          ELSE EXCLUDED.value END,
        local_date=EXCLUDED.local_date,slot_id=EXCLUDED.slot_id
      WHERE warehouse_current.source_revision<EXCLUDED.source_revision
      RETURNING local_date::text,slot_id`,
    [...entity, row.id, row.recorded_at, value, instant, event.value?.timeZone ?? "Europe/Rome", slot])).rows[0];
    if (!updated) continue;
    for (const slice of [previous, updated]) {
      if (event.kind === "sale" && slice?.local_date) {
        const key = JSON.stringify([event.storeId, slice.local_date]);
        sales.set(key, { store_id: event.storeId, local_date: slice.local_date });
      }
      if (slice?.slot_id) {
        const key = JSON.stringify([event.storeId, slice.slot_id]);
        slots.set(key, { store_id: event.storeId, slot_id: slice.slot_id });
      }
    }
  }
  await refreshSales(connection, epoch, [...sales.values()]);
  await refreshSlots(connection, epoch, [...slots.values()]);
}

export interface WarehouseCycle {
  state: "locked" | "awaiting_bootstrap" | "loading" | "available";
  claimed: number;
  acknowledged: number;
  pending: number;
}

/** One bounded resumable cycle. Scheduled execution is independent of every checkout request. */
export async function syncAnalyticsWarehouse(source: Pool, warehouse: Pool, batchSize = 200): Promise<WarehouseCycle> {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 2000) throw new RangeError("Lotto analytics non valido.");
  const connection = await warehouse.connect();
  const lease = randomUUID();
  let active: SourceState | undefined;
  let rows: OutboxRow[] = [];
  let pending = 0;
  let state: WarehouseCycle["state"] = "locked";
  try {
    await connection.query("BEGIN");
    await connection.query("SET LOCAL transaction_timeout='90s'");
    const { rows: locked } = await connection.query<{ acquired: boolean }>(
      `SELECT pg_try_advisory_xact_lock(hashtextextended('pizzaos-warehouse-apply:'||current_database()||':'||current_schema(),0)) AS acquired`);
    if (locked[0]?.acquired) {
      active = await readSourceState(source);
      state = "awaiting_bootstrap";
      if (active.bootstrapped_at) {
        rows = await claim(source, active.epoch, batchSize, lease);
        await applyBatch(connection, active.epoch, rows);
        const { rows: observations } = await source.query<Pending>(`SELECT count(*)::text AS count,
          min(recorded_at) AS oldest,clock_timestamp() AS observed_at FROM warehouse_export_outbox
          WHERE epoch=$1 AND delivered_at IS NULL AND NOT(id=ANY($2::bigint[]))`,
        [active.epoch, rows.map(row => row.id)]);
        const sourceNow = observations[0];
        pending = Number(sourceNow.count);
        const stillCurrent = (await readSourceState(source)).epoch === active.epoch;
        const { rows: published } = await connection.query<{ epoch: string }>("SELECT epoch FROM warehouse_publication WHERE id=1");
        const sameEpoch = published[0]?.epoch === active.epoch;
        state = "loading";
        // Keep the published dataset on its previous epoch until the replacement catches up.
        if (stillCurrent && (pending === 0 || sameEpoch)) {
          await connection.query(`INSERT INTO warehouse_publication(id,epoch,published_at,source_observed_at,source_bootstrapped_at,backlog_count,oldest_pending_at)
            VALUES(1,$1,clock_timestamp(),$2,$3,$4,$5)
            ON CONFLICT(id) DO UPDATE SET epoch=EXCLUDED.epoch,
              published_at=CASE WHEN warehouse_publication.epoch<>EXCLUDED.epoch OR $6
                THEN EXCLUDED.published_at ELSE warehouse_publication.published_at END,
              source_observed_at=EXCLUDED.source_observed_at,source_bootstrapped_at=EXCLUDED.source_bootstrapped_at,
              backlog_count=EXCLUDED.backlog_count,oldest_pending_at=EXCLUDED.oldest_pending_at`,
          [active.epoch, sourceNow.observed_at, active.bootstrapped_at, sourceNow.count, sourceNow.oldest, rows.length > 0]);
          state = "available";
        }
      }
    }
    await connection.query("COMMIT");
  } catch (error) {
    await connection.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { connection.release(); }

  const acknowledged = rows.length && active
    ? (await source.query(`UPDATE warehouse_export_outbox SET delivered_at=clock_timestamp(),lease_id=NULL,lease_until=NULL
      WHERE epoch=$1 AND lease_id=$2 AND id=ANY($3::bigint[])`, [active.epoch, lease, rows.map(row => row.id)])).rowCount ?? 0
    : 0;
  return { state, claimed: rows.length, acknowledged, pending };
}
