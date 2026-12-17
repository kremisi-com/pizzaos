import {
  effectivePlanningDay, emptyPlanningDay, mealHours, staffingFor,
  type OperationalSetup, type PilotWeeklyForecastDay, type Meal
} from "@pizzaos/domain";

type Service = {
  date: string; meal: Meal; minutes: number; booked: number; expected: number; current: number;
};
export type Scenario = Service & { demand: number; equalHours: number; extra: number };

export function servicesForStaffing(days: PilotWeeklyForecastDay[], setup: OperationalSetup, today: string): Service[] {
  const { settings, orderSchedule } = setup;
  const staffing = settings.planning?.staffing;
  if (!orderSchedule || !settings.planning?.enabled || !staffing) return [];
  return days.flatMap(({ localDate, meal, deliveries }) => {
    const advance = (Date.parse(localDate) - Date.parse(today)) / 86_400_000;
    if (!(advance >= 1 && advance <= 7) || deliveries.expected === null) return [];
    const index = (new Date(localDate + "T12:00Z").getUTCDay() + 6) % 7;
    const day = effectivePlanningDay(settings.week?.[index] ?? emptyPlanningDay(), settings.exceptions?.[localDate]);
    const windows = mealHours(orderSchedule, index, localDate, meal, staffing.split).delivery;
    if (!windows.length || day.meals?.[meal]?.bands?.length ||
      day.shifts.some(shift => windows.some(w => shift.from < w.until && shift.until > w.from))) return [];
    const minutes = windows.reduce((sum, w) => sum + w.until - w.from, 0);
    return [{
      date: localDate, meal, minutes, expected: deliveries.expected, booked: deliveries.booked,
      current: staffingFor(staffing, day, meal).riders
    }];
  });
}

export function staffingScenarios(services: Service[], minutesPerDelivery: number): Scenario[] {
  const rows = services.map(value => ({
    ...value, demand: Math.ceil(value.expected * minutesPerDelivery), equalHours: value.current, extra: value.current
  }));
  // Transfer only whole shifts of equal duration and never create a deficit for the donor.
  for (const recipient of [...rows].sort((a, b) => (b.demand - b.current * b.minutes) - (a.demand - a.current * a.minutes))) {
    while (recipient.equalHours < 40 && recipient.equalHours * recipient.minutes < recipient.demand) {
      const donor = rows.find(row => row.minutes === recipient.minutes && row.equalHours > 0 &&
        (row.equalHours - 1) * row.minutes >= row.demand);
      if (!donor) break;
      donor.equalHours--;
      recipient.equalHours++;
    }
    recipient.extra = Math.max(recipient.current, Math.min(40, Math.ceil(recipient.demand / recipient.minutes)));
  }
  return rows;
}

export function scenarioTotals(rows: Scenario[], riders: number[]) {
  let total = 0, demand = 0, covered = 0;
  rows.forEach((row, i) => {
    const available = riders[i] * row.minutes;
    total += available;
    demand += row.demand;
    covered += Math.min(available, row.demand);
  });
  return { hours: total / 60, coverage: demand ? covered / demand : null };
}