import { mealHours, staffingFor, type MealStaffing, type PlanningDay, type WeeklyOrderSchedule, type PlanningShift, type ServiceInterval } from "@pizzaos/domain";

/**
 * Allocate real shifts first. A forecast is only a temporary resource in the
 * checkout simulation. Never expose it to dispatch, board or persistence.
 */
export function staffingShifts(
  named: PlanningShift[], intervals: (ServiceInterval & { riders: number })[],
  returning: ReadonlyMap<string | number,number> = new Map()
): PlanningShift[] {
  const result: PlanningShift[] = [];
  const previous = new Map<string, PlanningShift>();
  function extend(riderId: string, from: number, until: number) {
    const shift = previous.get(riderId);
    if (shift?.until === from) shift.until = until;
    else {
      const row = { riderId, from, until };
      result.push(row);
      previous.set(riderId, row);
    }
  }
  for (const interval of intervals) {
    const boundaries = [interval.from, ...new Set([...returning.values(), ...named.flatMap(s => [s.from, s.until])]
      .filter(time => time > interval.from && time < interval.until)), interval.until].sort((a,b) => a-b);
    for (let i = 1; i < boundaries.length; i++) {
      const from = boundaries[i-1]!, until = boundaries[i]!;
      // Each current run consumes a place until return, across shift and identity changes.
      const busy = [...returning.values()].filter(end => end > from).length;
      const available = Math.max(0, interval.riders - busy);
      const active = named.filter(s => s.from <= from && s.until >= until && (returning.get(s.riderId) ?? 0) <= from);
      for (const shift of active.slice(0, available)) extend(shift.riderId, from, until);
      for (let n = 0; n < available - active.length; n++) extend(forecastId(n), from, until);
    }
  }
  return result;
}

// Named shift identifiers are limited to 200 characters by the public contract.
export function forecastId(index: number) {
  return "forecast:".padEnd(201, "-") + index;
}


export function shiftsForDate(schedule: WeeklyOrderSchedule, date: string, day: PlanningDay, defaults: MealStaffing, returning: ReadonlyMap<string | number,number>) {
  const index = (new Date(date + "T12:00Z").getUTCDay()+6)%7;
  const intervals = (["lunch","dinner"] as const).flatMap(meal => {
    const { delivery } = mealHours(schedule,index,date,meal,defaults.split);
    const changes = day.meals?.[meal]?.bands?.flatMap(b => [b.from,b.until]) ?? [];
    return delivery.flatMap(({from,until}) => {
      const points = [from,...new Set(changes.filter(t => t>from && t<until)),until].sort((a,b) => a-b);
      return points.slice(1).map((end,i) => ({
        from:points[i]!, until:end, riders:staffingFor(defaults,day,meal,points[i]).riders
      }));
    });
  });
  return staffingShifts(day.shifts, intervals, returning);
}
