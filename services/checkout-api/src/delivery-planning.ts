import {
  fulfillmentWindow,
  type IndividualCart,
  type IndividualQuote,
  type IndividualSlot,
  type PlanningDay
} from "@pizzaos/domain";
import { riderTimingDefaults, distanceKm, validCoordinates, type Coordinates } from "@pizzaos/routing";
import type { OrderingState, ProductionOrder } from "./ordering-contract";
import { localTime, serviceDay, units, loadSize } from "./planning-time";
import { scopedAvailability } from "./ordering-scope";
import type { DeliveryOrderingState } from "./delivery/delivery-service";

type Store = OrderingState["stores"][string];
type Lines = IndividualQuote["lines"];
const minute = 60000;
export function windows(store: Store, slots: IndividualSlot[], now: number) {
  const policy = store.operationalSettings?.planning;
  if (!policy?.enabled) return { normal: slots, flexible: [] };
  const blocks: { from: number; until: number; date: string }[] = [];
  for (const slot of slots) {
    const from = Date.parse(slot.startsAt),
      until = Date.parse(slot.endsAt ?? "");
    if (!(until > from) || slot.capacity <= 0) continue;
    const date = localTime(from, store.timeZone).date;
    const last = blocks.at(-1);
    if (last && last.until === from && last.date === date) last.until = until;
    else blocks.push({ from, until, date });
  }
  function make(width: number, kind: string) {
    const result: IndividualSlot[] = [];
    for (const block of blocks) {
      for (let from = block.from; from + width * minute <= block.until; from += policy!.step * minute) {
        const until = from + width * minute;
        if (from <= now || localTime(until - 1, store.timeZone).date !== block.date) continue;
        result.push({
          id: `plan-${kind}-${from}-${until}`,
          startsAt: new Date(from).toISOString(),
          endsAt: new Date(until).toISOString(),
          timeZone: store.timeZone ?? "Europe/Rome",
          capacity: 1
        });
      }
    }
    return result;
  }
  return { normal: make(policy.normal, "n"), flexible: make(policy.flexible, "f") };
}

interface Job {
  start: number;
  end: number;
  lines: Lines;
  pendingWork?: { id: string; n: number }[];
  point?: Coordinates;
  ready?: boolean;
}
interface Trip {
  from: number;
  until: number;
  rider: string;
  jobs: Job[];
  km: number;
  freshUntil: number;
}
interface Plan {
  trips: Trip[];
  work: Map<string, number>;
  cooks: Map<number, number>;
}
function reserveKitchen(
  store: Store,
  day: PlanningDay,
  plan: Plan,
  jobs: Job[],
  target: number,
  last: number,
  now: number
) {
  const settings = store.operationalSettings!,
    policy = settings.planning!;
  let freshUntil = Infinity;
  const needs = new Map<string, number>();
  for (const job of jobs)
    if (!job.ready)
      for (const item of job.pendingWork ?? units(job.lines)) {
        const matches = new Set(
          store.menu?.sections
            .filter((s) => s.productIds.includes(item.id))
            .flatMap((s) => settings.categories[s.id] ?? []) ?? []
        );
        const id = settings.products[item.id] ?? (matches.size === 1 ? [...matches][0] : settings.defaultDepartmentId);
        if (!id || day.unavailable.includes(id)) return false;
        needs.set(id, (needs.get(id) ?? 0) + item.n);
      }
  const earliest = Math.max(now + day.delay, 0);
  for (const [id, n] of needs) {
    const dep = settings.departments.find((d) => d.id === id);
    if (!dep || !day.cooks) return false;
    const cycle = Math.ceil((dep.minutes * 100) / (100 - policy.margin));
    let left = n;
    for (
      let end = Math.floor(target / cycle) * cycle;
      left && end >= last - policy.age && end - cycle - policy.prep >= earliest;
      end -= cycle
    ) {
      const key = dep.capacityGroup + ":" + end;
      if (plan.work.has(key)) continue;
      const taken = Math.min(left, dep.batchSize ?? n);
      if (taken <= 0) continue;
      let free = true;
      for (let m = end - cycle; m < end; m++) if (plan.work.has("busy:" + dep.capacityGroup + ":" + m)) free = false;
      for (let m = end - cycle - policy.prep; m < end - cycle; m++)
        if ((plan.cooks.get(m) ?? 0) >= day.cooks) free = false;
      if (!free) continue;
      freshUntil = Math.min(freshUntil, end + policy.age);
      for (let m = end - cycle; m < end; m++) plan.work.set("busy:" + dep.capacityGroup + ":" + m, 1);
      for (let m = end - cycle - policy.prep; m < end - cycle; m++) plan.cooks.set(m, (plan.cooks.get(m) ?? 0) + 1);
      plan.work.set(key, taken);
      left -= taken;
    }
    if (left) return false;
  }
  return freshUntil;
}

function route(store: Store, jobs: Job[], from: number) {
  const settings = store.operationalSettings!,
    policy = settings.planning!;
  let point: Coordinates = store,
    clock = from,
    km = 0,
    last = from;
  function travel(to: Coordinates) {
    const distance = distanceKm(point, to);
    km += distance;
    clock += Math.ceil((distance * 60) / settings.fallbackSpeedKmH);
    point = to;
  }
  for (const job of jobs) {
    travel(job.point!);
    clock = Math.max(clock + policy.stop, job.start);
    if (clock > job.end) return;
    last = clock;
  }
  travel(store);
  return { km, until: clock, last };
}

function insert(store: Store, day: PlanningDay, base: Plan, job: Job, now: number) {
  const policy = store.operationalSettings!.planning!;
  const copy = (): Plan => ({ trips: base.trips.slice(), work: new Map(base.work), cooks: new Map(base.cooks) });
  if (!job.point) {
    const plan = copy();
    return reserveKitchen(store, day, plan, [job], job.start, job.start, now) ? { plan, cost: 0 } : undefined;
  }
  const loading = riderTimingDefaults.pickupMinutes;
  if (!day.shifts.length || !validCoordinates(store) || !validCoordinates(job.point)) return;
  let best: { plan: Plan; cost: number } | undefined;
  const count = loadSize(job.lines);
  if (count > policy.bag) return;
  for (const trip of base.trips) {
    if (
      trip.jobs.length >= policy.maxStops ||
      trip.from < now ||
      trip.jobs.reduce((s, j) => s + loadSize(j.lines), count) > policy.bag
    )
      continue;
    const shift = day.shifts.find((s) => s.riderId === trip.rider && s.from <= trip.from && trip.from < s.until);
    if (!shift) continue;
    for (let i = 0; i <= trip.jobs.length; i++) {
      const jobs = trip.jobs.slice();
      jobs.splice(i, 0, job);
      const path = route(store, jobs, trip.from);
      if (
        !path ||
        path.until > shift.until ||
        path.last > trip.freshUntil ||
        path.last - trip.from > policy.age ||
        base.trips.some(
          (t) => t !== trip && t.rider === trip.rider && t.from - loading < path.until && t.until > trip.from - loading
        )
      )
        continue;
      const cost = path.km - trip.km;
      if (best && cost >= best.cost) continue;
      const plan = copy();
      const fresh = reserveKitchen(
        store,
        day,
        plan,
        [job],
        trip.from - riderTimingDefaults.pickupMinutes,
        path.last,
        now
      );
      if (fresh === false) continue;
      plan.trips[base.trips.indexOf(trip)] = {
        ...trip,
        jobs,
        freshUntil: Math.min(trip.freshUntil, fresh),
        km: path.km,
        until: path.until
      };
      best = { plan, cost };
    }
  }
  if (best) return best;
  for (let from = job.end; from >= Math.max(now, job.start - policy.age); from--) {
    const path = route(store, [job], from);
    if (!path || path.last - from > policy.age) continue;
    const shift = day.shifts.find(
      (s) =>
        s.from <= from - loading &&
        s.until >= path.until &&
        !base.trips.some((t) => t.rider === s.riderId && t.from - loading < path.until && t.until > from - loading)
    );
    if (!shift) continue;
    const plan = copy();
    const freshUntil = reserveKitchen(
      store,
      day,
      plan,
      [job],
      from - riderTimingDefaults.pickupMinutes,
      path.last,
      now
    );
    if (freshUntil === false) continue;
    plan.trips.push({ rider: shift.riderId, from, freshUntil, until: path.until, km: path.km, jobs: [job] });
    return { plan, cost: path.km };
  }
  return undefined;
}

export function planner(state: OrderingState, store: Store, instant: number, except?: string) {
  const settings = store.operationalSettings!;
  const scoped = scopedAvailability(state, store.id);
  const orders: ProductionOrder[] = [...(scoped?.planningOrders ?? Object.values(state.orders))].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  );
  const riders =
    scoped?.planningRiders ??
    Object.values((state as DeliveryOrderingState).delivery?.riders ?? {})
      .filter((r) => r.storeId === store.id && r.active)
      .map((r) => r.id);
  const today = localTime(instant, store.timeZone);
  const cache = new Map<string, { day: PlanningDay; plan: Plan; now: number } | null>();
  function build(date: string) {
    const raw = serviceDay(settings, date);
    if (!raw || date < today.date) return null;
    const now = date === today.date ? today.time + 1 : 0;
    const day = {
      ...raw,
      shifts: raw.shifts.filter(
        (s) => riders.includes(s.riderId) && settings.riders.some((r) => r.riderId === s.riderId)
      )
    };
    let plan: Plan = { trips: [], work: new Map(), cooks: new Map() };
    const jobs: Job[] = [];
    const returning = new Map<string, number>();
    for (const order of orders) {
      if (
        order.id === except ||
        order.storeId !== store.id ||
        order.status === "cancelled" ||
        order.status === "completed" ||
        order.payment === "failed"
      )
        continue;
      const w = fulfillmentWindow(order);
      const slot = localTime(Date.parse(w.slotStartsAt), store.timeZone);
      if (order.status === "out_for_delivery") {
        if (date !== today.date) continue;
        const id =
          scoped?.planningAssignments?.[order.id] ??
          (state as DeliveryOrderingState).delivery?.assignments?.[order.id]?.riderId;
        if (!id || !order.cart.address) {
          day.shifts = [];
          continue;
        }
        const travel = Math.ceil((distanceKm(store, order.cart.address) * 120) / settings.fallbackSpeedKmH);
        returning.set(id, (returning.get(id) ?? now) + travel + settings.planning!.stop);
        continue;
      }
      if (slot.date !== date) continue;
      const end =
        slot.time + Math.max(1, (Date.parse(w.slotEndsAt ?? w.slotStartsAt) - Date.parse(w.slotStartsAt)) / minute);
      if (end <= now && order.status === "ready" && order.cart.mode === "pickup") continue;
      // Started work owns its original resource. Do not book the same oven again.
      const production = order.status === "preparing" ? order.production : undefined;
      if (production)
        for (const work of production.work) {
          if (work.state !== "started") continue;
          const remaining = Math.ceil((Date.parse(work.startedAt ?? "") - instant) / minute) + work.minutes;
          const until = remaining > 0 ? Math.min(1440, now + remaining) : 1440;
          for (let m = now; m < until; m++) plan.work.set("busy:" + work.capacityGroup + ":" + m, 1);
        }
      const pending = order.additions?.find((a) => !a.applied && ["processing", "requires_action"].includes(a.payment));
      jobs.push({
        start: slot.time,
        end,
        lines: pending?.quote.lines ?? order.quote.lines,
        pendingWork: production?.work
          .filter((w) => w.state === "pending")
          .flatMap((w) => w.items.map((item) => ({ id: item.productId, n: item.quantity }))),
        point: order.cart.mode === "delivery" ? order.cart.address : undefined,
        ready: order.status === "ready" || Boolean(production?.work.every((w) => w.state !== "pending"))
      });
    }
    for (const ext of day.external)
      if (ext.at >= now)
        jobs.unshift({
          start: ext.at,
          end: ext.at + 1,
          lines: [
            {
              productId: "",
              quantity: ext.quantity,
              unitCents: 0,
              notes: "",
              optionIds: [],
              name: ""
            }
          ]
        });
    day.shifts = day.shifts.map((s) => ({ ...s, from: Math.max(s.from, returning.get(s.riderId) ?? 0) }));
    for (const job of jobs) {
      let next = insert(store, day, plan, job, now);
      // A late commitment consumes the earliest remaining capacity, never changes its promise.
      if (!next) {
        for (let start = Math.max(now, job.start); !next && start < 1440; start += 5) {
          next = insert(store, day, plan, { ...job, start, end: Math.min(1440, start + 15) }, now);
        }
      }
      if (!next) {
        if (!job.point) return null;
        day.shifts = [];
        if (!job.ready) {
          const recovery = insert(
            store,
            day,
            plan,
            { ...job, point: undefined, start: Math.min(1439, Math.max(job.start, now + 60)) },
            now
          );
          if (!recovery) return null;
          plan = recovery.plan;
        }
      } else plan = next.plan;
    }
    return { day, plan, now };
  }
  return (slot: IndividualSlot, cart: IndividualCart, lines: Lines) => {
    const start = localTime(Date.parse(slot.startsAt), store.timeZone);
    if (!cache.has(start.date)) cache.set(start.date, build(start.date));
    const base = cache.get(start.date);
    if (!base || !slot.endsAt || (cart.mode === "delivery" && !cart.address)) return;
    const end = start.time + (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / minute;
    return insert(
      store,
      base.day,
      base.plan,
      { start: start.time, end, lines, point: cart.mode === "delivery" ? cart.address : undefined },
      base.now
    )?.cost;
  };
}
