import { describe, expect, it } from "vitest";

import {
  benchmarkTimedRoutes,
  compareTimedRoutes,
  type TimedInput,
  type TimedRoute,
} from "@/features/rider-path-tester/timed-route";

const start = 19 * 60 + 15;

function point(kilometersEast: number) {
  return { latitude: 0, longitude: kilometersEast / 111.195 };
}

function order(
  id: string,
  kilometersEast: number,
  options: Partial<Pick<TimedInput["orders"][number], "state" | "starts" | "ends" | "receivedAt">> = {},
): TimedInput["orders"][number] {
  return { id, point: point(kilometersEast), state: "onboard", starts: start, ends: start + 60, ...options };
}

function scenario(orders: TimedInput["orders"]): TimedInput {
  return { orders, origin: point(0), store: point(0), now: start, speedKmH: 60, deliveryMinutes: 3, pickupMinutes: 4 };
}

function deliveryIds(route: TimedRoute) {
  return route.legs.flatMap(({ kind, ids }) => kind === "delivery" ? ids : []);
}

describe("timed rider routing benchmark", () => {
  it("returns the suggestion and the three reference sequences in display order", () => {
    const input = scenario([
      order("B", 2, { receivedAt: start - 20, ends: start + 50 }),
      order("C", 4, { receivedAt: start - 10, ends: start + 25 }),
      order("A", 6, { receivedAt: start - 30, ends: start + 40 }),
    ]);
    const original = structuredClone(input);
    const { suggested } = compareTimedRoutes(input);
    const rows = benchmarkTimedRoutes(input, suggested);

    expect(rows.map(({ method }) => method)).toEqual(["suggested", "arrival", "nearest", "deadline"]);
    expect(rows[0]?.route).toEqual(suggested);
    expect(rows.slice(1).map(({ route }) => deliveryIds(route))).toEqual([
      ["A", "B", "C"],
      ["B", "C", "A"],
      ["C", "A", "B"],
    ]);
    expect(input).toEqual(original);
  });

  it("breaks ties by input order and places missing receipt times after known times", () => {
    const input = scenario([
      order("Z", 6),
      order("B", 2, { receivedAt: start - 20 }),
      order("A", 2, { receivedAt: start - 20 }),
      order("M", 5),
      order("X", 2, { receivedAt: 0 }),
    ]);
    const rows = benchmarkTimedRoutes(input, compareTimedRoutes(input).suggested);

    expect(rows.slice(1).map(({ route }) => deliveryIds(route))).toEqual([
      ["X", "B", "A", "Z", "M"],
      ["B", "A", "X", "M", "Z"],
      ["Z", "B", "A", "M", "X"],
    ]);
  });

  it("chooses each nearest delivery from the previous stop", () => {
    const input = scenario([order("A", -2.5), order("B", 2), order("C", 3)]);
    const rows = benchmarkTimedRoutes(input, compareTimedRoutes(input).suggested);
    const nearest = rows.find(({ method }) => method === "nearest");

    expect(nearest && deliveryIds(nearest.route)).toEqual(["B", "C", "A"]);
  });

  it("preserves underway deliveries and the membership of the blocks around the pickup", () => {
    const input = scenario([
      order("C", 3, { state: "pending", receivedAt: start - 10, ends: start + 26 }),
      order("U", 1, { state: "underway", receivedAt: start - 1 }),
      order("D", 4, { state: "pending", receivedAt: start - 20, ends: start + 33 }),
      order("B", 2, { ends: start + 13 }),
      order("V", 1, { state: "underway", receivedAt: start - 30 }),
    ]);
    const { suggested } = compareTimedRoutes(input);
    const rows = benchmarkTimedRoutes(input, suggested);

    expect(rows).toHaveLength(4);
    for (const { route } of rows) {
      expect(route.legs.map(({ kind, ids }) => ({ kind, ids: [...ids].sort() })).slice(0, 4)).toEqual([
        { kind: "delivery", ids: ["U"] },
        { kind: "delivery", ids: ["V"] },
        { kind: "delivery", ids: ["B"] },
        { kind: "pickup", ids: ["C", "D"] },
      ]);
      expect(route.legs.filter(({ kind }) => kind === "pickup")).toHaveLength(1);
      expect(deliveryIds(route).slice(3).sort()).toEqual(["C", "D"]);
    }
    expect(deliveryIds(rows[1]!.route)).toEqual(["U", "V", "B", "D", "C"]);
  });

  it("estimates movement, pickup, delivery and waiting and sums late minutes without rounding", () => {
    const input = scenario([
      order("A", 2, { state: "pending", receivedAt: start - 30, starts: start + 15, ends: start + 20 }),
      order("B", 3.25, { state: "pending", receivedAt: start - 20, ends: start + 8 }),
      order("C", 5.5, { state: "pending", receivedAt: start - 10, ends: start + 19 }),
    ]);
    const { suggested } = compareTimedRoutes(input);
    const rows = benchmarkTimedRoutes(input, suggested);
    const arrival = rows.find(({ method }) => method === "arrival");
    expect(arrival).toBeDefined();
    const [pickup, first, second, third] = arrival!.route.legs;

    expect(pickup?.time).toBeCloseTo(start + 4);
    expect(first?.arrival).toBeCloseTo(start + 6);
    expect(first?.waitMinutes).toBeCloseTo(6);
    expect(first?.time).toBeCloseTo(start + 15);
    expect(second?.lateMinutes).toBeCloseTo(11.25);
    expect(third?.lateMinutes).toBeCloseTo(5.5);
    expect(arrival?.route.distanceKm).toBeCloseTo(5.5);
    expect(arrival?.route.finish).toBeCloseTo(start + 24.5);
    expect(arrival?.lateCount).toBe(2);
    expect(arrival?.lateMinutes).toBeCloseTo(16.75);
    for (const { route, lateCount, lateMinutes } of rows) {
      const lateDeliveries = route.legs.filter((leg) => leg.kind === "delivery" && leg.lateMinutes > 0);
      expect(lateCount).toBe(lateDeliveries.length);
      expect(lateMinutes).toBeCloseTo(lateDeliveries.reduce((total, leg) => total + leg.lateMinutes, 0));
    }
  });

  it("omits an order postponed for a conflict from every reference route", () => {
    const input = scenario([
      order("A", 1, { state: "underway" }),
      order("B", 6, { ends: start + 14 }),
      order("C", 0.5, { state: "pending", ends: start + 13 }),
    ]);
    const { suggested, conflicts } = compareTimedRoutes(input);
    expect(conflicts.map(({ id }) => id)).toEqual(["B"]);
    const rows = benchmarkTimedRoutes(input, suggested);

    expect(rows).toHaveLength(4);
    for (const { route } of rows) {
      expect(deliveryIds(route)).toEqual(["A", "B"]);
      expect(route.legs.some(({ kind }) => kind === "pickup")).toBe(false);
    }
  });

  it("returns no rows when there are no deliveries", () => {
    const input = scenario([]);
    expect(benchmarkTimedRoutes(input, compareTimedRoutes(input).suggested)).toEqual([]);
  });
});
