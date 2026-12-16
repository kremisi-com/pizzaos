import { effectivePlanningDay, type OperationalSettings, type IndividualQuote } from "@pizzaos/domain";
type Lines = IndividualQuote["lines"];
const formatters = new Map<string, Intl.DateTimeFormat>();
export function localTime(at: number, zone = "Europe/Rome") {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
    formatters.set(zone, formatter);
  }
  const text = formatter.format(at);
  return { date: text.slice(0, 10), time: Number(text.slice(-5, -3)) * 60 + Number(text.slice(-2)) };
}
export function serviceDay(settings: OperationalSettings, date: string) {
  const weekly = settings.week?.[(new Date(date + "T12:00Z").getUTCDay() + 6) % 7];
  return weekly ? effectivePlanningDay(weekly, settings.exceptions?.[date]) : settings.exceptions?.[date];
}
export function units(lines: Lines) {
  return lines.flatMap((line) =>
    line.composition?.mealSteps?.length
      ? line.composition.mealSteps.map((item) => ({ oven:line.ovenProductIds?.includes(item.productId), id: item.productId, n: line.quantity * (item.quantity ?? 1) }))
      : [{ oven:line.ovenProductIds?.includes(line.productId),id: line.productId, n: line.quantity }]
  );
}
export function loadSize(lines: Lines) {
  return units(lines).reduce((sum, item) => sum + item.n, 0);
}
