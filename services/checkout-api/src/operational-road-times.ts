import type { DeliveryVehicle } from "@pizzaos/domain";
import { validCoordinates, type Coordinates } from "@pizzaos/routing";
import type { OperationalPlanningInput, OperationalRoadTime } from "./operational-planning";

type RoadInput = Pick<OperationalPlanningInput, "store" | "orders" | "riders" | "settings">;
type RoadProfile = "DRIVE" | "BICYCLE";

const matrixUrl = "https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix";
const maximumPoints = 25;
const roadProfile = (vehicle: DeliveryVehicle): RoadProfile => vehicle === "bike" ? "BICYCLE" : "DRIVE";
const pointKey = ({ latitude, longitude }: Coordinates): string => `${latitude}:${longitude}`;
const pairKey = (from: Coordinates, to: Coordinates, profile: RoadProfile): string =>
  `${profile}|${pointKey(from)}|${pointKey(to)}`;

function pathPoints(input: RoadInput): Coordinates[] {
  const relevantOrders = input.orders.filter(({ order }) => order.cart.mode === "delivery"
    && ["accepted", "preparing", "ready", "out_for_delivery"].includes(order.status));
  relevantOrders.sort((a, b) => {
    const first = a.order.fulfillmentWindow ?? a.order.quote;
    const second = b.order.fulfillmentWindow ?? b.order.quote;
    return Date.parse(first.slotEndsAt ?? first.slotStartsAt) - Date.parse(second.slotEndsAt ?? second.slotStartsAt)
      || a.order.id.localeCompare(b.order.id);
  });
  const points = [input.store, ...input.riders.map(rider => rider.origin), ...relevantOrders.map(row => row.order.cart.address)];
  const identified = new Map<string, Coordinates>();
  for (const point of points) {
    if (!point || !validCoordinates(point)) continue;
    const key = pointKey(point);
    if (!identified.has(key)) identified.set(key, { latitude: point.latitude, longitude: point.longitude });
    if (identified.size === maximumPoints) break;
  }
  return [...identified.values()];
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null;
}

function readPair(element: unknown, points: readonly Coordinates[]): { from: Coordinates; to: Coordinates; minutes: number } | null {
  if (!isRecord(element) || element.condition !== "ROUTE_EXISTS" || typeof element.duration !== "string"
    || !/^[0-9]+(?:\.[0-9]+)?s$/.test(element.duration)) return null;
  const from = typeof element.originIndex === "number" ? points[element.originIndex] : undefined;
  const to = typeof element.destinationIndex === "number" ? points[element.destinationIndex] : undefined;
  const minutes = Number(element.duration.slice(0, -1)) / 60;
  return from && to && Number.isFinite(minutes) ? { from, to, minutes } : null;
}

export function createOperationalRoadTimes(
  key: string, request: typeof fetch = globalThis.fetch
): (input: RoadInput) => Promise<OperationalRoadTime> {
  const inFlight = new Map<string, Promise<OperationalRoadTime>>();
  return input => {
    const points = pathPoints(input);
    const relevantRiders = new Set(input.riders.map(rider => rider.id));
    const profiles = [...new Set(input.settings.riders.filter(rider => relevantRiders.has(rider.riderId))
      .map(rider => roadProfile(rider.vehicle)))].sort();
    const cacheKey = JSON.stringify([points, profiles]);
    const pending = inFlight.get(cacheKey);
    if (pending) return pending;

    const lookup = (async (): Promise<OperationalRoadTime> => {
      const pairs = new Map<string, number>();
      if (key && points.length > 1) {
        const waypoints = points.map(latLng => ({ waypoint: { location: { latLng } } }));
        await Promise.all(profiles.map(async profile => {
          try {
            const response = await request(matrixUrl, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": key,
                "X-Goog-FieldMask": "originIndex,destinationIndex,duration,condition"
              },
              body: JSON.stringify({
                origins: waypoints, destinations: waypoints, travelMode: profile,
                ...(profile === "DRIVE" ? { routingPreference: "TRAFFIC_AWARE" } : {})
              }),
              signal: AbortSignal.timeout(2500),
              cache: "no-store"
            });
            if (!response.ok) return;
            const elements: unknown = await response.json();
            if (!Array.isArray(elements)) return;
            for (const element of elements as unknown[]) {
              const pair = readPair(element, points);
              if (pair) pairs.set(pairKey(pair.from, pair.to, profile), pair.minutes);
            }
          } catch {
            // The planner marks each leg without a road duration as estimated.
          }
        }));
      }
      return (from, to, vehicle) => pairs.get(pairKey(from, to, roadProfile(vehicle)));
    })().finally(() => inFlight.delete(cacheKey));
    inFlight.set(cacheKey, lookup);
    return lookup;
  };
}
