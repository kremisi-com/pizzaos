import { distanceKm, planRiderRoute, type Coordinates } from "./route";

export interface TimedOrder {
  id: string;
  point: Coordinates;
  starts: number;
  ends: number;
  state: "onboard" | "underway" | "pending";
  receivedAt?: number;
  /** Early pickup waits for every order collected at this stop. */
  pickupNotBefore?: number;
}

export interface TimedInput {
  origin: Coordinates;
  store: Coordinates;
  now: number;
  speedKmH: number;
  deliveryMinutes: number;
  pickupMinutes: number;
  travelMinutes?(from: Coordinates, to: Coordinates): number | undefined;
  orders: readonly TimedOrder[];
}

export const riderTimingDefaults = { speedKmH: 15, deliveryMinutes: 3, pickupMinutes: 4 } as const;

export interface TimedLeg {
  kind: "pickup" | "delivery";
  ids: string[];
  point: Coordinates;
  distanceKm: number;
  arrival: number;
  time: number;
  waitMinutes: number;
  lateMinutes: number;
}

export interface TimedRoute { legs: TimedLeg[]; distanceKm: number; finish: number }
export interface RouteConflict { id: string; baselineTime: number; proposedTime: number; deadline: number }
export interface TimedComparison {
  baseline: TimedRoute;
  suggested: TimedRoute;
  rejected: TimedRoute | null;
  conflicts: RouteConflict[];
}

const referenceMethods = ["arrival", "nearest", "deadline"] as const;
type ReferenceMethod = (typeof referenceMethods)[number];
export type BenchmarkMethod = "suggested" | ReferenceMethod;

export interface TimedBenchmarkRow {
  method: BenchmarkMethod;
  route: TimedRoute;
  lateCount: number;
  lateMinutes: number;
}

type Step = { kind: "delivery"; order: TimedOrder } | { kind: "pickup"; ids: string[]; notBefore?: number };
type Protected = Map<string, { time: number; deadline: number }>;

interface Candidate {
  steps: readonly Step[];
  route: TimedRoute;
  conflicts: RouteConflict[];
  harm: number;
  lateCount: number;
  lateTotal: number;
  pendingLateCount: number;
  pendingLateTotal: number;
  suppliedTravel: number;
}

const epsilon = 1e-7;
const exactLimit = 8;
const refinementBudget = 1024;
const deliver = (order: TimedOrder): Step => ({ kind: "delivery", order });

function evaluate(input: TimedInput, steps: readonly Step[], protectedOrders: Protected): Candidate {
  const legs: TimedLeg[] = [];
  const conflicts: RouteConflict[] = [];
  let time = input.now;
  let previous = input.origin;
  let totalDistance = 0;
  let lateCount = 0;
  let lateTotal = 0;
  let pendingLateCount = 0;
  let pendingLateTotal = 0;
  let harm = 0;
  let suppliedTravel = 0;
  for (const step of steps) {
    const pickup = step.kind === "pickup";
    const ids = pickup ? step.ids : [step.order.id];
    const point = pickup ? input.store : step.order.point;
    const distance = distanceKm(previous, point);
    const duration = input.travelMinutes?.(previous, point) ?? distance * 60 / input.speedKmH;
    if (input.travelMinutes) suppliedTravel += duration;
    const arrival = time + duration;
    const handoff = arrival + (pickup ? input.pickupMinutes : input.deliveryMinutes);
    time = pickup ? Math.max(arrival, step.notBefore ?? -Infinity) + input.pickupMinutes : Math.max(step.order.starts, handoff);
    const lateMinutes = !pickup && time - step.order.ends > epsilon ? time - step.order.ends : 0;
    const baseline = pickup ? undefined : protectedOrders.get(step.order.id);
    if (baseline && time - Math.max(baseline.time, baseline.deadline) > epsilon) {
      conflicts.push({ id: ids[0]!, baselineTime: baseline.time, proposedTime: time, deadline: baseline.deadline });
      harm += time - Math.max(baseline.time, baseline.deadline);
    }
    if (lateMinutes > 0) {
      lateCount++;
      lateTotal += lateMinutes;
      if (!pickup && step.order.state === "pending") {
        pendingLateCount++;
        pendingLateTotal += lateMinutes;
      }
    }
    legs.push({ kind: step.kind, ids, point, arrival, time, distanceKm: distance, lateMinutes, waitMinutes: time - handoff });
    totalDistance += distance;
    previous = point;
  }
  return { steps, route: { legs, distanceKm: totalDistance, finish: time }, conflicts, harm, lateCount, lateTotal, pendingLateCount, pendingLateTotal, suppliedTravel };
}

function better(candidate: Candidate, current: Candidate): boolean {
  const costs = [
    candidate.conflicts.length - current.conflicts.length,
    candidate.harm - current.harm,
    candidate.pendingLateCount - current.pendingLateCount,
    candidate.pendingLateTotal - current.pendingLateTotal,
    candidate.lateCount - current.lateCount,
    candidate.lateTotal - current.lateTotal,
    candidate.suppliedTravel - current.suppliedTravel,
    candidate.route.distanceKm - current.route.distanceKm
  ];
  return (costs.find(cost => Math.abs(cost) > epsilon) ?? 0) < 0;
}

function allows(step: Step, collected: boolean): boolean {
  return step.kind === "pickup" || collected || step.order.state !== "pending";
}

function permutations(prefix: Step[], rest: Step[], collect: (steps: Step[]) => void, collected = false): void {
  if (!rest.length) {
    collect(prefix);
    return;
  }
  rest.forEach((step, index) => {
    if (!allows(step, collected)) return;
    permutations([...prefix, step], rest.filter((_, offset) => offset !== index), collect, collected || step.kind === "pickup");
  });
}

function isFeasible(steps: Step[]): boolean {
  let collected = false;
  for (const step of steps) {
    if (!allows(step, collected)) return false;
    collected ||= step.kind === "pickup";
  }
  return true;
}

function select(input: TimedInput, prefix: Step[], rest: Step[], protectedOrders: Protected, seeds: Step[][]): {
  best: Candidate;
  punctualConflict: Candidate | null;
} {
  let best = evaluate(input, [...prefix, ...rest], protectedOrders);
  let punctualConflict: Candidate | null = best.conflicts.length && !best.pendingLateCount ? best : null;
  const tryRoute = (steps: Step[]) => {
    const candidate = evaluate(input, steps, protectedOrders);
    if (better(candidate, best)) best = candidate;
    if (candidate.conflicts.length && !candidate.pendingLateCount && (!punctualConflict || better(candidate, punctualConflict))) {
      punctualConflict = candidate;
    }
  };
  if (rest.length <= exactLimit) {
    permutations(prefix, rest, tryRoute);
    return { best, punctualConflict };
  }

  for (const seed of seeds) tryRoute(seed);
  let budget = refinementBudget;
  while (budget > 0) {
    const previous = best;
    for (let left = prefix.length; left < previous.steps.length - 1 && budget > 0; left++) {
      for (let right = left + 1; right < previous.steps.length && budget > 0; right++) {
        const steps = [...previous.steps];
        steps[left] = previous.steps[right]!;
        steps[right] = previous.steps[left]!;
        budget--;
        if (isFeasible(steps)) tryRoute(steps);
      }
    }
    if (best === previous) break;
  }
  return { best, punctualConflict };
}

export function compareTimedRoutes(input: TimedInput): TimedComparison {
  const underway = input.orders.filter(order => order.state === "underway");
  const onboard = input.orders.filter(order => order.state === "onboard");
  const pending = input.orders.filter(order => order.state === "pending");
  const prefix = underway.map(deliver);
  const baseSeeds: Step[][] = [];
  if (onboard.length > exactLimit) {
    const due = [...onboard].sort((a, b) => a.ends - b.ends);
    const geographic = planRiderRoute(onboard.map(order => ({
      orderId: order.id, storeId: "", status: "ready", issue: null, address: order.point, storeLocation: input.store, order
    })), underway.at(-1)?.point ?? input.origin);
    baseSeeds.push([...prefix, ...due.map(deliver)], [...prefix, ...geographic.deliveries.map(({ order }) => deliver(order))]);
  }
  const { best: baseline } = select(input, prefix, onboard.map(deliver), new Map(), baseSeeds);
  if (!pending.length) return { baseline: baseline.route, suggested: baseline.route, rejected: null, conflicts: [] };

  const protectedOrders: Protected = new Map(
    baseline.steps.map((step, index) => {
      if (step.kind !== "delivery") throw new Error("Il giro di base contiene un ritiro.");
      return [step.order.id, { time: baseline.route.legs[index]!.time, deadline: step.order.ends }];
    })
  );
  const pickup: Step = {
    kind: "pickup",
    ids: pending.map(order => order.id),
    notBefore: pending.reduce((latest, order) => Math.max(latest, order.pickupNotBefore ?? -Infinity), -Infinity)
  };
  const existing = baseline.steps.slice(prefix.length);
  const newStops = [...pending].sort((a, b) => a.ends - b.ends).map(deliver);
  const variants = existing.length + newStops.length + 1 > exactLimit
    ? Array.from({ length: existing.length + 1 }, (_, gap) =>
      [...prefix, ...existing.slice(0, gap), pickup, ...existing.slice(gap), ...newStops])
    : [];
  const { best, punctualConflict } = select(input, prefix, [pickup, ...existing, ...newStops], protectedOrders, variants);
  const rejected = best.pendingLateCount > 0 ? punctualConflict : null;
  if (rejected) {
    return { baseline: baseline.route, suggested: baseline.route, rejected: rejected.route, conflicts: rejected.conflicts };
  }
  return { baseline: baseline.route, suggested: best.route, rejected: null, conflicts: [] };
}

function orderBlock(
  orders: TimedOrder[],
  method: ReferenceMethod,
  origin: Coordinates,
  inputOrder: ReadonlyMap<string, number>
): TimedOrder[] {
  const byInput = (a: TimedOrder, b: TimedOrder) => inputOrder.get(a.id)! - inputOrder.get(b.id)!;
  if (method === "arrival") {
    return orders.sort((a, b) => (a.receivedAt ?? Infinity) - (b.receivedAt ?? Infinity) || byInput(a, b));
  }
  if (method === "deadline") return orders.sort((a, b) => a.ends - b.ends || byInput(a, b));

  const remaining = orders.sort(byInput);
  const ordered: TimedOrder[] = [];
  let position = origin;
  while (remaining.length) {
    let closest = 0;
    let shortest = Infinity;
    remaining.forEach((order, index) => {
      const distance = distanceKm(position, order.point);
      if (distance < shortest) {
        closest = index;
        shortest = distance;
      }
    });
    const [order] = remaining.splice(closest, 1);
    ordered.push(order!);
    position = order!.point;
  }
  return ordered;
}

export function benchmarkTimedRoutes(input: TimedInput, suggested: TimedRoute): TimedBenchmarkRow[] {
  if (!suggested.legs.some(leg => leg.kind === "delivery")) return [];
  const orders = new Map(input.orders.map(order => [order.id, order]));
  const inputOrder = new Map(input.orders.map((order, index) => [order.id, index]));

  function summarize(method: BenchmarkMethod, route: TimedRoute): TimedBenchmarkRow {
    const late = route.legs.filter(leg => leg.lateMinutes > 0);
    return { method, route, lateCount: late.length, lateMinutes: late.reduce((total, leg) => total + leg.lateMinutes, 0) };
  }

  return [summarize("suggested", suggested), ...referenceMethods.map(method => {
    const steps: Step[] = [];
    let block: TimedOrder[] = [];
    let origin = input.origin;
    const flush = () => {
      steps.push(...orderBlock(block, method, origin, inputOrder).map(deliver));
      block = [];
    };

    for (const leg of suggested.legs) {
      if (leg.kind === "pickup") {
        flush();
        steps.push({
          kind: "pickup",
          ids: leg.ids,
          notBefore: leg.ids.reduce((latest, id) => Math.max(latest, orders.get(id)?.pickupNotBefore ?? -Infinity), -Infinity)
        });
        origin = leg.point;
      } else {
        const order = orders.get(leg.ids[0]!)!;
        if (order.state === "underway") {
          flush();
          steps.push(deliver(order));
          origin = order.point;
        } else {
          block.push(order);
        }
      }
    }
    flush();
    return summarize(method, evaluate(input, steps, new Map()).route);
  })];
}
