import { planRiderRoute, type Coordinates, type RiderRoute, type RouteStop } from "@pizzaos/routing";
import { compareTimedRoutes, riderTimingDefaults, type TimedOrder } from "@pizzaos/routing";

interface OperationalStop extends RouteStop {
  slotStartsAt?: string;
  slotEndsAt?: string;
}

function timedStop(stop: OperationalStop & { address: Coordinates }, state: TimedOrder["state"], now: number): TimedOrder {
  const starts = Date.parse(stop.slotStartsAt ?? "") / 60_000;
  const ends = Date.parse(stop.slotEndsAt ?? "") / 60_000;
  const hasWindow = Number.isFinite(starts) && Number.isFinite(ends) && ends > starts;
  return {
    id: stop.orderId,
    point: stop.address,
    state,
    starts: hasWindow ? starts : now,
    ends: hasWindow ? ends : Infinity
  };
}

export function planOperationalRiderRoute<T extends OperationalStop>(
  stops: readonly T[], position: Coordinates | null, timestamp: number
): RiderRoute<T> {
  const now = timestamp / 60_000;
  return planRiderRoute(stops, position, (ready, underway, origin) => {
    if (ready.length < 2 || !Number.isFinite(now)) return undefined;
    const timedReady = ready.map(stop => timedStop(stop, "onboard", now));
    if (timedReady.every(order => order.ends === Infinity)) return undefined;

    const orders = [...underway.map(stop => timedStop(stop, "underway", now)), ...timedReady];
    const { suggested } = compareTimedRoutes({ now, origin, store: origin, orders, ...riderTimingDefaults });
    const readyById = new Map(ready.map(stop => [stop.orderId, stop]));
    return suggested.legs.flatMap(leg => {
      const stop = readyById.get(leg.ids[0]!);
      return stop ? [stop] : [];
    });
  });
}
