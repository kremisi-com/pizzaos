import type { WeeklyOrderSchedule } from "./individual-ordering";
import type { Meal, PlanningDay, Staffing } from "./operational-board";
import type { ServiceInterval } from "./service-calendar";

export function mealAt(minute: number, split: number): Meal {
  return minute < split ? "lunch" : "dinner";
}

/** Restrict the profile's published service hours to one meal. Monday is index 0. */
export function mealHours(schedule: WeeklyOrderSchedule, index: number, date: string, meal: Meal, split: number) {
  const calendar = schedule.services;
  const day = calendar?.exceptions[date] ?? calendar?.week[index];
  const windows = schedule.days.find(row => row.weekday === index + 1)?.windows.map(row =>
    ({ from: row.startMinute, until: row.endMinute })) ?? [];
  function clip(rows: ServiceInterval[]) {
    const result: ServiceInterval[] = [];
    for (const row of [...rows].sort((a,b) => a.from - b.from)) {
      const from = Math.max(row.from, meal === "lunch" ? 0 : split);
      const until = Math.min(row.until, meal === "lunch" ? split : 1440);
      if (from >= until) continue;
      const previous = result.at(-1);
      if (previous && previous.until >= from) previous.until = Math.max(until, previous.until);
      else result.push({ from, until });
    }
    return result;
  }
  return {
    open: clip(day ? [...day.pickup, ...day.delivery] : windows),
    delivery: clip(day ? day.delivery : windows)
  };
}

export function staffingFor(defaults: Record<Meal, Staffing>, day: PlanningDay, meal: Meal, minute?: number): Staffing {
  const override = day.meals?.[meal];
  const band = minute === undefined ? undefined : override?.bands?.find(v => v.from <= minute && minute < v.until);
  return {
    cooks: band?.cooks ?? override?.cooks ?? defaults[meal].cooks,
    riders: band?.riders ?? override?.riders ?? defaults[meal].riders
  };
}

/** Date-specific meal changes are sparse, even if other fields use the full day exception. */
export function effectivePlanningDay(weekly: PlanningDay, exception?: PlanningDay): PlanningDay {
  if (!exception) return weekly;
  const base = exception.inheritWeek ? weekly : exception;
  if (!weekly.meals && !exception.meals) return base;
  return { ...base, meals: {
    lunch: { ...weekly.meals?.lunch, ...exception.meals?.lunch },
    dinner: { ...weekly.meals?.dinner, ...exception.meals?.dinner }
  }};
}
