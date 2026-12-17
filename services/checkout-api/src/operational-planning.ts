import { mealAt, staffingFor } from "@pizzaos/domain";
import { loadSize, localTime, serviceDay } from "./planning-time";
import { createHash } from "node:crypto";
import type {
  DeliveryVehicle, IndividualOrder, IndividualStore, OperationalBoardOrder, OperationalRun,
  OperationalSettings, OperationalWork, OperationalWorkView
} from "@pizzaos/domain";
import { compareTimedRoutes, distanceKm, riderTimingDefaults, validCoordinates, type Coordinates, type TimedOrder } from "@pizzaos/routing";

export type OperationalRoadTime = (from: Coordinates, to: Coordinates, vehicle: DeliveryVehicle) => number | undefined;

export interface OperationalPlanningInput {
  store: IndividualStore;
  settings: OperationalSettings;
  orders: { order: IndividualOrder; work: OperationalWork[]; routingToken: string }[];
  /** A ready order stays with its assignee even when a cheaper route appears. */
  assignedRiders?: ReadonlyMap<string, string>;
  riders: { completedDeliveries?: number; returningFrom?: string; id: string; name: string; activeOrderIds: string[]; availableAt?: string; origin?: Coordinates }[];
  now: Date;
  roadTimes?: OperationalRoadTime;
}

interface DeliveryStop {
  order: IndividualOrder;
  point: Coordinates;
  starts: number;
  ends: number;
}

interface Travel {
  minutes: number;
  estimated: boolean;
  usesRoadTimes?: boolean;
}

interface RiderSchedule {
  stop: number;
  lastReturn(stops:DeliveryStop[], next:number):number;
  id: string;
  name: string;
  available: number;
  estimatedAvailability: boolean;
  travel: (from: Coordinates, to: Coordinates) => Travel;
  batches: DeliveryStop[][];
}

interface PlannedBatch {
  returnAt: number;
  handoff: number;
  usesRoadTimes: boolean;
  stops: DeliveryStop[];
  target: number;
  departure: number;
  estimated: boolean;
  late: Map<string, number>;
}

const millisecondsPerMinute = 60_000;
// The timed optimizer can consider every permutation within this dispatch batch.
const maximumBatchStops = 6;
const { deliveryMinutes, pickupMinutes } = riderTimingDefaults;

function minute(value: string | undefined | null): number {
  return Date.parse(value ?? "") / millisecondsPerMinute;
}

function dateTime(value: number): string | null {
  return Number.isFinite(value) ? new Date(value * millisecondsPerMinute).toISOString() : null;
}

function orderWindow(order: IndividualOrder) {
  return order.fulfillmentWindow ?? order.quote;
}

function received(order: IndividualOrder): number {
  const submitted = minute(order.submittedAt);
  return Number.isFinite(submitted) ? submitted : minute(order.createdAt);
}

function toDeliveryStop(order: IndividualOrder): DeliveryStop | null {
  const point = order.cart.address;
  const window = orderWindow(order);
  const starts = minute(window.slotStartsAt);
  const ends = minute(window.slotEndsAt);
  return order.cart.mode === "delivery" && point && validCoordinates(point) && Number.isFinite(starts) && ends > starts
    ? { order, point, starts, ends }
    : null;
}

function orderBatch(
  stops: DeliveryStop[], schedule: RiderSchedule, store: Coordinates, forecasts: ReadonlyMap<string, number>
): DeliveryStop[] {
  if (stops.length < 2) return stops;
  const orders: TimedOrder[] = stops.map(stop => ({
    id: stop.order.id, point: stop.point, starts: stop.starts, ends: stop.ends, state: "pending",
    pickupNotBefore: forecasts.get(stop.order.id)
  }));
  const { suggested } = compareTimedRoutes({
    origin: store, store, now: schedule.available, ...riderTimingDefaults, deliveryMinutes:schedule.stop, orders,
    travelMinutes: (from, to) => schedule.travel(from, to).minutes
  });
  const byId = new Map(stops.map(stop => [stop.order.id, stop]));
  return suggested.legs.flatMap(leg => leg.kind === "delivery" ? [byId.get(leg.ids[0]!)!] : []);
}

/** The food must be at the counter before loading starts. Work backward from every promised deadline. */
function batchTarget(stops: DeliveryStop[], schedule: RiderSchedule, store: Coordinates, nextTarget: number): number {
  let latest = Math.min(nextTarget,schedule.lastReturn(stops,nextTarget)) - schedule.travel(stops.at(-1)!.point, store).minutes;
  for (let index = stops.length - 1; index >= 0; index--) {
    const stop = stops[index]!;
    const previous = stops[index - 1]?.point ?? store;
    latest = Math.min(latest, stop.ends) - schedule.travel(previous, stop.point).minutes - schedule.stop;
  }
  return latest - pickupMinutes;
}

function evaluateBatches(
  schedule: RiderSchedule,
  store: Coordinates,
  forecasts: ReadonlyMap<string, number> = new Map()
): PlannedBatch[] {
  const targets = new Array<number>(schedule.batches.length);
  let nextTarget = Infinity;
  for (let index = schedule.batches.length - 1; index >= 0; index--) {
    nextTarget = batchTarget(schedule.batches[index]!, schedule, store, nextTarget);
    targets[index] = nextTarget;
  }

  let available = schedule.available;
  let approximate = schedule.estimatedAvailability;
  return schedule.batches.map((stops, index) => {
    const target = targets[index]!;
    const loadAt = stops.reduce((latest, stop) => Math.max(latest, forecasts.get(stop.order.id) ?? -Infinity),
      Math.max(available, target));
    const departure = loadAt + pickupMinutes;
    let handoff = departure;
    let previous = store;
    let estimated = approximate;
    let usesRoadTimes = false;
    const late = new Map<string, number>();
    for (const stop of stops) {
      const travel = schedule.travel(previous, stop.point);
      handoff = Math.max(stop.starts, handoff + travel.minutes + schedule.stop);
      const delay = handoff - stop.ends;
      if (delay > 1e-6) late.set(stop.order.id, delay);
      previous = stop.point;
      estimated ||= travel.estimated;
      usesRoadTimes ||= travel.usesRoadTimes === true;
    }
    const returnTravel = schedule.travel(previous, store);
    available = handoff + returnTravel.minutes;
    approximate = estimated || returnTravel.estimated;
    return { stops, target, departure, returnAt:available, handoff, estimated, usesRoadTimes: usesRoadTimes || returnTravel.usesRoadTimes === true, late };
  });
}

function validSchedule(input: OperationalPlanningInput, schedule:RiderSchedule, forecasts:ReadonlyMap<string,number>) {
  const policy=input.settings.planning;
  if (!policy?.enabled) return true;
  return evaluateBatches(schedule,input.store,forecasts).every(batch=>{
    const from=localTime(batch.departure*millisecondsPerMinute,input.store.timeZone);
    const day=serviceDay(input.settings,from.date);
    const returnMinute=from.time+Math.ceil(batch.returnAt-Math.floor(batch.departure));
    return batch.handoff-batch.departure<=policy.age &&
      batch.stops.reduce((n,stop)=>n+loadSize(stop.order.quote.lines),0)<=policy.bag &&
      day?.shifts.some(s=>s.riderId===schedule.id&&s.from<=from.time-pickupMinutes&&returnMinute<=s.until);
  });
}

function scheduleCost(schedule: RiderSchedule, store: Coordinates, forecasts: ReadonlyMap<string, number>): number[] {
  const batches = evaluateBatches(schedule, store, forecasts);
  const delays = batches.flatMap(batch => [...batch.late.values()]);
  let travelTime = 0;
  for (const { stops } of batches) {
    let previous = store;
    for (const stop of stops) {
      travelTime += schedule.travel(previous, stop.point).minutes;
      previous = stop.point;
    }
    travelTime += schedule.travel(previous, store).minutes;
  }
  return [delays.length, delays.reduce((sum, delay) => sum + delay, 0), travelTime, batches.length];
}

function compareCost(first: readonly number[], second: readonly number[]): number {
  return first.map((value, index) => value - second[index]!).find(difference => Math.abs(difference) > 1e-6) ?? 0;
}

function buildSchedules(
  input: OperationalPlanningInput, deliveries: DeliveryStop[], forecasts: ReadonlyMap<string, number> = new Map()
): RiderSchedule[] {
  if (!validCoordinates(input.store)) return [];
  const { store, now, settings, roadTimes } = input;
  const policy=settings.planning?.enabled?settings.planning:undefined;
  const stopMinutes=policy?.stop??deliveryMinutes;
  const shifts = new Map(settings.riders.map(shift => [shift.riderId, shift.vehicle]));
  const byId = new Map(input.orders.map(({ order }) => [order.id, order]));
  const schedules: RiderSchedule[] = [];
  for (const rider of [...input.riders].sort((a, b) => a.id.localeCompare(b.id))) {
    const vehicle = shifts.get(rider.id);
    if (!vehicle) continue;
    const travel = (from: Coordinates, to: Coordinates): Travel => {
      const distance = distanceKm(from, to);
      if (distance === 0) return { minutes: 0, estimated: false };
      const duration = roadTimes?.(from, to, vehicle);
      return duration !== undefined && Number.isFinite(duration) && duration >= 0
        ? { minutes: duration, estimated: false, usesRoadTimes: true }
        : { minutes: distance * 60 / settings.fallbackSpeedKmH * (store.orderSchedule?.services ? 1.25 : 1), estimated: true };
    };

    let point = validCoordinates(rider.origin) ? rider.origin! : store;
    let clock = now.getTime() / millisecondsPerMinute;
    let unknownPosition = false;
    let estimatedAvailability = !rider.origin && rider.activeOrderIds.length > 0;
    for (const id of rider.activeOrderIds) {
      const order = byId.get(id);
      const address = order?.cart.address;
      if (!order || !address || !validCoordinates(address)) {
        unknownPosition = true;
        continue;
      }
      const opens = minute(orderWindow(order).slotStartsAt);
      const leg = travel(point, address);
      clock = Math.max(clock + leg.minutes + stopMinutes, Number.isFinite(opens) ? opens : -Infinity);
      estimatedAvailability ||= leg.estimated;
      point = address;
    }
    const shiftAvailable = minute(rider.availableAt);
    if (unknownPosition && !Number.isFinite(shiftAvailable)) continue;
    const returnLeg = travel(point, store);
    const returns = clock + returnLeg.minutes;
    schedules.push({
      id: rider.id, name: rider.name, travel, stop: stopMinutes, batches: [],
      lastReturn(stops,next) {
        if (!policy) return Infinity;
        const stop=stops.at(-1)!;
        const local=localTime(stop.starts*millisecondsPerMinute,store.timeZone);
        const midnight=stop.starts-local.time;
        const shifts=serviceDay(settings,local.date)?.shifts.filter(s=>s.riderId===rider.id)??[];
        for (const shift of shifts.sort((a,b)=>b.until-a.until)) {
          let point:Coordinates=store;
          let time=Math.max(midnight+shift.from,returns)+pickupMinutes;
          for (const item of stops) {
            time=Math.max(item.starts,time+travel(point,item.point).minutes+stopMinutes);
            if(time>item.ends) { time=Infinity; break; }
            point=item.point;
          }
          if(time+travel(point,store).minutes<=Math.min(next,midnight+shift.until)) return midnight+shift.until;
        }
        return Infinity;
      }, estimatedAvailability: estimatedAvailability || returnLeg.estimated,
      available: Number.isFinite(shiftAvailable) ? Math.max(shiftAvailable, returns) : returns
    });
  }

  // Insert each next deadline into a proposed run, or open a second run. Existing
  // underway stops remain a fixed prefix in the rider's availability estimate.
  const completed = new Map(input.riders.map(rider => [rider.id, rider.completedDeliveries ?? 0]));
  const pinned = (stop: DeliveryStop) => input.assignedRiders?.get(stop.order.id);
  // Reserve existing loads before fitting unassigned stops into remaining capacity.
  for (const stop of [...deliveries].sort((a, b) => Number(!!pinned(b)) - Number(!!pinned(a)))) {
    const owner = pinned(stop);
    const baseCosts = schedules.map(schedule => scheduleCost(schedule, store, forecasts));
    let choice: { index: number; batches: DeliveryStop[][]; cost: number[] } | null = null;
    for (const [index, schedule] of schedules.entries()) {
      if (owner && owner !== schedule.id) continue;
      const last = schedule.batches.at(-1);
      const candidates = [[...schedule.batches, [stop]]];
      // A single pickup serves overlapping promised windows. Far-future orders can use a later wave.
      if (last && last.length < (policy?.maxStops??maximumBatchStops)
        && (policy || Math.max(stop.starts, ...last.map(candidate => candidate.starts)) < Math.min(stop.ends, ...last.map(candidate => candidate.ends)))) {
        candidates.push([...schedule.batches.slice(0, -1), orderBatch([...last, stop], schedule, store, forecasts)]);
      }
      for (const batches of candidates) {
        if (!validSchedule(input,{...schedule,batches},forecasts)) continue;
        const cost = scheduleCost({ ...schedule, batches }, store, forecasts);
        const delta = cost.map((value, indexOfCost) => value - baseCosts[index]![indexOfCost]!);
        delta.push((completed.get(schedule.id) ?? 0) + schedule.batches.reduce((count, batch) => count + batch.length, 0));
        if (!choice || compareCost(delta, choice.cost) < 0) choice = { index, batches, cost: delta };
      }
    }
    if (choice) schedules[choice.index]!.batches = choice.batches;
  }
  return schedules;
}

function compareOrders(first: IndividualOrder, second: IndividualOrder, precedence: readonly string[]): number {
  return precedence.indexOf(first.cart.mode) - precedence.indexOf(second.cart.mode)
    || received(first) - received(second) || first.id.localeCompare(second.id);
}

function estimateProduction(input: OperationalPlanningInput, targets: ReadonlyMap<string, number>): OperationalBoardOrder[] {
  const now = Math.floor(input.now.getTime() / millisecondsPerMinute);
  const queued = new Map<string, { work: OperationalWorkView; order: IndividualOrder; latest: number }[]>();
  const occupiedUntil = new Map<string, number>();
  const overrunGroups = new Set<string>();
  const rows = input.orders.map(({ order, work, routingToken }): OperationalBoardOrder => {
    const target = targets.get(order.id);
    const targetAt = dateTime(target ?? -Infinity);
    const operations = work.map(({ id, departmentId, departmentName, capacityGroup, minutes, items, state, startedAt, readyAt }): OperationalWorkView => {
      const canSchedule = order.status === "accepted" || order.status === "preparing";
      const latest = target !== undefined ? Math.floor(target - minutes) : -Infinity;
      const view: OperationalWorkView = {
        id, departmentId, departmentName, capacityGroup, minutes, items, state, startedAt, readyAt,
        latestStartAt: dateTime(latest), startAt: startedAt, estimatedReadyAt: readyAt
      };
      if (canSchedule && state === "started") {
        const finish = minute(startedAt) + minutes;
        if (Number.isFinite(finish) && finish > now) {
          view.estimatedReadyAt = dateTime(finish);
          occupiedUntil.set(capacityGroup, Math.max(occupiedUntil.get(capacityGroup) ?? now, finish));
        } else {
          overrunGroups.add(capacityGroup);
        }
      }
      if (canSchedule && state === "pending") {
        if (!queued.has(capacityGroup)) queued.set(capacityGroup, []);
        queued.get(capacityGroup)!.push({ work: view, order, latest });
      }
      return view;
    });
    const inProduction = order.status === "accepted" || order.status === "preparing" || order.status === "ready";
    return {
      order, work: operations, routingToken, targetAt, estimatedReadyAt: null,
      risk: inProduction && order.cart.mode === "delivery" && !targetAt ? "route_unavailable" : null
    };
  });

  for (const [group, queue] of queued) {
    if (overrunGroups.has(group)) {
      for (const { work } of queue) work.capacityBlocked = true;
      continue;
    }
    queue.sort((a, b) => (Number.isFinite(a.latest) ? a.latest : Infinity) - (Number.isFinite(b.latest) ? b.latest : Infinity)
      || compareOrders(a.order, b.order, input.settings.precedence) || a.work.id.localeCompare(b.work.id));
    const targets = new Array<number>(queue.length);
    let next = Infinity;
    // Lay work out as late as possible to keep food ready close to handoff.
    for (let index = queue.length - 1; index >= 0; index--) {
      const task = queue[index]!;
      if (!Number.isFinite(task.latest)) continue;
      next = Math.min(task.latest, next - task.work.minutes);
      targets[index] = next;
    }
    let available = occupiedUntil.get(group) ?? now;
    queue.forEach(({ work }, index) => {
      const target = targets[index];
      if (target === undefined) return;
      const start = Math.max(available, target);
      available = start + work.minutes;
      work.startAt = dateTime(start);
      work.estimatedReadyAt = dateTime(available);
    });
  }

  for (const row of rows) {
    if (row.work.some(work => work.capacityBlocked || work.state === "started" && !work.estimatedReadyAt)) {
      row.risk = "late";
    }
    const ready = row.work.map(work => minute(work.estimatedReadyAt));
    if (ready.length > 0 && ready.every(Number.isFinite)) {
      const forecast = Math.max(...ready);
      row.estimatedReadyAt = dateTime(forecast);
      if (row.targetAt && forecast - minute(row.targetAt) > 1e-6) row.risk = "late";
    }
  }
  function nextRelevantStart(row: OperationalBoardOrder): number {
    return row.work.reduce((first, work) => {
      const latest = minute(work.latestStartAt);
      return work.state !== "ready" && Number.isFinite(latest) ? Math.min(first, latest) : first;
    }, Infinity);
  }
  return rows.sort((a, b) =>
    nextRelevantStart(a) - nextRelevantStart(b) || compareOrders(a.order, b.order, input.settings.precedence));
}

function awaitingCapacity(row: OperationalBoardOrder): boolean {
  return row.work.some(work => work.capacityBlocked || work.state === "started" && !work.estimatedReadyAt);
}

function realizePlan(
  input: OperationalPlanningInput, schedules: RiderSchedule[], previousTargets: ReadonlyMap<string, number> = new Map()
) {
  const targets = new Map(previousTargets);
  const roadTargets = new Set<string>();
  for (const { order } of input.orders) {
    if (order.cart.mode !== "pickup") continue;
    const starts = minute(orderWindow(order).slotStartsAt);
    if (Number.isFinite(starts)) targets.set(order.id, starts);
  }
  for (const schedule of schedules) {
    for (const batch of evaluateBatches(schedule, input.store)) {
      for (const stop of batch.stops) {
        targets.set(stop.order.id, batch.target);
        if (batch.usesRoadTimes) roadTargets.add(stop.order.id);
      }
    }
  }
  const orders = estimateProduction(input, targets);
  for (const row of orders) if (roadTargets.has(row.order.id)) row.usesRoadTimes = true;
  const forecasts = new Map<string, number>();
  const byId = new Map(orders.map(row => [row.order.id, row]));
  for (const row of orders) {
    const forecast = minute(row.estimatedReadyAt);
    if (row.order.status !== "ready" && Number.isFinite(forecast)) forecasts.set(row.order.id, forecast);
  }
  if(input.settings.planning?.enabled) {
    for(const row of orders) {
      const when=localTime(Date.parse(orderWindow(row.order).slotStartsAt),input.store.timeZone);
      const day=serviceDay(input.settings,when.date);
      const defaults = input.settings.planning.staffing;
      const cooks = day && defaults ? staffingFor(defaults,day,mealAt(when.time,defaults.split),when.time).cooks : day?.cooks;
      if(!day || !cooks || row.work.some(work=>day.unavailable.includes(work.departmentId))) row.risk="late";
    }
  }
  const runs: OperationalRun[] = [];
  let deliveryDelay = 0;
  for (const schedule of schedules) {
    if (!validSchedule(input,schedule,forecasts)) {
      for (const stop of schedule.batches.flat()) byId.get(stop.order.id)!.risk="route_unavailable";
      continue;
    }
    for (const batch of evaluateBatches(schedule, input.store, forecasts)) {
      const orderIds = batch.stops.map(stop => stop.order.id);
      if (orderIds.some(orderId => awaitingCapacity(byId.get(orderId)!))) continue;
      for (const [orderId, delay] of batch.late) {
        byId.get(orderId)!.risk = "late";
        deliveryDelay += delay;
      }
      const departureAt = dateTime(batch.departure);
      if (!departureAt) continue;
      const id = createHash("sha256").update(JSON.stringify([schedule.id, orderIds])).digest("hex").slice(0, 24);
      runs.push({ id, riderId: schedule.id, riderName: schedule.name, orderIds, departureAt,
        estimated: batch.estimated, ...(batch.usesRoadTimes ? { usesRoadTimes: true } : {}),
        ...(input.riders.some(rider => rider.id === schedule.id && (rider.activeOrderIds.length > 0 || rider.returningFrom)) ? { riderBusy: true } : {})
      });
    }
  }
  runs.sort((a, b) => a.departureAt.localeCompare(b.departureAt) || a.riderId.localeCompare(b.riderId));
  const kitchenDelay = orders.reduce((sum, row) => {
    if (row.order.cart.mode !== "pickup" || !row.estimatedReadyAt || !row.targetAt) return sum;
    return sum + Math.max(0, minute(row.estimatedReadyAt) - minute(row.targetAt));
  }, 0);
  const score = [orders.filter(row => row.risk === "late").length, deliveryDelay + kitchenDelay];
  return { board: { orders, runs }, score, forecasts };
}

export function planOperationalBoard(input: OperationalPlanningInput): { orders: OperationalBoardOrder[]; runs: OperationalRun[] } {
  const deliveries = input.orders.flatMap(({ order }) => {
    if (order.status !== "accepted" && order.status !== "preparing" && order.status !== "ready") return [];
    const stop = toDeliveryStop(order);
    return stop ? [stop] : [];
  }).sort((a, b) => a.ends - b.ends || compareOrders(a.order, b.order, input.settings.precedence));
  const baseline = realizePlan(input, buildSchedules(input, deliveries));
  const held = new Map<string, number>();
  for (const row of baseline.board.orders) {
    if (row.order.cart.mode === "delivery" && awaitingCapacity(row)) held.set(row.order.id, minute(row.targetAt));
  }
  const eligible = deliveries.filter(stop => !held.has(stop.order.id));
  const targets = new Map([...held].filter(([, target]) => Number.isFinite(target)));
  const initial = held.size ? realizePlan(input, buildSchedules(input, eligible), targets) : baseline;
  if (initial.score[0] === 0 || !initial.forecasts.size) return initial.board;
  // A second pass considers real kitchen availability when the initial routes would run late.
  const revised = realizePlan(input, buildSchedules(input, eligible, initial.forecasts), targets);
  return compareCost(revised.score, initial.score) < 0 ? revised.board : initial.board;
}
