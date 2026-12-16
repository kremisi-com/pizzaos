/** Local civil minutes, half-open. Empty arrays close that service. */
export interface ServiceInterval {
  from: number;
  until: number;
}
export interface OvenChange extends ServiceInterval {
  reserve?: number;
  ovens: { id: string; size: number; cycle: number; active: boolean }[];
}
export interface ServiceDay {
  changes?: OvenChange[];
  kitchen: ServiceInterval[];
  pickup: ServiceInterval[];
  delivery: ServiceInterval[];
}
export interface ServiceCalendar {
  week: ServiceDay[];
  exceptions: Record<string, ServiceDay>;
  ovens: { id: string; size: number; cycle: number }[];
  interval: number;
  deliveryLead: number;
  reserve: number;
  age: number;
}
export function emptyServiceDay(): ServiceDay {
  return { kitchen: [], pickup: [], delivery: [] };
}
export function calendarDay(calendar: ServiceCalendar, date: string) {
  return calendar.exceptions[date] ?? calendar.week[(new Date(date + "T12:00Z").getUTCDay() + 6) % 7]!;
}
export function ovensAt(calendar: ServiceCalendar, date: string, minute: number) {
  const change = calendarDay(calendar, date).changes?.find((v) => v.from <= minute && minute < v.until);
  return calendar.ovens.flatMap((oven) => {
    const override = change?.ovens.find((v) => v.id === oven.id);
    return override && !override.active ? [] : [override ?? oven];
  });
}
export function serviceHours(day: ServiceDay) {
  const ranges: { startMinute: number; endMinute: number; capacity: number }[] = [];
  for (const { from, until } of [...day.pickup, ...day.delivery].sort((a, b) => a.from - b.from)) {
    const last = ranges.at(-1);
    if (last && last.endMinute >= from) last.endMinute = Math.max(last.endMinute, until);
    else ranges.push({ startMinute: from, endMinute: until, capacity: 1 });
  }
  return ranges;
}
