import { describe, expect, it } from "vitest";

import { distanceKm } from "@/features/rider-path";
import { bustoCenter, coordinates, initialSimulation, simulate, timeWindow } from "@/features/rider-path-tester/simulation";

type Simulation = ReturnType<typeof initialSimulation>;

const sessionStart = 19 * 60;
const sessionSlots = [
  { starts: sessionStart, ends: sessionStart + 23, capacity: 24 },
  { starts: sessionStart + 23, ends: sessionStart + 55, capacity: 24 },
  { starts: sessionStart + 55, ends: 20 * 60 + 30, capacity: 24 },
  { starts: 21 * 60, ends: 21 * 60 + 30, capacity: 24 },
];
const firstSessionSlot = sessionSlots.slice(0, 1);

function stop(simulation: Simulation, id: string) {
  const found = simulation.scenario.stops.find((item) => item.id === id);
  if (!found) throw new Error(`Missing stop ${id}`);
  return found;
}

function windowFor(simulation: Simulation, id: string) {
  return timeWindow(stop(simulation, id), simulation.scenario.slotMinutes);
}

function addSimulatedOrders(example: Simulation, count: number) {
  let simulation = simulate(example, { type: "change", patch: { speed: "" }, message: "Velocità" });
  const orders = Array.from({ length: count }, () => {
    const previousIds = new Set(simulation.scenario.stops.map(({ id }) => id));
    simulation = simulate(simulation, { type: "add-simulated-order", slots: sessionSlots });
    const added = simulation.scenario.stops.filter(({ id }) => !previousIds.has(id));
    expect(added).toHaveLength(1);
    return added[0];
  });
  return { simulation, orders };
}

function destinationsFor(orders: ReturnType<typeof addSimulatedOrders>["orders"]) {
  return orders.map((order) => {
    const destination = coordinates(order.point);
    if (!destination) throw new Error(`Missing coordinates for stop ${order.id}`);
    return destination;
  });
}

describe("rider tester timeslots", () => {
  it("starts with 30-minute slots and gives new stops the slot containing the current time", () => {
    const example = initialSimulation();
    expect(example.scenario.slotMinutes).toBe(30);
    expect(stop(example, "A").slots).toEqual({ start: 19 * 60, count: 1 });
    expect(stop(example, "B").slots).toEqual({ start: 19 * 60 + 30, count: 1 });

    const withStop = simulate(example, { type: "add" });
    expect(stop(withStop, "C").slots).toEqual({ start: 19 * 60, count: 1 });
    expect(windowFor(withStop, "C")).toEqual({ starts: 19 * 60, ends: 19 * 60 + 30 });
  });

  it("preserves a simulated order's configured window until the operator changes it on the manual grid", () => {
    const example = initialSimulation();
    const resized = simulate(example, { type: "resize-slots", minutes: 10 });
    const added = simulate(resized, { type: "add-simulated-order", slots: firstSessionSlot });
    const configuredWindow = { starts: sessionStart, ends: sessionStart + 23 };
    expect(stop(added, "C").state).toBe("pending");
    expect(windowFor(added, "C")).toEqual(configuredWindow);
    expect(added.scenario.stops.slice(0, -1)).toEqual(resized.scenario.stops);

    const changedGrid = simulate(added, { type: "resize-slots", minutes: 15 });
    expect(windowFor(changedGrid, "C")).toEqual(configuredWindow);
    const changedWindow = simulate(changedGrid, {
      type: "select-slots", id: "C", first: sessionStart + 15, last: sessionStart + 15,
    });
    expect(windowFor(changedWindow, "C")).toEqual({ starts: sessionStart + 15, ends: sessionStart + 30 });
    expect(stop(changedWindow, "C").point).toEqual(stop(added, "C").point);
  });

  it("distributes 16 distinct destinations within one kilometer of central Busto Arsizio and replays them on reset", () => {
    const example = initialSimulation();
    const { simulation, orders } = addSimulatedOrders(example, 16);
    const destinations = destinationsFor(orders);
    const distinctDestinations = new Set(destinations.map(({ latitude, longitude }) => `${latitude},${longitude}`));
    expect(distinctDestinations.size).toBe(16);

    const distances = destinations.map((destination) => distanceKm(bustoCenter, destination));
    expect(Math.max(...distances)).toBeLessThanOrEqual(1);
    expect(Math.min(...distances)).toBeLessThanOrEqual(0.4);
    expect(Math.max(...distances)).toBeGreaterThan(0.7);

    const reset = simulate(simulation, { type: "reset" });
    expect(reset).toEqual(example);
    expect(destinationsFor(addSimulatedOrders(reset, 16).orders)).toEqual(destinations);
  });

  it("prefers the first available window but also samples later windows in the same session and replays on reset", () => {
    const { simulation, orders } = addSimulatedOrders(initialSimulation(), 16);
    const windows = orders.map(({ id }) => windowFor(simulation, id));
    const activeWindows = sessionSlots.slice(0, 3).map(({ starts, ends }) => ({ starts, ends }));
    for (const window of windows) expect(activeWindows).toContainEqual(window);

    const earliestCount = windows.filter((window) => window?.starts === sessionStart).length;
    expect(earliestCount).toBeGreaterThan(windows.length / 2);
    expect(earliestCount).toBeLessThan(windows.length);

    const reset = simulate(simulation, { type: "reset" });
    const replay = addSimulatedOrders(reset, 16);
    expect(replay.orders.map(({ id }) => windowFor(replay.simulation, id))).toEqual(windows);
  });

  it("skips full windows when existing stops overlap their capacity intervals", () => {
    const slots = sessionSlots.map((slot, index) => ({ ...slot, capacity: [1, 3, 1, 24][index] }));
    const added = simulate(initialSimulation(), { type: "add-simulated-order", slots });
    expect(windowFor(added, "C")).toEqual({ starts: sessionStart + 23, ends: sessionStart + 55 });
  });

  it("does not count a stop against a slot that begins when its window ends", () => {
    const slots = [
      { starts: sessionStart, ends: sessionStart + 30, capacity: 1 },
      { starts: sessionStart + 30, ends: sessionStart + 60, capacity: 2 },
    ];
    const added = simulate(initialSimulation(), { type: "add-simulated-order", slots });
    expect(windowFor(added, "C")).toEqual({ starts: sessionStart + 30, ends: sessionStart + 60 });
  });

  it("keeps completed stops in capacity and leaves the scenario and path intact until a stop is removed", () => {
    const example = simulate(initialSimulation(), { type: "stop", id: "A", patch: { state: "completed" } });
    const slots = sessionSlots.map((slot, index) => ({ ...slot, capacity: index < 3 ? 1 : slot.capacity }));
    const attempted = simulate(example, { type: "add-simulated-order", slots });
    expect(attempted.scenario).toEqual(example.scenario);
    expect(attempted.comparison).toEqual(example.comparison);
    expect(attempted.events).toHaveLength(example.events.length + 1);

    const removed = simulate(attempted, { type: "remove", id: "A" });
    const added = simulate(removed, { type: "add-simulated-order", slots });
    expect(windowFor(added, "C")).toEqual({ starts: sessionStart, ends: sessionStart + 23 });
  });

  it("requires a delivery calendar and uses the next session when the clock is between sessions", () => {
    const example = initialSimulation();
    const unavailable = simulate(example, { type: "add-simulated-order", slots: [] });
    expect(unavailable.scenario).toEqual(example.scenario);
    expect(unavailable.comparison).toEqual(example.comparison);

    const betweenSessions = simulate(example, { type: "change", patch: { now: 20 * 60 + 45 }, message: "Ora simulata" });
    const added = simulate(betweenSessions, { type: "add-simulated-order", slots: sessionSlots });
    expect(windowFor(added, "C")).toEqual({ starts: 21 * 60, ends: 21 * 60 + 30 });
  });

  it("keeps a generated stop's coordinates editable after another order is simulated", () => {
    const example = initialSimulation();
    const added = simulate(example, { type: "add-simulated-order", slots: sessionSlots });
    const point = stop(example, "A").point;
    expect(stop(added, "C").point).not.toEqual(point);

    const edited = simulate(added, { type: "stop", id: "C", patch: { point } });
    const next = simulate(edited, { type: "add-simulated-order", slots: sessionSlots });
    expect(stop(next, "C").point).toEqual(point);
  });

  it("retains the simulated order if the route parameters are temporarily invalid", () => {
    const invalid = simulate(initialSimulation(), { type: "change", patch: { speed: "" }, message: "Velocità" });
    const slots = [{ starts: sessionStart, ends: sessionStart + 30, capacity: 24 }];
    const added = simulate(invalid, { type: "add-simulated-order", slots });
    expect(added.comparison).toBeNull();
    expect(stop(added, "C").state).toBe("pending");
    expect(added.events.at(-1)?.message).toContain("Aggiunto ordine C");

    const corrected = simulate(added, { type: "change", patch: { speed: "30" }, message: "Velocità" });
    expect(corrected.comparison?.suggested.legs.some(leg => leg.kind === "pickup" && leg.ids.includes("C"))).toBe(true);
  });

  it("selects a single slot or the contiguous inclusive range between either order of endpoints", () => {
    const start = 19 * 60;
    const scenario = initialSimulation();
    const single = simulate(scenario, { type: "select-slots", id: "A", first: start + 60, last: start + 60 });
    expect(stop(single, "A").slots).toEqual({ start: start + 60, count: 1 });

    for (const [first, last] of [[start, start + 60], [start + 60, start]]) {
      const range = simulate(single, { type: "select-slots", id: "A", first, last });
      expect(stop(range, "A").slots).toEqual({ start, count: 3 });
      expect(windowFor(range, "A")).toEqual({ starts: start, ends: start + 90 });
      expect(stop(range, "B").slots).toEqual(stop(scenario, "B").slots);
    }
  });

  it("preserves exact windows when the slot duration changes and recalculates a changed selection", () => {
    const example = initialSimulation();
    const smaller = simulate(example, { type: "resize-slots", minutes: 15 });
    expect(smaller.scenario.slotMinutes).toBe(15);
    expect(stop(smaller, "A").slots).toEqual({ start: 19 * 60, count: 2 });
    expect(windowFor(smaller, "A")).toEqual(windowFor(example, "A"));
    expect(windowFor(smaller, "B")).toEqual(windowFor(example, "B"));

    const tomorrowWindow = 24 * 60;
    const changed = simulate(smaller, { type: "select-slots", id: "A", first: tomorrowWindow, last: tomorrowWindow });
    const delivery = changed.comparison?.suggested.legs.find((leg) => leg.ids.includes("A"));
    expect(delivery?.time).toBeGreaterThanOrEqual(tomorrowWindow);
    expect(changed.events).not.toEqual(smaller.events);
  });

  it.each(["onboard", "underway"] as const)("withholds a pending pickup when resizing clears an incompatible %s window", (state) => {
    const withAboard = simulate(initialSimulation(), { type: "stop", id: "A", patch: { state } });
    const withPending = simulate(withAboard, { type: "stop", id: "B", patch: { state: "pending" } });
    const pendingStart = 19 * 60 + 30;
    const ready = simulate(withPending, { type: "select-slots", id: "B", first: pendingStart, last: pendingStart + 60 });
    expect(ready.comparison?.suggested.legs.some((leg) => leg.ids.includes("B"))).toBe(true);

    const resized = simulate(ready, { type: "resize-slots", minutes: 45 });
    expect(resized.scenario.slotMinutes).toBe(45);
    expect(stop(resized, "A").slots).toBeNull();
    expect(windowFor(resized, "A")).toBeNull();
    expect(stop(resized, "B").slots).toEqual({ start: pendingStart, count: 2 });
    expect(windowFor(resized, "B")).toEqual(windowFor(ready, "B"));
    expect(resized.comparison?.suggested.legs.some((leg) => leg.ids.includes("B")) ?? false).toBe(false);
    expect(resized.events).not.toEqual(ready.events);
  });

  it("uses one grid anchored at the first midnight, including slots crossing into the second day", () => {
    const midnight = 24 * 60;
    const duration = 50;
    const resized = simulate(initialSimulation(), { type: "resize-slots", minutes: duration });
    const late = simulate(resized, { type: "change", patch: { now: midnight + 2 }, message: "Ora simulata" });
    const added = simulate(late, { type: "add" });
    expect(stop(added, "C").slots).toEqual({ start: 1400, count: 1 });
    expect(windowFor(added, "C")).toEqual({ starts: 1400, ends: 1450 });

    const acrossMidnight = simulate(added, { type: "select-slots", id: "C", first: 1450, last: 1400 });
    expect(stop(acrossMidnight, "C").slots).toEqual({ start: 1400, count: 2 });
    expect(windowFor(acrossMidnight, "C")).toEqual({ starts: 1400, ends: 1500 });
  });

  it("accepts the duration limits and rejects invalid durations or off-grid selections", () => {
    const example = initialSimulation();
    for (const minutes of [1, 120]) {
      expect(simulate(example, { type: "resize-slots", minutes }).scenario.slotMinutes).toBe(minutes);
    }
    for (const minutes of [0, -1, 121, 30.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(simulate(example, { type: "resize-slots", minutes }).scenario).toEqual(example.scenario);
    }

    const start = 19 * 60;
    for (const [first, last] of [[start + 1, start + 30], [start, start + 29], [start, Number.NaN]]) {
      const changed = simulate(example, { type: "select-slots", id: "A", first, last });
      expect(changed.scenario).toEqual(example.scenario);
    }
  });
});
