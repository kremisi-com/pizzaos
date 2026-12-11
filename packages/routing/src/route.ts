export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface RouteStop {
  orderId: string;
  storeId: string;
  status: "ready" | "out_for_delivery";
  issue: unknown;
  address: Coordinates | null;
  storeLocation: Coordinates | null;
}

export interface RouteLeg {
  orderId: string;
  to: Coordinates;
  distanceKm: number;
}

export interface RoutePath {
  origin: Coordinates;
  legs: RouteLeg[];
}

export interface RiderRoute<T extends RouteStop> {
  deliveries: T[];
  paths: RoutePath[];
  totalDistanceKm: number;
}

type Located<T extends RouteStop> = T & { address: Coordinates };
type ReadyOrder<T extends RouteStop> = (
  ready: Located<T>[], underway: Located<T>[], origin: Coordinates
) => Located<T>[] | undefined;

export function validCoordinates(value: Coordinates | null | undefined): value is Coordinates {
  return value != null && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90
    && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180;
}

function located<T extends RouteStop>(stop: T): stop is Located<T> {
  return validCoordinates(stop.address);
}

const radians = Math.PI / 180;
const toleranceKm = 1e-9;
const exactLimit = 14;
const maxImprovementPasses = 8;

export function distanceKm(from: Coordinates, to: Coordinates): number {
  const lat = (to.latitude - from.latitude) * radians / 2;
  const lon = (to.longitude - from.longitude) * radians / 2;
  const h = Math.sin(lat) ** 2 + Math.cos(from.latitude * radians) * Math.cos(to.latitude * radians) * Math.sin(lon) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

function exactOrder(initial: number[], between: number[][]): number[] {
  const size = initial.length;
  const all = (1 << size) - 1;
  const memo = new Float64Array((all + 1) * size).fill(-1);
  function remainingCost(previous: number, mask: number): number {
    if (!mask) return 0;
    const key = mask * size + previous;
    const known = memo[key]!;
    if (known >= 0) return known;
    let best = Infinity;
    for (let choices = mask; choices; choices &= choices - 1) {
      const bit = choices & -choices;
      const next = 31 - Math.clz32(bit);
      best = Math.min(best, between[previous]![next]! + remainingCost(next, mask ^ bit));
    }
    memo[key] = best;
    return best;
  }

  const order: number[] = [];
  let mask = all;
  let distances = initial;
  while (mask) {
    let best = Infinity;
    let chosen = 0;
    let chosenBit = 0;
    // Visit candidates in input order, including for indistinguishable distances.
    for (let choices = mask; choices; choices &= choices - 1) {
      const bit = choices & -choices;
      const next = 31 - Math.clz32(bit);
      const cost = distances[next]! + remainingCost(next, mask ^ bit);
      if (cost >= best - toleranceKm) continue;
      best = cost;
      chosen = next;
      chosenBit = bit;
    }
    order.push(chosen);
    mask ^= chosenBit;
    distances = between[chosen]!;
  }
  return order;
}

function approximateOrder(initial: number[], between: number[][]): number[] {
  const remaining = new Set(initial.keys());
  const order: number[] = [];
  let distances = initial;
  while (remaining.size) {
    let next = -1;
    let best = Infinity;
    for (const candidate of remaining) {
      const cost = distances[candidate]!;
      if (cost >= best - toleranceKm) continue;
      next = candidate;
      best = cost;
    }
    remaining.delete(next);
    order.push(next);
    distances = between[next]!;
  }

  // Reverse a segment when it shortens the open route. Only its boundary edges change.
  for (let pass = 0; pass < maxImprovementPasses; pass++) {
    let improvement = toleranceKm;
    let start = 0;
    let end = 0;
    for (let left = 0; left < order.length - 1; left++) {
      const entry = left === 0 ? initial : between[order[left - 1]!]!;
      const first = order[left]!;
      for (let right = left + 1; right < order.length; right++) {
        const last = order[right]!;
        const after = order[right + 1];
        const saving = entry[first]! - entry[last]!
          + (after === undefined ? 0 : between[last]![after]! - between[first]![after]!);
        if (saving <= improvement) continue;
        improvement = saving;
        start = left;
        end = right;
      }
    }
    if (start === end) break;
    order.splice(start, end - start + 1, ...order.slice(start, end + 1).reverse());
  }
  return order;
}

function optimize<T extends RouteStop>(stops: Located<T>[], origin: Coordinates): Located<T>[] {
  if (stops.length < 2) return stops;
  const points = stops.map(stop => stop.address);
  const initial = points.map(point => distanceKm(origin, point));
  const between = points.map((from, index) => points.map((to, other) => index === other ? 0 : distanceKm(from, to)));
  const order = stops.length <= exactLimit ? exactOrder(initial, between) : approximateOrder(initial, between);
  return order.map(index => stops[index]!);
}

export function planRiderRoute<T extends RouteStop>(
  stops: readonly T[], position: Coordinates | null, orderReady?: ReadyOrder<T>
): RiderRoute<T> {
  const blocked = stops.filter(stop => stop.issue != null);
  const open = stops.filter(stop => stop.issue == null);
  const underway = open.filter(stop => stop.status === "out_for_delivery");
  const paths: RoutePath[] = [];
  const scheduled: T[] = [];
  const unlocated: T[] = [];
  const groups = new Map<string, T[]>();
  const gps = validCoordinates(position) ? position : null;
  for (const stop of open) {
    const key = gps ? "" : stop.storeId;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(stop);
  }
  for (const group of groups.values()) {
    const origin = gps ?? group.find(stop => validCoordinates(stop.storeLocation))?.storeLocation;
    const pending = group.filter(stop => stop.status === "ready");
    const valid = pending.filter(located);
    unlocated.push(...pending.filter(stop => !located(stop)));
    if (!origin) {
      scheduled.push(...valid);
      continue;
    }
    const prefix = group.filter(stop => stop.status === "out_for_delivery").filter(located);
    const ordered = orderReady?.(valid, prefix, origin) ?? optimize(valid, prefix.at(-1)?.address ?? origin);
    scheduled.push(...ordered);
    let from = origin;
    const legs = [...prefix, ...ordered].map(({ orderId, address }) => {
      const leg = { orderId, to: address, distanceKm: distanceKm(from, address) };
      from = address;
      return leg;
    });
    if (legs.length) paths.push({ origin, legs });
  }
  return {
    deliveries: [...underway, ...scheduled, ...unlocated, ...blocked],
    paths,
    totalDistanceKm: paths.reduce((total, path) => total + path.legs.reduce((sum, leg) => sum + leg.distanceKm, 0), 0)
  };
}
