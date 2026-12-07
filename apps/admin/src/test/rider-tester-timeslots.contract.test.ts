import { describe, expect, it } from "vitest";

import { coordinates, initialSimulation, simulate, timeWindow } from "@/features/rider-path-tester/simulation";

type Simulation = ReturnType<typeof initialSimulation>;

function stop(simulation: Simulation, id: string) {
  const found = simulation.scenario.stops.find((item) => item.id === id);
  if (!found) throw new Error(`Missing stop ${id}`);
  return found;
}

function windowFor(simulation: Simulation, id: string) {
  return timeWindow(stop(simulation, id), simulation.scenario.slotMinutes);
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

  it("creates distinct simulated destinations in the current slot and restores their sequence on reset", () => {
    const example = initialSimulation();
    const resized = simulate(example, { type: "resize-slots", minutes: 10 });
    const first = simulate(resized, { type: "add-simulated-order" });
    const next = simulate(first, { type: "add-simulated-order" });
    const order = stop(first, "C");

    expect(order.state).toBe("pending");
    expect(coordinates(order.point)).not.toBeNull();
    expect(windowFor(first, "C")).toEqual({ starts: 19 * 60 + 10, ends: 19 * 60 + 20 });
    expect(stop(next, "D").point).not.toEqual(order.point);
    expect(next.scenario.stops.slice(0, -1)).toEqual(first.scenario.stops);

    const reset = simulate(next, { type: "reset" });
    expect(reset).toEqual(example);
    const addedAgain = simulate(reset, { type: "add-simulated-order" });
    expect(stop(addedAgain, "C").point).toEqual(order.point);
  });

  it("retains the simulated order if the route parameters are temporarily invalid", () => {
    const invalid = simulate(initialSimulation(), { type: "change", patch: { speed: "" }, message: "Velocità" });
    const added = simulate(invalid, { type: "add-simulated-order" });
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
