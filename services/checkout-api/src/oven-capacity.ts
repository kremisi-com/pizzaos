import {
  calendarDay,
  fulfillmentWindow,
  productType,
  sandwichUsesOven,
  type IndividualQuote,
  type IndividualSlot,
  type OperationalMode,
  type ServiceCalendar,
} from "@pizzaos/domain";
import type { OrderingState } from "./ordering-contract";
import { localTime, serviceDay, units } from "./planning-time";
import { scopedAvailability } from "./ordering-scope";

type Store = OrderingState["stores"][string];
export function snapshotOven(store: Store, lines: IndividualQuote["lines"]) {
  const bread = sandwichUsesOven(store.menu?.sandwichBreadCatalog);
  const uses = new Set(store.products.filter(p=>productType(p)==="pizza" || productType(p)==="sandwich" && bread).map(p=>p.id));
  return lines.map(line=>line.ovenProductIds ? line : {...line,
    ovenProductIds:[...new Set(units([line]).map(item=>item.id).filter(id=>uses.has(id)))]});
}

export function ovenUnits(store: Store, lines: IndividualQuote["lines"]) {
  const products = new Map(store.products.map((p) => [p.id, p]));
  const bread = sandwichUsesOven(store.menu?.sandwichBreadCatalog);
  return units(lines).reduce((sum, item) => {
    if(item.oven!==undefined)return sum+(item.oven?item.n:0);
    const product = products.get(item.id);
    const kind = product && productType(product);
    return sum + (kind === "pizza" || (kind === "sandwich" && bread) ? item.n : 0);
  }, 0);
}
export interface Cycle {
  start: number;
  end: number;
  free: number;
  reserved: number;
  size: number;
  oven: string;
}
export function ovenCycles(config: ServiceCalendar, date: string) {
  const cycles: Cycle[] = [];
  const day = calendarDay(config, date);
  for (const oven of config.ovens) {
    let fraction = 0;
    for (const period of day.kitchen) {
      let start = period.from;
      while (start < period.until) {
        const change = day.changes?.find((r) => r.from <= start && start < r.until);
        const override = change?.ovens.find((o) => o.id === oven.id);
        if (override && !override.active) {
          start = change!.until;
          continue;
        }
        const { cycle, size } = override ?? oven;
        const end = start + cycle;
        // A change on a different oven never interrupts this one.
        const edge = day.changes
          ?.flatMap((r) => (r.ovens.some((o) => o.id === oven.id) ? [r.from, r.until] : []))
          .filter((t) => t > start && t < end)
          .sort((a, b) => a - b)[0];
        if (edge !== undefined) {
          start = edge;
          continue;
        }
        if (end > period.until) break;
        const quota = fraction + size * (100 - (change?.reserve ?? config.reserve));
        const free = Math.floor(quota / 100);
        fraction = quota % 100;
        cycles.push({ start, end, free, reserved: size - free, size, oven: oven.id });
        start = end;
      }
    }
  }
  return cycles.sort((a, b) => b.end - a.end || b.start - a.start);
}
export function allocate(
  cycles: Cycle[],
  config: ServiceCalendar,
  target: number,
  last: number,
  quantity: number,
  now: number,
  external = false,
) {
  if (!quantity) return true;
  const possible = cycles.filter((c) => c.start >= now && c.end <= target && last - c.end <= config.age);
  const recent = possible.filter((c) => c.end > target - config.interval);
  const max = cycles.reduce((n, c) => n + (c.end <= target && c.end > target - config.interval ? c.size : 0), 0);
  const eligible = quantity > max || external ? possible : recent;
  const changes: { cycle: Cycle; field: "free" | "reserved"; count: number }[] = [];
  for (const field of ["reserved", "free"] as const) {
    if (field === "reserved" && !external) continue;
    for (const cycle of eligible) {
      const count = Math.min(quantity, cycle[field]);
      if (count) changes.push({ cycle, field, count });
      quantity -= count;
      if (!quantity) {
        for (const entry of changes) entry.cycle[entry.field] -= entry.count;
        return true;
      }
    }
  }
  return false;
}
export function manualFit(state: OrderingState, store: Store, instant: number, except?: string) {
  const config = store.orderSchedule!.services!;
  const today = localTime(instant, store.timeZone);
  const cache = new Map<string, Cycle[]>();
  const orders = [...(scopedAvailability(state, store.id)?.planningOrders ?? Object.values(state.orders))]
    .filter((o) => o.id !== except && o.storeId === store.id && o.status !== "cancelled" && o.payment !== "failed")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  function build(date: string) {
    const cycles = ovenCycles(config, date);
    const settings = store.operationalSettings;
    for (const ext of (settings && serviceDay(settings, date)?.external) || []) {
      if (!allocate(cycles, config, ext.at, ext.at, ext.quantity, 0, true))
        for (const c of cycles) if (c.end <= ext.at && ext.at - c.end <= config.age) c.free = c.reserved = 0;
    }
    for (const order of orders) {
      const w = fulfillmentWindow(order);
      const start = localTime(Date.parse(w.slotStartsAt), store.timeZone);
      if (start.date !== date) continue;
      const isDelivery = order.cart.mode === "delivery";
      const pending = order.additions?.find(
        (a) => !a.applied && (a.payment === "processing" || a.payment === "requires_action"),
      );
      const quote = pending?.quote ?? order.quote;
      const n = quote.ovenUnits ?? ovenUnits(store, quote.lines);
      const width = w.slotEndsAt ? (Date.parse(w.slotEndsAt) - Date.parse(w.slotStartsAt)) / 60000 : config.interval;
      const target = start.time - (isDelivery ? config.deliveryLead : 0);
      if (!allocate(cycles, config, target, start.time + (isDelivery ? width : 0), n, 0))
        for (const c of cycles) if (c.end <= target && target - c.end <= config.age) c.free = 0;
    }
    return cycles;
  }
  return (slot: IndividualSlot, mode: OperationalMode, quantity: number) => {
    if ((slot.service && slot.service !== mode) || Date.parse(slot.startsAt) <= instant) return false;
    if (!quantity) return true;
    const { date, time } = localTime(Date.parse(slot.startsAt), store.timeZone);
    if (!cache.has(date)) cache.set(date, build(date));
    const delivery = mode === "delivery";
    const end = slot.endsAt ? (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / 60000 : config.interval;
    return allocate(
      cache.get(date)!.map((c) => ({ ...c })),
      config,
      time - (delivery ? config.deliveryLead : 0),
      time + (delivery ? end : 0),
      quantity,
      date === today.date ? today.time + 1 : 0,
    );
  };
}
