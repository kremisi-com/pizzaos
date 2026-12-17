import { isDeepStrictEqual as matches } from "node:util";
import type { PoolClient } from "pg";
import type { IndividualOrder, IndividualSlot, IndividualStore } from "@pizzaos/domain";
import { fulfillmentWindow } from "@pizzaos/domain";
import { requestedLoad } from "../checkout-demand";
import { ovenUnits } from "../oven-capacity";
import { units } from "../planning-time";
import type { AnalyticsState } from "../analytics/journal";
import type { OrderingTransactionContext } from "../postgres-repository";
import { upcomingOrderSlots } from "../order-calendar";
import { analyticsExportVersion, type AnalyticsExport } from "./contract";

type Sale = Extract<AnalyticsExport, {kind: "sale"}>;
type Order = Extract<AnalyticsExport, {kind: "order"}>;
type Store = Extract<AnalyticsExport, {kind: "store"}>;
const defaultZone = "Europe/Rome";

function saleValue(entry: NonNullable<AnalyticsState["analytics"]>["entries"][string], timeZone: string): NonNullable<Sale["value"]> {
  return {
    occurredAt: entry.occurredAt, timeZone: entry.timeZone ?? timeZone, status: entry.status, totalCents: entry.totalCents,
    refundedCents: Math.min(entry.totalCents, Math.max(0, entry.refundedCents ?? 0)),
    lines: entry.lines.map(({ productId, name, quantity }) => ({ productId, name, quantity }))
  };
}

function orderValue(order: IndividualOrder, timeZone: string, store?: AnalyticsState["stores"][string]): NonNullable<Order["value"]> {
  const window = fulfillmentWindow(order);
  const lines = order.quote.lines;
  const known = store && lines?.length && units(lines).every(unit => store.products.some(product => product.id === unit.id));
  return {
    ...(known ? { load: requestedLoad(store, lines, order.quote.ovenUnits ?? ovenUnits(store, lines)) } : {}),
    submittedAt: order.submittedAt ?? null, status: order.status, mode: order.cart.mode,
    slotId: window.slotId, startsAt: window.slotStartsAt, endsAt: window.slotEndsAt ?? null,
    timeZone: window.slotTimeZone ?? timeZone
  };
}

function occupiedSlot(order: IndividualOrder | undefined): string | null {
  return order && order.status !== "cancelled" && order.payment !== "failed" ? fulfillmentWindow(order).slotId : null;
}

function configuredSlotValue({ id, startsAt, endsAt, capacity, timeZone }: IndividualSlot) {
  return { id, startsAt, endsAt, capacity, timeZone };
}

function storeValue(state: AnalyticsState, store: AnalyticsState["stores"][string]): NonNullable<Store["value"]> {
  const schedule = store.orderSchedule;
  return {
    split: store.operationalSettings?.planning?.staffing?.split ?? 960,
    departments: store.operationalSettings?.departments.map(({ id, name }) => ({ id, name })) ?? [],
    timeZone: store.timeZone ?? defaultZone, acceptingOrders: store.acceptingOrders,
    orderSchedule: schedule ? { revision: schedule.revision, ...(schedule.services ? { services: schedule.services } : {}), days: schedule.days.map(({ weekday, windows }) => ({
      weekday, windows: windows.map(({ startMinute, endMinute, capacity }) => ({ startMinute, endMinute, capacity }))
    })) } : null,
    slots: store.slots.map(configuredSlotValue),
    protectedDates: Object.fromEntries(Object.entries(state.protectedOrderCalendars?.[store.id] ?? {})
      .map(([date, slots]) => [date, slots.map(configuredSlotValue)]))
  };
}

export async function insertAnalyticsExports(connection: PoolClient, events: readonly AnalyticsExport[]) {
  // Retain a single SQL round trip for normal local transactions. No remote admission.
  for (let offset = 0; offset < events.length; offset += 400) {
    await connection.query(`INSERT INTO warehouse_export_outbox(epoch,schema_version,payload)
      SELECT state.epoch,$1,payload
      FROM warehouse_source_state state CROSS JOIN jsonb_array_elements($2::jsonb) payload
      WHERE state.id=1 AND state.bootstrapped_at IS NOT NULL
        AND (state.store_ids IS NULL OR payload->>'storeId'=ANY(state.store_ids))`, [analyticsExportVersion, JSON.stringify(events.slice(offset, offset + 400))]);
  }
}

/** Look only at selected canonical state and authoritative slot projections after their update. */
export async function captureAnalyticsChanges(connection: PoolClient, context: OrderingTransactionContext) {
  const { now } = context;
  const before = context.before as AnalyticsState;
  const after = context.after as AnalyticsState;
  const events: AnalyticsExport[] = [];
  const previousEntries = before.analytics?.entries ?? {};
  const nextEntries = after.analytics?.entries ?? {};
  for (const entityId of new Set([...Object.keys(previousEntries), ...Object.keys(nextEntries)])) {
    const previous = previousEntries[entityId];
    const current = nextEntries[entityId];
    if (matches(previous, current)) continue;
    const storeId = (current ?? previous).storeId;
    const timeZone = after.stores[storeId]?.timeZone ?? before.stores[storeId]?.timeZone ?? defaultZone;
    events.push({ kind: "sale", entityId, storeId, value: current ? saleValue(current, timeZone) : null });
  }

  type ChangedSlot = { storeId: string; slotId: string; startsAt: string; endsAt: string | null; timeZone: string; capacity: number | null };
  const changedSlots = new Map<string, ChangedSlot>();
  const changeSlot = (change: ChangedSlot) => changedSlots.set(JSON.stringify([change.storeId, change.slotId]), change);
  function configuredSlot(storeId: string, slot: IndividualSlot, zone: string) {
    changeSlot({ storeId, slotId: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt ?? null,
      timeZone: slot.timeZone ?? zone, capacity: slot.capacity });
  }
  for (const storeId of new Set([...Object.keys(before.stores), ...Object.keys(after.stores)])) {
    const previous = before.stores[storeId];
    const current = after.stores[storeId];
    const configChanged = !matches(previous?.orderSchedule, current?.orderSchedule) || !matches(previous?.slots, current?.slots)
      || !matches(previous?.operationalSettings?.departments, current?.operationalSettings?.departments)
      || previous?.operationalSettings?.planning?.staffing?.split !== current?.operationalSettings?.planning?.staffing?.split
      || !matches(before.protectedOrderCalendars?.[storeId], after.protectedOrderCalendars?.[storeId])
      || previous?.timeZone !== current?.timeZone || previous?.acceptingOrders !== current?.acceptingOrders;
    if (!configChanged && Boolean(previous) === Boolean(current)) continue;
    events.push({ kind: "store", entityId: storeId, storeId, value: current ? storeValue(after, current) : null });
    const configured = (state: AnalyticsState, store: IndividualStore | undefined) =>
      store?.acceptingOrders ? upcomingOrderSlots(state, store, now.getTime()) : [];
    const currentSlots = configured(after, current);
    const currentIds = new Set(currentSlots.map(slot => slot.id));
    for (const slot of configured(before, previous)) {
      if (!currentIds.has(slot.id)) {
        events.push({ kind: "slot", entityId: slot.id, storeId, value: null });
      }
    }
    for (const slot of currentSlots) configuredSlot(storeId, slot, current?.timeZone ?? defaultZone);
  }
  const slotsByStore = new Map<string, Map<string, IndividualSlot>>();
  for (const entityId of new Set([...Object.keys(before.orders), ...Object.keys(after.orders)])) {
    const previous = before.orders[entityId];
    const current = after.orders[entityId];
    const storeId = (current ?? previous).storeId;
    const store = after.stores[storeId] ?? before.stores[storeId];
    const zone = store?.timeZone ?? defaultZone;
    const oldValue = previous ? orderValue(previous, zone, before.stores[storeId]) : null;
    const newValue = current ? orderValue(current, zone, store) : null;
    if (!matches(oldValue, newValue)) events.push({ kind: "order", entityId, storeId, value: newValue });
    if (occupiedSlot(previous) === occupiedSlot(current)) continue;
    let configured = slotsByStore.get(storeId);
    if (!configured) {
      configured = new Map((store?.acceptingOrders ? upcomingOrderSlots(after, store, now.getTime()) : [])
        .map(slot => [slot.id, slot]));
      slotsByStore.set(storeId, configured);
    }
    for (const value of [oldValue, newValue]) {
      if (!value) continue;
      const slot = configured.get(value.slotId);
      if (slot) configuredSlot(storeId, slot, zone);
      else if (!changedSlots.has(JSON.stringify([storeId, value.slotId]))) {
        changeSlot({ storeId, slotId: value.slotId, startsAt: value.startsAt, endsAt: value.endsAt,
          timeZone: value.timeZone, capacity: null });
      }
    }
  }

  const slotObservations = [...changedSlots.values()];
  for (let offset = 0; offset < slotObservations.length; offset += 400) {
    const batch = slotObservations.slice(offset, offset + 400);
    const result = await connection.query<{storeId: string; slotId: string; occupied: number}>(`
      SELECT ids."storeId",ids."slotId",COALESCE(totals.occupied,0) AS occupied
      FROM jsonb_to_recordset($1::jsonb) ids("storeId" text,"slotId" text)
      LEFT JOIN ordering_entity_slot_totals totals ON totals.store_id=ids."storeId" AND totals.slot_id=ids."slotId"`,
    [JSON.stringify(batch.map(({ storeId, slotId }) => ({ storeId, slotId })))]);
    const occupied = new Map(result.rows.map(row => [JSON.stringify([row.storeId, row.slotId]), row.occupied]));
    for (const { storeId, slotId, startsAt, endsAt, timeZone, capacity } of batch) {
      events.push({ kind: "slot", entityId: slotId, storeId, value: {
        id: slotId, startsAt, endsAt, timeZone, capacity,
        occupied: occupied.get(JSON.stringify([storeId, slotId])) ?? 0
      } });
    }
  }
  await insertAnalyticsExports(connection, events);
}
