import { describe, expect, it } from "vitest";

import { compareTimedRoutes, type TimedInput, type TimedOrder, type TimedRoute } from "@/features/rider-path-tester/timed-route";

const start = 19 * 60 + 15;

function point(kilometersEast: number) {
  return { latitude: 0, longitude: kilometersEast / 111.195 };
}

function order(
  id: string,
  kilometersEast: number,
  state: TimedOrder["state"],
  ends = 21 * 60,
  starts = start,
): TimedOrder {
  return { id, point: point(kilometersEast), state, starts, ends };
}

function scenario(orders: TimedInput["orders"], options: Partial<Omit<TimedInput, "orders">> = {}): TimedInput {
  return {
    origin: point(0),
    store: point(0),
    now: start,
    speedKmH: 60,
    deliveryMinutes: 3,
    pickupMinutes: 4,
    ...options,
    orders,
  };
}

function delivery(route: TimedRoute | null, id: string) {
  const leg = route?.legs.find((item) => item.kind === "delivery" && item.ids.includes(id));
  if (!leg) throw new Error(`Missing delivery for order ${id}`);
  return leg;
}

describe("timed rider tester route comparison", () => {
  it("waits for the window to open and includes the wait and handling in later timings", () => {
    const result = compareTimedRoutes(scenario([
      order("A", 2.5, "underway", 19 * 60 + 45, 19 * 60 + 30),
      order("B", 3.5, "onboard", 19 * 60 + 35),
    ], { speedKmH: 15 }));

    const first = delivery(result.baseline, "A");
    const second = delivery(result.baseline, "B");
    expect(first.distanceKm).toBeCloseTo(2.5);
    expect(first.arrival).toBeCloseTo(19 * 60 + 25);
    expect(first.time).toBe(19 * 60 + 30);
    expect(first.waitMinutes).toBeCloseTo(2);
    expect(first.lateMinutes).toBe(0);
    expect(second.arrival).toBeCloseTo(19 * 60 + 34);
    expect(second.time).toBeCloseTo(19 * 60 + 37);
    expect(second.lateMinutes).toBeCloseTo(2);
    expect(result.baseline.finish).toBe(second.time);
    expect(result.baseline.distanceKm).toBeCloseTo(3.5);
    expect(result.suggested).toEqual(result.baseline);
    expect(result.rejected).toBeNull();
    expect(result.conflicts).toEqual([]);
  });

  it("keeps underway deliveries at the start in their existing order through midnight", () => {
    const midnight = 24 * 60;
    const result = compareTimedRoutes(scenario([
      order("A", 0, "onboard", midnight + 30),
      order("B", 5, "underway", midnight + 30),
      order("C", 1, "underway", midnight + 30),
      order("D", 2, "pending", midnight + 30),
    ], { now: midnight - 2 }));

    for (const route of [result.baseline, result.suggested]) {
      expect(route.legs.slice(0, 2).map(({ kind, ids }) => ({ kind, ids }))).toEqual([
        { kind: "delivery", ids: ["B"] },
        { kind: "delivery", ids: ["C"] },
      ]);
      expect(delivery(route, "B").time).toBeCloseTo(midnight + 6);
      expect(delivery(route, "C").time).toBeCloseTo(midnight + 13);
      expect(delivery(route, "C").lateMinutes).toBe(0);
    }
  });

  it("moves a single pickup for two orders after an onboard stop when an earlier return would delay it", () => {
    const input = scenario([
      order("A", 1, "underway"),
      order("B", 2, "onboard", start + 10),
      order("C", 3, "pending", start + 23),
      order("D", 4, "pending", start + 30),
    ]);

    const { baseline, suggested, rejected, conflicts } = compareTimedRoutes(input);
    expect(baseline.legs.map(({ ids }) => ids)).toEqual([["A"], ["B"]]);
    expect(suggested.legs.slice(0, 2)).toEqual(baseline.legs);
    expect(suggested.legs.map(({ kind }) => kind)).toEqual(["delivery", "delivery", "pickup", "delivery", "delivery"]);
    const pickup = suggested.legs[2];
    expect([...pickup.ids].sort()).toEqual(["C", "D"]);
    expect(pickup.point).toEqual(input.store);
    expect(pickup.distanceKm).toBeCloseTo(2);
    expect(pickup.time - pickup.arrival).toBeCloseTo(input.pickupMinutes);
    expect(delivery(suggested, "B").time).toBeCloseTo(start + 8);
    expect(delivery(suggested, "C").lateMinutes).toBe(0);
    expect(delivery(suggested, "D").lateMinutes).toBe(0);
    expect(rejected).toBeNull();
    expect(conflicts).toEqual([]);
  });

  it("protects an onboard order already running late even when dropping it later would shorten the route", () => {
    const { baseline, suggested } = compareTimedRoutes(scenario([
      order("A", 1, "underway"),
      order("B", 6, "onboard", start + 11),
      order("C", 0.5, "pending", start + 40),
    ]));

    expect(delivery(baseline, "B").lateMinutes).toBeCloseTo(1);
    expect(delivery(suggested, "B")).toEqual(delivery(baseline, "B"));
    expect(suggested.legs.map(({ kind, ids }) => ({ kind, ids }))).toEqual([
      { kind: "delivery", ids: ["A"] },
      { kind: "delivery", ids: ["B"] },
      { kind: "pickup", ids: ["C"] },
      { kind: "delivery", ids: ["C"] },
    ]);
    expect(delivery(suggested, "C").lateMinutes).toBe(0);
  });

  it("keeps the baseline and explains the affected onboard deadline when a punctual pickup would cause a conflict", () => {
    const deadline = start + 14;
    const { baseline, suggested, rejected, conflicts } = compareTimedRoutes(scenario([
      order("A", 1, "underway"),
      order("B", 6, "onboard", deadline),
      order("C", 0.5, "pending", start + 13),
    ]));

    const original = delivery(baseline, "B");
    const proposed = delivery(rejected, "B");
    expect(suggested).toEqual(baseline);
    expect(original.time).toBeLessThan(deadline);
    expect(proposed.time).toBeGreaterThan(deadline);
    expect(delivery(rejected, "C").lateMinutes).toBe(0);
    expect(conflicts).toEqual([{ id: "B", baselineTime: original.time, proposedTime: proposed.time, deadline }]);
  });

  it("can suggest a safe late delivery when every pickup would miss the new order's deadline", () => {
    const { suggested, rejected, conflicts } = compareTimedRoutes(scenario([
      order("A", 1, "underway"),
      order("B", 6, "onboard", start + 14),
      order("C", 0.5, "pending", start + 5),
    ]));

    expect(delivery(suggested, "B").lateMinutes).toBe(0);
    expect(delivery(suggested, "C").lateMinutes).toBeGreaterThan(0);
    expect(rejected).toBeNull();
    expect(conflicts).toEqual([]);
  });

  it("prioritizes punctual delivery of the new order before comparing travel distances", () => {
    const aboard = [order("A", 1, "underway"), order("B", 8, "onboard")];
    const options = { store: point(7) };
    const punctual = compareTimedRoutes(scenario([...aboard, order("C", -2, "pending", start + 28)], options));
    const wider = compareTimedRoutes(scenario([...aboard, order("C", -2, "pending", start + 40)], options));

    expect(delivery(punctual.suggested, "C").lateMinutes).toBe(0);
    expect(delivery(wider.suggested, "C").lateMinutes).toBe(0);
    expect(punctual.suggested.distanceKm).toBeCloseTo(26);
    expect(wider.suggested.distanceKm).toBeCloseTo(18);
  });

  it("returns the same route every time for equally punctual and equally distant choices", () => {
    const input = scenario([
      order("C", 1, "pending"),
      order("A", 1, "pending"),
      order("B", 1, "pending"),
    ]);
    const equivalent = scenario(input.orders.map((item) => ({ ...item, point: { ...item.point } })));

    const first = compareTimedRoutes(input);
    expect(first.suggested.legs.filter(({ kind }) => kind === "pickup")).toHaveLength(1);
    expect(first.suggested.legs.flatMap(({ kind, ids }) => kind === "delivery" ? ids : []).sort()).toEqual(["A", "B", "C"]);
    expect(input).toEqual(equivalent);
    expect(compareTimedRoutes(input)).toEqual(first);
    expect(compareTimedRoutes(equivalent)).toEqual(first);
  });
});
