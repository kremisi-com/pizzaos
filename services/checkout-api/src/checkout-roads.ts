import type { Pool } from "pg";
import { validCoordinates, type Coordinates } from "@pizzaos/routing";
import type { OperationalRoadTime } from "./operational-planning";
import type { IndividualCart } from "@pizzaos/domain";

export type CheckoutRoads = (store: Coordinates, address: Coordinates) => Promise<OperationalRoadTime | undefined>;
const same = (a: Coordinates, b: Coordinates) => a.latitude === b.latitude && a.longitude === b.longitude;
const waypoint = ({ latitude, longitude }: Coordinates) => ({
  waypoint: { location: { latLng: { latitude, longitude } } },
});
export function checkoutRoads(
  pool: Pick<Pool, "query">,
  key: string,
  limit = 500,
  request: typeof fetch = fetch,
): CheckoutRoads {
  return async (store, address) => {
    if (!key || !Number.isSafeInteger(limit) || limit < 2 || !validCoordinates(store) || !validCoordinates(address))
      return;
    try {
      // The quota is shared by all instances. Count attempts, including timeouts.
      const admission = await pool.query(
        `INSERT INTO checkout_route_usage (day,elements)
        VALUES ((now() AT TIME ZONE 'Europe/Rome')::date,2)
        ON CONFLICT(day) DO UPDATE SET elements=checkout_route_usage.elements+2
        WHERE checkout_route_usage.elements <= $1-2 RETURNING elements`,
        [limit],
      );
      if (!admission.rowCount) return;
      const signal = AbortSignal.timeout(1800);
      const leg = async (from: Coordinates, to: Coordinates) => {
        try {
          const res = await request("https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix", {
            method: "POST",
            cache: "no-store",
            signal,
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": key,
              "X-Goog-FieldMask": "condition,duration",
            },
            body: JSON.stringify({
              origins: [waypoint(from)],
              destinations: [waypoint(to)],
              travelMode: "DRIVE",
              routingPreference: "TRAFFIC_AWARE",
            }),
          });
          if (!res.ok) return;
          const values: unknown = await res.json();
          if (!Array.isArray(values) || values.length !== 1) return;
          const row: unknown = values[0];
          if (
            !row ||
            typeof row !== "object" ||
            !("condition" in row) ||
            row.condition !== "ROUTE_EXISTS" ||
            !("duration" in row) ||
            typeof row.duration !== "string" ||
            !/^\d+(?:\.\d+)?s$/.test(row.duration)
          )
            return;
          const minutes = Number(row.duration.slice(0, -1)) / 60;
          if (Number.isFinite(minutes) && minutes > 0) return minutes;
        } catch {
          return;
        }
      };
      const [out, back] = await Promise.all([leg(store, address), leg(address, store)]);
      return (from, to, vehicle) =>
        vehicle === "bike"
          ? undefined
          : same(from, store) && same(to, address)
            ? out
            : same(from, address) && same(to, store)
              ? back
              : undefined;
    } catch {
      return;
    }
  };
}
export type PrepareRoads = (cart: IndividualCart) => Promise<OperationalRoadTime | undefined>;
