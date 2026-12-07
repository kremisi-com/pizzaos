import { describe, expect, it } from "vitest";
import { planRiderRoute, validCoordinates } from "@/features/rider-path";
import type { Coordinates, RouteStop } from "@/features/rider-path";

const point = (longitude: number, latitude = 0): Coordinates => ({ latitude, longitude });
const stop = (orderId: string, longitude: number, changes: Partial<RouteStop> = {}): RouteStop => ({
  orderId,
  storeId: "roma",
  status: "ready",
  issue: null,
  address: point(longitude),
  storeLocation: point(0.004),
  ...changes
});

const ids = (stops: readonly RouteStop[]) => stops.map(({ orderId }) => orderId);

describe("rider route public contract", () => {
  it("accepts finite coordinates through the geographic boundaries, including zero", () => {
    for (const valid of [point(0), point(-180, -90), point(180, 90)]) {
      expect(validCoordinates(valid)).toBe(true);
    }
    for (const invalid of [null, undefined, point(NaN), point(0, Infinity), point(-181), point(181), point(0, -91), point(0, 91)]) {
      expect(validCoordinates(invalid)).toBe(false);
    }
  });

  it("minimizes the total open route and leaves the input order and stop data intact", () => {
    const a = Object.freeze({ ...stop("A", -0.001), slot: "19:00" });
    const b = Object.freeze({ ...stop("B", 0.003), slot: "21:00" });
    const c = Object.freeze({ ...stop("C", -0.01), slot: "20:00" });
    const origin = Object.freeze(point(0));
    const stops = Object.freeze([a, b, c]);
    const originalStops = structuredClone(stops);

    expect(ids(planRiderRoute([a, b], origin).deliveries)).toEqual(["A", "B"]);
    const route = planRiderRoute(stops, origin);

    expect(route.deliveries).toEqual([b, a, c]);
    expect(stops).toEqual(originalStops);
    expect(route.paths).toHaveLength(1);
    const [path] = route.paths;
    expect(path?.origin).toEqual(origin);
    expect(path?.legs.map(({ orderId, to }) => ({ orderId, to }))).toEqual([
      { orderId: "B", to: b.address }, { orderId: "A", to: a.address }, { orderId: "C", to: c.address }
    ]);
    expect(path?.legs.map(leg => leg.distanceKm)).toEqual([expect.closeTo(0.334, 2), expect.closeTo(0.445, 2), expect.closeTo(1.001, 2)]);
    expect(route.totalDistanceKm).toBeCloseTo(1.779, 2);
    expect(route.totalDistanceKm).toBeCloseTo(path?.legs.reduce((total, leg) => total + leg.distanceKm, 0) ?? NaN, 10);
  });

  it("preserves progression order and routes the ready stops from the last usable in-progress stop", () => {
    const route = planRiderRoute([
      stop("A", -0.001),
      stop("issue-first", 0.02, { status: "out_for_delivery", issue: { note: "Cliente assente" } }),
      stop("first", -0.003, { status: "out_for_delivery" }),
      stop("B", 0.003),
      stop("invalid-ready", Infinity),
      stop("last-usable", 0.005, { status: "out_for_delivery" }),
      stop("invalid-in-progress", NaN, { status: "out_for_delivery" }),
      stop("issue-last", -0.03, { issue: { note: "Indirizzo errato" } })
    ], point(0));

    expect(ids(route.deliveries)).toEqual([
      "first", "last-usable", "invalid-in-progress", "B", "A", "invalid-ready", "issue-first", "issue-last"
    ]);
    expect(route.paths.flatMap(path => path.legs.map(leg => leg.orderId))).toEqual(["first", "last-usable", "B", "A"]);
  });

  it("uses each store origin and retains first appearance and input order for ties", () => {
    const stops = [
      stop("B", 0.003),
      stop("D", 0.375, { storeId: "milano", storeLocation: point(0.25) }),
      stop("A", -0.001),
      stop("C", 0.125, { storeId: "milano", storeLocation: point(0.25) })
    ];
    const route = planRiderRoute(stops, null);

    expect(ids(route.deliveries)).toEqual(["B", "A", "D", "C"]);
    expect(route.paths.map(path => path.origin)).toEqual([point(0.004), point(0.25)]);
    expect(route.paths.map(path => path.legs.map(leg => leg.orderId))).toEqual([["B", "A"], ["D", "C"]]);

    const fromDevice = planRiderRoute(stops, point(0));
    expect(ids(fromDevice.deliveries)).toEqual(["A", "B", "C", "D"]);
    expect(fromDevice.paths.map(path => path.origin)).toEqual([point(0)]);

    const noOrigin = planRiderRoute([
      stop("B", 0.003, { storeLocation: null }),
      stop("A", -0.001, { storeLocation: null })
    ], null);
    expect(ids(noOrigin.deliveries)).toEqual(["B", "A"]);
    expect(noOrigin.totalDistanceKm).toBe(0);
  });

  it("finds the minimum for 14 ready stops even when the nearest first step leads away from the shorter route", () => {
    const negative = Array.from({ length: 13 }, (_, index) => stop(`N${index + 1}`, -(index + 1) / 1000));
    const positive = stop("P", 0.003);
    const route = planRiderRoute([...negative, positive], point(0));

    expect(ids(route.deliveries)).toEqual(["P", ...ids(negative)]);
    expect(route.totalDistanceKm).toBeCloseTo(2.113, 2);
  });

  it("includes every stop and a finite distance for a longer single-store route", () => {
    const stops = Array.from({ length: 32 }, (_, index) => stop(`${index}`, 0.001 * (index - 10)));
    const route = planRiderRoute(stops, point(0));

    expect(ids(route.deliveries).sort()).toEqual(ids(stops).sort());
    expect(route.paths.flatMap(path => path.legs.map(leg => leg.orderId))).toEqual(ids(route.deliveries));
    expect(Number.isFinite(route.totalDistanceKm)).toBe(true);
    expect(route.totalDistanceKm).toBeGreaterThan(0);
  });
});
