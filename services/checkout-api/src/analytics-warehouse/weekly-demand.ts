import { mealAt, type PilotDemandEstimate, type PilotWeeklyForecastDay } from "@pizzaos/domain";

type Meal = PilotWeeklyForecastDay["meal"];
type Method = NonNullable<PilotDemandEstimate["method"]>;
type Counts = { orders: number; pickups: number; deliveries: number; pizzas: number | null;
  ovenUnits: number | null; departments: Record<string, number> | null };
export interface DemandBucket {
  date: string; minute: number; mode: "delivery" | "pickup"; orders: number; pizzas: number | null;
  source: "native" | "xmenu"; ovenUnits: number | null; departments: Record<string, number> | null;
  estimated: number;
}
export interface MealDemand extends Counts {
  known: { pizzas: number; ovenUnits: number; departments: Record<string, number> };
  date: string; meal: Meal; source: DemandBucket["source"]; estimated: number;
}
export function offset(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Source precedence is per service. Never add native and imported quantities together. */
export function collectDemand(rows: DemandBucket[], split: number): MealDemand[] {
  const native = new Set(rows.filter(row => row.source === "native").map(row => row.date + mealAt(row.minute, split)));
  const meals = new Map<string, MealDemand>();
  for (const row of rows) {
    const meal = mealAt(row.minute, split);
    const key = row.date + meal;
    if (row.source === "xmenu" && native.has(key)) continue;
    const total: MealDemand = meals.get(key) ?? { date: row.date, meal, source: row.source, orders: 0,
      pickups: 0, deliveries: 0, pizzas: 0, ovenUnits: 0, departments: {}, estimated: 0,
      known: { pizzas: 0, ovenUnits: 0, departments: {} } };
    total.orders += row.orders;
    total[row.mode === "pickup" ? "pickups" : "deliveries"] += row.orders;
    total.estimated += row.estimated;
    for (const metric of ["pizzas", "ovenUnits"] as const) {
      total.known[metric] += row[metric] ?? 0;
      total[metric] = total[metric] === null || row[metric] === null ? null : total.known[metric];
    }
    if (!row.departments) total.departments = null;
    else for (const [id, quantity] of Object.entries(row.departments)) {
      if (!id.startsWith("department:")) continue;
      total.known.departments[id] = (total.known.departments[id] ?? 0) + quantity;
      if (total.departments) total.departments[id] = total.known.departments[id];
    }
    meals.set(key, total);
  }
  return [...meals.values()].sort((a, b) => a.date.localeCompare(b.date) || a.meal.localeCompare(b.meal));
}

function predictions(values: number[]) {
  const last = values.slice(-4);
  const sorted = [...last].sort((a,b) => a-b);
  return { mean4: last.reduce((a,b) => a+b, 0) / 4, previous: last[3], median: (sorted[1] + sorted[2]) / 2 };
}
const methods: Method[] = ["mean4", "previous", "median"];
function estimate(series: {date: string; value: number}[], horizon: number, booked: number): PilotDemandEstimate {
  const result: PilotDemandEstimate = { expected: null, lower: null, upper: null, samples: series.length, booked,
    plus20: null, plus40: null, method: null, mae: null, previousMae: null, evaluated: 0 };
  if (series.length < 4) return result;
  const errors = { mean4: 0, previous: 0, median: 0 };
  // Replay the issue date at each origin. A still-open service is never training data.
  for (const target of series.slice(-8)) {
    const cutoff = offset(target.date, -horizon);
    const past = series.filter(point => point.date < cutoff);
    if (past.length < 4) continue;
    const predicted = predictions(past.map(point => point.value));
    for (const method of methods) errors[method] += Math.abs(predicted[method] - target.value);
    result.evaluated++;
  }
  const method = result.evaluated >= 4 ? methods.reduce((a,b) => errors[b] < errors[a] ? b : a) : "mean4";
  const values = series.map(point => point.value);
  const expected = Math.max(booked, Math.round(predictions(values)[method]));
  const mae = (sum: number) => result.evaluated ? Math.round(100 * sum / result.evaluated) / 100 : null;
  return { ...result, method, expected, lower: Math.max(booked, Math.min(...values)), upper: Math.max(expected, ...values),
    plus20: Math.ceil(expected * 12 / 10), plus40: Math.ceil(expected * 14 / 10),
    mae: mae(errors[method]), previousMae: mae(errors.previous) };
}

export function predictService(history: MealDemand[], input: Pick<PilotWeeklyForecastDay,
  "storeId" | "localDate" | "issuedAt" | "horizonDays" | "meal" | "capacity">,
  departments: {id: string; name: string}[]): PilotWeeklyForecastDay {
  const { localDate, horizonDays, meal, capacity } = input;
  const cutoff = offset(localDate, -horizonDays);
  const weekday = new Date(localDate).getUTCDay();
  const past = history.filter(day => day.meal === meal && day.date < cutoff && new Date(day.date).getUTCDay() === weekday)
    .sort((a,b) => a.date.localeCompare(b.date));
  const reserved = history.find(day => day.meal === meal && day.date === localDate && day.source === "native");
  function metric(get: (day: MealDemand) => number | null) {
    const series = past.flatMap(day => {
      const value = get(day);
      return value === null ? [] : [{ date: day.date, value }];
    });
    const booked = reserved ? get(reserved) : 0;
    if (reserved && booked === null) {
      const minimum = get({ ...reserved, ...reserved.known }) ?? 0;
      return { ...estimate(series, horizonDays, minimum), bookedIncomplete: true as const };
    }
    return estimate(series, horizonDays, booked ?? 0);
  }
  const orders = metric(day => day.orders);
  const ovenUnits = metric(day => day.ovenUnits);
  const counts = new Set(past.slice(-4).map(day => day.source));
  const risk = capacity === null ? "unknown" :
    (ovenUnits.expected ?? ovenUnits.booked) > capacity ? "high" :
    ovenUnits.bookedIncomplete || ovenUnits.plus40 === null ? "unknown" :
      Math.max(ovenUnits.plus40, ovenUnits.upper ?? 0) > capacity ? "watch" : "low";
  return { ...input, orders, ovenUnits, risk,
    source: orders.expected === null ? "insufficient" : counts.size > 1 ? "mixed" : past.at(-1)!.source,
    estimatedTimeOrders: past.slice(-4).reduce((sum, day) => sum + day.estimated, 0),
    pickups: metric(day => day.pickups), deliveries: metric(day => day.deliveries), pizzas: metric(day => day.pizzas),
    departments: departments.map(({id, name}) => ({ id, name, load: metric(day =>
      day.departments === null ? null : day.departments["department:" + id] ?? 0) })) };
}
