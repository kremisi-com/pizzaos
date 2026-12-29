import { OrderingError } from "../ordering-service";

export function marketingLocalDate(instant: string, timeZone: string): string {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) throw new OrderingError("invalid_input", "Data non valida.");
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
}
export const validMarketingTime = (time: unknown): time is string => typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
const calendarInstants = new Map<string, number | null>();

/** Ordinary scheduler latency inside the configured minute is admitted. */
export function marketingAdmissionAt(instant: string, timeZone: string, time: string): string {
  return nextMarketingAt(new Date(Math.floor(Date.parse(instant) / 60000) * 60000).toISOString(), timeZone, time);
}

/** Local wall-clock schedule. DST gaps use the first valid minute; folds the first occurrence. */
export function nextMarketingAt(instant: string, timeZone: string, time: string, nextDay = false): string {
  if (!validMarketingTime(time) || !Number.isFinite(Date.parse(instant))) throw new OrderingError("invalid_input", "Orario non valido.");
  const date = marketingLocalDate(instant, timeZone);
  for (let offset = nextDay ? 1 : 0; offset < 4; offset++) {
    const targetDate = new Date(Date.parse(`${date}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
    const first = marketingAtLocalDate(targetDate, timeZone, time);
    if (first && Date.parse(first) >= Date.parse(instant)) return first;
  }
  throw new OrderingError("invalid_input", "Impossibile programmare l'orario locale.");
}

export function marketingAtLocalDate(date: string, timeZone: string, time: string): string | null {
  const target = `${date}T${time}`;
  const cacheKey = `${timeZone}|${target}`;
  let first = calendarInstants.get(cacheKey);
  if (first === undefined) {
    first = null;
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    const start = Date.parse(`${date}T00:00:00Z`) - 14 * 3600000;
    for (let value = start; value < start + 52 * 3600000; value += 60000) {
      const parts = formatter.formatToParts(new Date(value));
      const part = (key: string) => parts.find(item => item.type === key)?.value ?? "";
      const local = `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
      if (local >= target && local.slice(0, 10) === date) { first = value; break; }
    }
    if (calendarInstants.size >= 256) calendarInstants.delete(calendarInstants.keys().next().value!);
    calendarInstants.set(cacheKey, first);
  }
  return first === null ? null : new Date(first).toISOString();
}
/** Same calendar anniversary as PostgreSQL + interval '12 months' in UTC. */
export function withinProfilingPeriod(completedAt: string, now: Date): boolean {
  const end = new Date(completedAt);
  if (!Number.isFinite(end.getTime()) || end > now) return false;
  const month = end.getUTCMonth();
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  if (end.getUTCMonth() !== month) end.setUTCDate(0);
  return now < end;
}
