import { describe, expect, it } from "vitest";

import { planOperationalRiderRoute, planRiderRoute, type Coordinates, type RouteStop } from "@/features/rider-path";

type OperationalStop = RouteStop & { slotStartsAt?: string; slotEndsAt?: string };

const now = Date.parse("2026-12-08T19:00:00+01:00");
const time = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
const point = (kilometersEast: number): Coordinates => ({ latitude: 0, longitude: kilometersEast / 111.195 });
const ids = (stops: readonly RouteStop[]) => stops.map(({ orderId }) => orderId);

function stop(orderId: string, kilometersEast: number, changes: Partial<OperationalStop> = {}): OperationalStop {
  return {
    orderId,
    storeId: "roma",
    status: "ready",
    issue: null,
    address: point(kilometersEast),
    storeLocation: point(0),
    ...changes,
  };
}

function window(starts: number, ends: number) {
  return { slotStartsAt: time(starts), slotEndsAt: time(ends) };
}

describe("operational rider route public contract", () => {
  it("prioritizes the promised window over distance and returns legs in the suggested order", () => {
    const near = Object.freeze(stop("near", 1, window(0, 60)));
    const urgent = Object.freeze(stop("urgent", 3, window(0, 16)));
    const stops = Object.freeze([near, urgent]);

    const route = planOperationalRiderRoute(stops, point(0), now);

    expect(route.deliveries).toEqual([urgent, near]);
    expect(route.paths).toHaveLength(1);
    expect(route.paths[0]?.legs.map(({ orderId, to }) => ({ orderId, to }))).toEqual([
      { orderId: "urgent", to: urgent.address },
      { orderId: "near", to: near.address },
    ]);
    expect(route.totalDistanceKm).toBeCloseTo(5);
  });

  it("accounts for waiting before a promised window opens", () => {
    const nearLater = stop("near-later", 1, window(45, 70));
    const farOpen = stop("far-open", 3, window(0, 30));

    expect(ids(planOperationalRiderRoute([nearLater, farOpen], point(0), now).deliveries)).toEqual([
      "far-open", "near-later",
    ]);
  });

  it("reduces total late minutes before distance when every window has already closed", () => {
    const expired = window(-60, -10);
    const stops = [stop("west", -1.5, expired), stop("east-far", 3, expired), stop("east-near", 1, expired), stop("east-middle", 2, expired)];

    const route = planOperationalRiderRoute(stops, point(0), now);

    expect(ids(route.deliveries)).toEqual(["east-near", "east-middle", "east-far", "west"]);
    expect(route.totalDistanceKm).toBeGreaterThan(planRiderRoute(stops, point(0)).totalDistanceKm);
  });

  it("uses the distance route when no calculable ready stop has a complete valid window", () => {
    const stops = [
      stop("near", -1, { slotStartsAt: time(20) }),
      stop("far", 3, { slotEndsAt: time(5) }),
      stop("west", -10, { slotStartsAt: "indecipherable", slotEndsAt: time(5) }),
      stop("missing-address", 0, { ...window(0, 5), address: null }),
      stop("underway", 0, { ...window(30, 60), status: "out_for_delivery" }),
    ];

    expect(planOperationalRiderRoute(stops, point(0), now)).toEqual(planRiderRoute(stops, point(0)));
  });

  it("keeps legacy, incomplete and invalid windows eligible alongside a complete window", () => {
    const stops = [
      stop("complete", 5, window(0, 180)),
      stop("legacy", 1),
      stop("start-only", 1.5, { slotStartsAt: time(120) }),
      stop("invalid-end", 2, { slotStartsAt: time(120), slotEndsAt: "indecipherable" }),
      stop("reversed", 2.5, window(120, 110)),
      stop("empty", 3, window(120, 120)),
      stop("end-only", 3.5, { slotEndsAt: time(-60) }),
    ];

    const route = planOperationalRiderRoute(stops, point(0), now);

    expect(ids(route.deliveries)).toEqual([
      "legacy", "start-only", "invalid-end", "reversed", "empty", "end-only", "complete",
    ]);
    expect(route.totalDistanceKm).toBeCloseTo(5);
  });

  it("locks the underway prefix and groups paths by store when GPS is absent", () => {
    const stops = [
      stop("rome-ready", 3, window(0, 180)),
      stop("milan-ready", 19, { ...window(0, 180), storeId: "milano", storeLocation: point(18) }),
      stop("rome-first", 2, { status: "out_for_delivery" }),
      stop("rome-unlocated", 0, { address: null }),
      stop("rome-second", 1, { status: "out_for_delivery" }),
      stop("rome-issue", 0.1, { status: "out_for_delivery", issue: { note: "Cliente assente" } }),
    ];

    const route = planOperationalRiderRoute(stops, null, now);

    expect(route.paths.map(path => path.origin)).toEqual([point(0), point(18)]);
    expect(route.paths.map(path => path.legs.map(leg => leg.orderId))).toEqual([
      ["rome-first", "rome-second", "rome-ready"], ["milan-ready"],
    ]);
    expect(ids(route.deliveries)).toEqual(ids(planRiderRoute(stops, null).deliveries));
    expect(route.totalDistanceKm).toBeCloseTo(6);
  });
});
