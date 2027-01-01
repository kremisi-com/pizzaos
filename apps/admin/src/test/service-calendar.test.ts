import { describe, expect, it } from "vitest";
import { serviceHours, type ServiceDay } from "@pizzaos/domain";
import { blankCalendar, hasIncompleteCalendar, patchSchedule } from "../features/individual-ordering/service-calendar";

describe("bozza calendario", () => {
  const ovens = ["a", "b"].map(id => ({ id, size: 2, cycle: 5 }));
  const day: ServiceDay = {
    kitchen: [{ from: 600, until: 720 }],
    pickup: [{ from: 615, until: 705 }],
    delivery: [],
    changes: [{ from: 630, until: 645, ovens: ovens.map(oven => ({ ...oven, active: true })) }]
  };
  const services = {
    ...blankCalendar(), interval: 15, age: 30, ovens,
    week: [day, ...blankCalendar().week.slice(1)],
    exceptions: { "2027-01-03": structuredClone(day) }
  };

  it("rimuove solo i riferimenti al forno cancellato senza mutare settimana o deroghe di origine", () => {
    const next = patchSchedule({ revision: 5, days: [], services }, { ovens: ovens.slice(1) });
    expect(next.revision).toBe(5);
    expect(next.days[0]).toEqual({ weekday: 1, windows: serviceHours(day) });
    for (const updated of [next.services?.week[0], next.services?.exceptions["2027-01-03"]]) {
      expect(updated?.changes?.[0]?.ovens).toEqual([{ ...ovens[1], active: true }]);
    }
    expect(day.changes?.[0]?.ovens).toHaveLength(2);
    expect(services.exceptions["2027-01-03"].changes?.[0]?.ovens).toHaveLength(2);
  });

  it("consente fasce contigue e blocca sovrapposizioni e deroghe incomplete prima dell'autosalvataggio", () => {
    const invalid = (from: number) => hasIncompleteCalendar({
      ...services, exceptions: { "2027-01-03": { ...day, pickup: [...day.pickup, { from, until: 720 }] } }
    });
    expect(invalid(705)).toBe(false);
    expect(invalid(704)).toBe(true);
    expect(invalid(-1)).toBe(true);
    expect(hasIncompleteCalendar({ ...services, week: [day], exceptions: {
      "2027-01-03": { ...day, changes: [{ from: 630, until: 645, ovens: [{ id: "a", size: 0, cycle: 5, active: true }] }] }
    } })).toBe(true);
  });
});
