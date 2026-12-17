import {
  fulfillmentWindow,
  type IndividualCart,
  type IndividualQuote,
  type IndividualSlot,
  type PlanningDay,
} from "@pizzaos/domain";
import { riderTimingDefaults, distanceKm, validCoordinates, type Coordinates } from "@pizzaos/routing";
import type { OrderingState, ProductionOrder } from "./ordering-contract";
import { localTime, serviceDay, units, loadSize } from "./planning-time";
import { scopedAvailability } from "./ordering-scope";
import type { DeliveryOrderingState } from "./delivery/delivery-service";
import type { OperationalRoadTime } from "./operational-planning";
import { shiftsForDate } from "./staffing-shifts";
import { calendarDay, mealAt, staffingFor, type ServiceInterval } from "@pizzaos/domain";
import { departmentFor } from "./production-routing";
import { allocate, ovenCycles, type Cycle } from "./oven-capacity";

type Store = OrderingState["stores"][string];
type Lines = IndividualQuote["lines"];
const minute = 60000;
export function windows(store: Store, slots: IndividualSlot[], now: number) {
  const policy = store.operationalSettings?.planning;
  const manual = store.orderSchedule?.services;
  if (manual && policy?.enabled && !store.operationalSettings?.departments.some((dep) => dep.oven))
    return { normal: [], flexible: [] };
  if (!policy?.enabled && !manual) return { normal: slots, flexible: [] };
  const step = policy?.enabled ? policy.step : manual!.interval;
  const blocks: { from: number; until: number; date: string; service?: IndividualSlot["service"] }[] = [];
  for (const slot of slots) {
    const from = Date.parse(slot.startsAt),
      until = Date.parse(slot.endsAt ?? "");
    if (!(until > from) || slot.capacity <= 0) continue;
    const date = localTime(from, store.timeZone).date;
    const last = blocks.at(-1);
    if (last && last.service === slot.service && last.until === from && last.date === date) last.until = until;
    else blocks.push({ from, until, date, service: slot.service });
  }
  function make(width: number, kind: string) {
    const result: IndividualSlot[] = [];
    for (const block of blocks) {
      for (let from = block.from; from + width * minute <= block.until; from += step * minute) {
        const until = from + width * minute;
        if (from <= now || localTime(until - 1, store.timeZone).date !== block.date) continue;
        result.push({
          id: `plan-${kind}-${from}-${until}${block.service ? "-" + block.service : ""}`,
          ...(block.service ? { service: block.service } : {}),
          startsAt: new Date(from).toISOString(),
          endsAt: new Date(until).toISOString(),
          timeZone: store.timeZone ?? "Europe/Rome",
          capacity: 1,
        });
      }
    }
    return result;
  }
  if (!policy?.enabled) return { normal: make(step, "n"), flexible: [] };
  return { normal: make(policy.normal, "n"), flexible: make(policy.flexible, "f") };
}

interface Job {
  start: number;
  end: number;
  lines: Lines;
  pendingWork?: { id: string; n: number; oven?:boolean; department?:string }[];
  point?: Coordinates;
  riderMinutes?: ProductionOrder["riderMinutes"];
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
  ovens?: Cycle[];
  roads?: OperationalRoadTime;
  kitchen?: ServiceInterval[];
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
  now: number,
) {
  const settings = store.operationalSettings!,
    policy = settings.planning!;
  let freshUntil = Infinity;
  const needs = new Map<string, number>();
  for (const job of jobs)
    if (!job.ready)
      for (const item of job.pendingWork ?? units(job.lines)) {
        const id = "department" in item && item.department || departmentFor(store, settings, item.id,item.oven);
        if (!id || day.unavailable.includes(id)) return false;
        needs.set(id, (needs.get(id) ?? 0) + item.n);
      }
  const defaults = policy.staffing;
  const cooks = (at: number) => defaults ? staffingFor(defaults, day, mealAt(at, defaults.split), at).cooks : day.cooks;
  const earliest = Math.max(now + day.delay, 0);
  for (const [id, n] of needs) {
    const dep = settings.departments.find((d) => d.id === id);
    if (!dep || !cooks(jobs[0]!.start)) return false;
    if (dep.oven && plan.ovens) {
      let left = n;
      for (const cycle of plan.ovens) {
        const prepStart = cycle.start - policy.prep;
        if (
          !cycle.free ||
          cycle.end > target ||
          prepStart < earliest ||
          !cooks(prepStart) ||
          last - cycle.end > Math.min(policy.age, store.orderSchedule!.services!.age) ||
          !plan.kitchen?.some((p) => p.from <= prepStart && p.until >= cycle.end)
        )
          continue;
        const key = JSON.stringify([cycle.oven, cycle.start]);
        let free = true;
        for (let m = cycle.start; m < cycle.end; m++)
          if (plan.work.has("busy:" + dep.capacityGroup + ":" + m)) free = false;
        if (!plan.work.has(key)) {
          for (let m = prepStart; m < cycle.start; m++) if ((plan.cooks.get(m) ?? 0) >= cooks(m)) free = false;
          if (!free) continue;
          for (let m = prepStart; m < cycle.start; m++) plan.cooks.set(m, (plan.cooks.get(m) ?? 0) + 1);
          plan.work.set(key, 1);
        }
        if (!free) continue;
        const taken = Math.min(left, cycle.free);
        for (let m = cycle.start; m < cycle.end; m++) plan.work.set("oven:" + dep.capacityGroup + ":" + m, 1);
        cycle.free -= taken;
        left -= taken;
        freshUntil = Math.min(freshUntil, cycle.end + Math.min(policy.age, store.orderSchedule!.services!.age));
        if (!left) break;
      }
      if (left) return false;
      continue;
    }
    const cycle = Math.ceil((dep.minutes * 100) / (100 - policy.margin));
    let left = n;
    for (
      let end = Math.floor(target / cycle) * cycle;
      left && end >= last - policy.age && end - cycle - policy.prep >= earliest;
      end -= cycle
    ) {
      // Only a batch of the same department and duration may share preparation.
      // Busy minutes also guard against overlaps with a different cycle or started work.
      const key = JSON.stringify([dep.capacityGroup, id, cycle, end]);
      if (
        !cooks(end - cycle - policy.prep) ||
        (plan.kitchen &&
        !plan.kitchen.some((period) => period.from <= end - cycle - policy.prep && end <= period.until))
      )
        continue;
      const occupied = plan.work.get(key);
      if (occupied !== undefined) {
        if (dep.batchSize === null || occupied >= dep.batchSize) continue;
        const shared = Math.min(left, dep.batchSize - occupied);
        plan.work.set(key, occupied + shared);
        freshUntil = Math.min(freshUntil, end + policy.age);
        left -= shared;
        continue;
      }
      const taken = Math.min(left, dep.batchSize ?? n);
      if (taken <= 0) continue;
      let free = true;
      for (let m = end - cycle; m < end; m++)
        if (
          plan.work.has("busy:" + dep.capacityGroup + ":" + m) ||
          plan.work.has("oven:" + dep.capacityGroup + ":" + m)
        )
          free = false;
      for (let m = end - cycle - policy.prep; m < end - cycle; m++)
        if ((plan.cooks.get(m) ?? 0) >= cooks(m)) free = false;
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

function route(store: Store, jobs: Job[], from: number, plan: Plan, riderId?: string) {
  const settings = store.operationalSettings!,
    policy = settings.planning!;
  let point: Coordinates = store,
    clock = from,
    km = 0,
    last = from;
  const bike = (settings.riders.find(s => s.riderId === riderId)?.vehicle ?? policy.staffing?.vehicle) === "bike";
  let earliestReturn=from;
  function travel(to: Coordinates) {
    const distance = distanceKm(point, to);
    km += distance;

    const road = plan.roads?.(point, to, bike ? "bike" : "car");
    const estimate = (distance * 60) / settings.fallbackSpeedKmH;
    clock += Math.ceil(road ?? (plan.kitchen ? estimate * 1.25 : estimate));
    point = to;
  }
  for (const job of jobs) {
    travel(job.point!);
    // A detour via another address cannot shorten the direct operational commitment.
    const outward=Math.max(job.riderMinutes?.out??0,plan.roads?.(store,job.point!,bike?"bike":"car")??0);
    const back=Math.max(job.riderMinutes?.back??0,plan.roads?.(job.point!,store,bike?"bike":"car")??0);
    if(!bike)clock=Math.max(clock,from+Math.ceil(outward));
    clock = Math.max(clock + policy.stop, job.start);
    if (clock > job.end || (plan.kitchen && clock >= job.end)) return;
    last = clock;
    if(!bike)earliestReturn=Math.max(earliestReturn,clock+Math.ceil(back));
  }
  travel(store);
  clock=Math.max(clock,earliestReturn);
  return { km, until: clock, last };
}

function insert(store: Store, day: PlanningDay, base: Plan, job: Job, now: number) {
  const policy = store.operationalSettings!.planning!;
  const copy = (): Plan => ({
    ...base,
    ovens: base.ovens?.map((c) => ({ ...c })),
    trips: base.trips.slice(),
    work: new Map(base.work),
    cooks: new Map(base.cooks),
  });
  if (!job.point) {
    for (const lead of new Set([policy.pickupLead ?? 5, 0])) {
      const plan = copy();
      if (reserveKitchen(store, day, plan, [job], job.start - lead, job.start, now) !== false) return { plan, cost: 0 };
    }
    return;
  }
  const loading = riderTimingDefaults.pickupMinutes;
  if (policy.staffing && !staffingFor(policy.staffing,day,mealAt(job.start,policy.staffing.split),job.start).riders) return;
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
      const path = route(store, jobs, trip.from, base, trip.rider);
      if (
        !path ||
        path.until > shift.until ||
        path.last > trip.freshUntil ||
        path.last - trip.from > policy.age ||
        base.trips.some(
          (t) => t !== trip && t.rider === trip.rider && t.from - loading < path.until && t.until > trip.from - loading,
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
        now,
      );
      if (fresh === false) continue;
      plan.trips[base.trips.indexOf(trip)] = {
        ...trip,
        jobs,
        freshUntil: Math.min(trip.freshUntil, fresh),
        km: path.km,
        until: path.until,
      };
      best = { plan, cost };
    }
  }
  if (best) return best;
  const pressure = base.trips.filter((t) => Math.abs(t.from - job.start) <= 25).length;
  const buffer = base.kitchen
    ? Math.min(
        10,
        2 +
          Math.ceil((distanceKm(store, job.point) * 30) / store.operationalSettings!.fallbackSpeedKmH) +
          Math.min(4, pressure),
      )
    : 0;
  for (let from = job.end; from >= Math.max(now, job.start - policy.age); from--) {
    for (const shift of day.shifts) {
      if (shift.from > from - loading || shift.until <= from) continue;
      const path = route(store, [job], from, base, shift.riderId);
      if (path && path.last > job.end - buffer) continue;
      if (!path || path.last - from > policy.age) continue;
      if (
        shift.until < path.until ||
        base.trips.some((t) => t.rider === shift.riderId && t.from - loading < path.until && t.until > from - loading)
      )
        continue;
      const plan = copy();
      const freshUntil = reserveKitchen(
        store,
        day,
        plan,
        [job],
        from - riderTimingDefaults.pickupMinutes,
        path.last,
        now,
      );
      if (freshUntil === false) continue;
      plan.trips.push({ rider: shift.riderId, from, freshUntil, until: path.until, km: path.km, jobs: [job] });
      return { plan, cost: path.km };
    }
  }
  return undefined;
}

export function planner(
  state: OrderingState,
  store: Store,
  instant: number,
  except?: string,
  roads?: OperationalRoadTime,
) {
  const settings = store.operationalSettings!;
  const scoped = scopedAvailability(state, store.id);
  const orders: ProductionOrder[] = [...(scoped?.planningOrders ?? Object.values(state.orders))].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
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
      unavailable: [...raw.unavailable],
      shifts: raw.shifts.filter(
        (s) => riders.includes(s.riderId) && settings.riders.some((r) => r.riderId === s.riderId),
      ),
    };
    const defaults = settings.planning?.staffing;
    const calendar = store.orderSchedule?.services;
    if (calendar && !settings.departments.some((dep) => dep.oven)) return null;
    let plan: Plan = {
      roads,
      kitchen: calendar ? calendarDay(calendar, date).kitchen : undefined,
      trips: [],
      work: new Map(),
      cooks: new Map(),
    };
    if (calendar && settings.departments.some((dep) => dep.oven)) {
      plan.ovens = ovenCycles(calendar, date);
      for (const ext of day.external) {
        if (!allocate(plan.ovens, calendar, ext.at, ext.at, ext.quantity, 0, true))
          for (const cycle of plan.ovens)
            if (cycle.end <= ext.at && ext.at - cycle.end <= calendar.age) cycle.free = cycle.reserved = 0;
      }
    }
    const jobs: Job[] = [];
    let unknownRun = false;
    const returning = new Map<string | number, number>();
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
        let id: string | number | undefined =
          scoped?.planningAssignments?.[order.id] ??
          (state as DeliveryOrderingState).delivery?.assignments?.[order.id]?.riderId;
        if (id === undefined && defaults) id = returning.size;
        if (id === undefined || !order.cart.address) {
          unknownRun = true;
          day.shifts = [];
          continue;
        }
        const travel = Math.max(
          (order.riderMinutes?.out ?? 0) + (order.riderMinutes?.back ?? 0),
          Math.ceil((distanceKm(store, order.cart.address) * (calendar ? 150 : 120)) / settings.fallbackSpeedKmH),
        );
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
          .flatMap((w) => w.items.map((item) => ({ id: item.productId, n: item.quantity, department:w.departmentId }))),
        riderMinutes: order.riderMinutes,
        point: order.cart.mode === "delivery" ? order.cart.address : undefined,
        ready: order.status === "ready" || Boolean(production?.work.every((w) => w.state !== "pending")),
      });
    }
    for (const ext of day.external)
      if (!plan.ovens && ext.at >= now)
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
              name: "",
            },
          ],
        });
    if (defaults && store.orderSchedule && !unknownRun) {
      day.shifts = shiftsForDate(store.orderSchedule,date,day,defaults,returning);
    } else day.shifts = day.shifts.map((s) => ({ ...s, from: Math.max(s.from, returning.get(s.riderId) ?? 0) }));
    for (const job of jobs) {
      let next = insert(store, day, plan, job, now);
      // A late commitment consumes the earliest remaining capacity, never changes its promise.
      if (!next) {
        for (let start = Math.max(now, job.start); !next && start < 1440; start += 5) {
          next = insert(store, day, plan, { ...job, start, end: Math.min(1440, start + 15) }, now);
        }
      }
      if (!next) {
        if (job.point) day.shifts = [];
        if (!job.ready) {
          const recovery = insert(
            store,
            day,
            plan,
            { ...job, point: undefined, start: Math.min(1439, Math.max(job.start, now + 60)) },
            now,
          );
          if (recovery) plan = recovery.plan;
          else {
            // A stranded commitment still owns its resources, not unrelated departments.
            for (const item of job.pendingWork ?? units(job.lines)) {
              const id = "department" in item && item.department || departmentFor(store, settings, item.id,item.oven);
              const dep = settings.departments.find((d) => d.id === id);
              if (!dep) return null;
              for (const peer of settings.departments)
                if (peer.capacityGroup === dep.capacityGroup && !day.unavailable.includes(peer.id))
                  day.unavailable.push(peer.id);
            }
          }
        }
      } else plan = next.plan;
    }
    return { day, plan, now };
  }
  return (slot: IndividualSlot, cart: IndividualCart, lines: Lines, diagnostic?: "route-only") => {
    if (slot.service && slot.service !== cart.mode) return;
    const start = localTime(Date.parse(slot.startsAt), store.timeZone);
    if (!cache.has(start.date)) cache.set(start.date, build(start.date));
    const base = cache.get(start.date);
    if (!base || !slot.endsAt || (cart.mode === "delivery" && !cart.address)) return;
    const end = start.time + (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / minute;
    return insert(
      store,
      base.day,
      base.plan,
      {
        start: start.time,
        end,
        lines,
        // Keep the full bag and timing constraints, isolating the delivery leg.
        ready: diagnostic === "route-only",
        riderMinutes: except ? (state.orders[except]??orders.find((o) => o.id === except))?.riderMinutes : undefined,
        point: cart.mode === "delivery" ? cart.address : undefined,
      },
      base.now,
    )?.cost;
  };
}
