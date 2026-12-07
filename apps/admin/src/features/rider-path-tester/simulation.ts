import { validCoordinates, type Coordinates } from "../rider-path";
import { compareTimedRoutes, type TimedComparison, type TimedOrder, type TimedRoute } from "./timed-route";

export type PointDraft = Record<keyof Coordinates, string>;
export type StopState = TimedOrder["state"] | "completed" | "issue";

export interface StopDraft {
  id: string;
  point: PointDraft;
  state: StopState;
  starts: string;
  ends: string;
  dayOffset: number;
}

interface Scenario {
  now: number;
  position: PointDraft;
  store: PointDraft;
  gps: boolean;
  speed: string;
  delivery: string;
  pickup: string;
  nextStop: number;
  stops: StopDraft[];
}

interface Event { id: number; time: number; message: string }

export interface Simulation {
  scenario: Scenario;
  comparison: TimedComparison | null;
  events: Event[];
}

export type SimulationAction =
  | { type: "change"; patch: Partial<Pick<Scenario, "now" | "position" | "store" | "gps" | "speed" | "delivery" | "pickup">>; message: string }
  | { type: "add" }
  | { type: "stop"; id: string; patch: Partial<Omit<StopDraft, "id">> }
  | { type: "remove"; id: string }
  | { type: "next" }
  | { type: "reset" };

export const stateLabels: Record<StopState, string> = {
  onboard: "A bordo",
  underway: "In consegna",
  pending: "Da ritirare",
  completed: "Consegnata",
  issue: "Problema segnalato"
};
export const bustoCenter: Coordinates = { latitude: 45.611828, longitude: 8.852122 };
const day = 1440;
const km = new Intl.NumberFormat("it-IT", { style: "unit", unit: "kilometer", maximumFractionDigits: 2 });
export const formatDistance = (distance: number) => km.format(distance);
export const roundMinutes = (minutes: number) => Math.ceil(minutes - 1e-7);

export function timeInput(minutes: number): string {
  const minute = roundMinutes(minutes) % day;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function formatTime(minutes: number): string {
  const days = Math.floor(roundMinutes(minutes) / day);
  return days ? `${timeInput(minutes)} (+${days} g)` : timeInput(minutes);
}

export function readTime(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours! * 60 + minutes!;
}

export function scenarioTime(current: number, clock: string): number | null {
  const minutes = readTime(clock);
  return minutes === null ? null : Math.floor(roundMinutes(current) / day) * day + minutes;
}

export function pointDraft({ latitude, longitude }: Coordinates): PointDraft {
  return { latitude: String(Number(latitude.toFixed(6))), longitude: String(Number(longitude.toFixed(6))) };
}

export function coordinates(point: PointDraft): Coordinates | null {
  const value = { latitude: Number(point.latitude), longitude: Number(point.longitude) };
  return point.latitude !== "" && point.longitude !== "" && validCoordinates(value) ? value : null;
}

export function timeWindow(stop: StopDraft): { starts: number; ends: number } | null {
  const starts = readTime(stop.starts);
  const end = readTime(stop.ends);
  if (starts === null || end === null) return null;
  const offset = stop.dayOffset * day;
  return { starts: offset + starts, ends: offset + end + (end < starts ? day : 0) };
}

export function nextStopId(index: number): string {
  const letter = String.fromCharCode(65 + index % 26);
  return index < 26 ? letter : `${letter}${Math.floor(index / 26)}`;
}

function duration(value: string): number | null {
  const number = Number(value);
  return value !== "" && Number.isFinite(number) && number >= 0 ? number : null;
}

function calculate(scenario: Scenario): TimedComparison | null {
  const store = coordinates(scenario.store);
  const origin = scenario.gps ? coordinates(scenario.position) : store;
  const speedKmH = duration(scenario.speed);
  const deliveryMinutes = duration(scenario.delivery);
  const pickupMinutes = duration(scenario.pickup);
  if (!origin || !store || !speedKmH || deliveryMinutes === null || pickupMinutes === null) return null;
  const orders: TimedOrder[] = [];
  let incompleteLoad = false;
  for (const stop of scenario.stops) {
    if (stop.state === "completed" || stop.state === "issue") continue;
    const point = coordinates(stop.point);
    const window = timeWindow(stop);
    if (!point || !window) {
      incompleteLoad ||= stop.state !== "pending";
      continue;
    }
    orders.push({ id: stop.id, state: stop.state, point, ...window });
  }
  return compareTimedRoutes({ origin, store, now: scenario.now, speedKmH, deliveryMinutes, pickupMinutes,
    orders: incompleteLoad ? orders.filter(order => order.state !== "pending") : orders });
}

export function routeSequence(route: TimedRoute): string {
  return route.legs.map(leg => leg.kind === "pickup" ? "Pizzeria" : leg.ids[0]).join(" → ");
}

function outcome(comparison: TimedComparison | null): string {
  if (!comparison) return "";
  if (comparison.conflicts.length) {
    const description = comparison.conflicts.map(item =>
      `${item.id} alle ${formatTime(item.proposedTime)} (fine fascia ${formatTime(item.deadline)})`).join(", ");
    return `Conflitto di rientro. ${description}.`;
  }
  const route = comparison.suggested;
  if (!route.legs.length) return "";
  const sequence = routeSequence(route);
  const overdue = route.legs.filter(leg => leg.lateMinutes > 0).map(leg => `${leg.ids[0]} +${roundMinutes(leg.lateMinutes)} min`);
  const late = overdue.length ? ` Ritardo stimato ${overdue.join(", ")}.` : "";
  return `Giro ricalcolato. ${sequence} · ${formatDistance(route.distanceKm)} · fine prevista ${formatTime(route.finish)}.${late}`;
}

const example: Scenario = {
  now: 19 * 60 + 15,
  position: pointDraft({ latitude: 45.6105, longitude: 8.8453 }),
  store: pointDraft(bustoCenter),
  gps: true,
  speed: "15",
  delivery: "3",
  pickup: "4",
  nextStop: 2,
  stops: [
    { id: "A", point: pointDraft({ latitude: 45.6131, longitude: 8.8422 }), state: "onboard", starts: "19:15", ends: "19:35", dayOffset: 0 },
    { id: "B", point: pointDraft({ latitude: 45.6192, longitude: 8.8537 }), state: "onboard", starts: "19:25", ends: "19:40", dayOffset: 0 }
  ]
};

export function initialSimulation(): Simulation {
  const comparison = calculate(example);
  return { scenario: example, comparison, events: [
    { id: 1, time: example.now, message: "Esempio caricato." },
    { id: 2, time: example.now, message: outcome(comparison) }
  ] };
}

function update(current: Simulation, scenario: Scenario, message: string): Simulation {
  const comparison = calculate(scenario);
  const previous = outcome(current.comparison);
  const next = outcome(comparison);
  const entries = next && next !== previous ? [message, next] : [message];
  const last = current.events.at(-1)?.id ?? 0;
  const events = [...current.events, ...entries.map((entry, index) => ({ id: last + index + 1, time: scenario.now, message: entry }))];
  return { scenario, comparison, events };
}

export function simulate(current: Simulation, action: SimulationAction): Simulation {
  const scenario = current.scenario;
  switch (action.type) {
    case "reset": return initialSimulation();
    case "change": {
      if (Object.entries(action.patch).every(([key, value]) => Object.is(scenario[key as keyof Scenario], value))) return current;
      return update(current, { ...scenario, ...action.patch }, action.message);
    }
    case "add": {
      const id = nextStopId(scenario.nextStop);
      const stop: StopDraft = { id, point: { latitude: "", longitude: "" }, state: "pending",
        starts: timeInput(scenario.now), ends: timeInput(scenario.now + 60), dayOffset: Math.floor(roundMinutes(scenario.now) / day) };
      return update(current, { ...scenario, stops: [...scenario.stops, stop], nextStop: scenario.nextStop + 1 }, `Aggiunto ordine ${id}, da ritirare.`);
    }
    case "stop": {
      const stops = scenario.stops.map(stop => stop.id === action.id ? { ...stop, ...action.patch } : stop);
      const changed = action.patch.state ? stateLabels[action.patch.state] : action.patch.point ? "Coordinate aggiornate" : "Fascia aggiornata";
      return update(current, { ...scenario, stops }, `Ordine ${action.id} · ${changed}.`);
    }
    case "remove": return update(current, { ...scenario, stops: scenario.stops.filter(stop => stop.id !== action.id) },
      `Rimosso ordine ${action.id}.`);
    case "next": {
      const leg = current.comparison?.suggested.legs[0];
      if (!leg) return current;
      const pickup = leg.kind === "pickup";
      const completed: StopState = pickup ? "onboard" : "completed";
      const stops = scenario.stops.map(stop => leg.ids.includes(stop.id) ? { ...stop, state: completed } : stop);
      return update(current, { ...scenario, stops, position: pointDraft(leg.point), now: leg.time },
        pickup ? `Ritiro completato in pizzeria. Ordini ${leg.ids.join(", ")} a bordo.` : `Consegnato ordine ${leg.ids[0]}.`);
    }
  }
}
