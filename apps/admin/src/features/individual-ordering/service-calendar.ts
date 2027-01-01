import { emptyServiceDay, serviceHours, type ServiceCalendar, type ServiceDay, type WeeklyOrderSchedule } from "@pizzaos/domain";

export function blankCalendar(): ServiceCalendar {
  return {
    week: Array.from({ length: 7 }, emptyServiceDay),
    exceptions: {},
    ovens: [],
    interval: 0,
    deliveryLead: 0,
    reserve: 0,
    age: 0,
  };
}

/** Removing ovens also removes references from dated exceptions, never from the saved baseline. */
export function patchSchedule(schedule: WeeklyOrderSchedule, patch: Partial<ServiceCalendar>): WeeklyOrderSchedule {
  const cal = schedule.services ?? blankCalendar();
  const services = { ...cal, ...patch };
  if (patch.ovens) {
    const ids = new Set(patch.ovens.map((o) => o.id));
    const prune = (day: ServiceDay) =>
      day.changes
        ? { ...day, changes: day.changes.map((c) => ({ ...c, ovens: c.ovens.filter((o) => ids.has(o.id)) })) }
        : day;
    services.week = services.week.map(prune);
    services.exceptions = Object.fromEntries(Object.entries(services.exceptions).map(([k, v]) => [k, prune(v)]));
  }
  return {
    revision: schedule.revision,
    services,
    days: services.week.map((day, i) => ({ weekday: i + 1, windows: serviceHours(day) })),
  };
}

function invalidRanges(ranges: readonly { from: number; until: number }[]) {
  return ranges.some((range, i) => range.from < 0 || range.until <= range.from ||
    ranges.some((other, j) => i !== j && range.from < other.until && other.from < range.until));
}

function incompleteDay(day: ServiceDay) {
  const changes = day.changes ?? [];
  return changes.some(change => change.ovens.some(oven => !oven.size || !oven.cycle)) ||
    [day.kitchen, day.pickup, day.delivery, changes].some(invalidRanges);
}

/** Partial edits may remain in the editor until all intervals and capacities are complete. */
export function hasIncompleteCalendar(services: ServiceCalendar | undefined): boolean {
  if (!services) return false;
  return services.interval < 5 || services.age < 1 ||
    services.ovens.some(oven => !oven.size || !oven.cycle) ||
    services.week.some(incompleteDay) || Object.values(services.exceptions).some(incompleteDay);
}
