import {
  benchmarkTimedRoutes, compareTimedRoutes, riderTimingDefaults, validCoordinates,
  type Coordinates, type TimedBenchmarkRow, type TimedComparison, type TimedInput, type TimedOrder, type TimedRoute
} from "../rider-path";

export type PointDraft = Record<keyof Coordinates, string>;
export type StopState = TimedOrder["state"] | "completed" | "issue";

export interface SlotSelection {
  start: number;
  count: number;
}

interface TimeWindow { starts: number; ends: number }
export interface SimulationSlot extends TimeWindow { capacity: number }
export interface ImportedOrder extends TimeWindow {
  id: string;
  point: Coordinates;
  receivedAt?: number;
}

export interface StopDraft {
  id: string;
  point: PointDraft;
  state: StopState;
  slots: SlotSelection | null;
  assignedWindow?: TimeWindow;
  receivedAt?: number;
}

interface Scenario {
  now: number;
  position: PointDraft;
  store: PointDraft;
  gps: boolean;
  speed: string;
  delivery: string;
  pickup: string;
  slotMinutes: number;
  nextStop: number;
  stops: StopDraft[];
}

interface Event { id: number; time: number; message: string }

export interface Simulation {
  scenario: Scenario;
  comparison: (TimedComparison & { benchmark: TimedBenchmarkRow[] }) | null;
  events: Event[];
  notice?: string;
}

export type SimulationAction =
  | { type: "change"; patch: Partial<Pick<Scenario, "now" | "position" | "store" | "gps" | "speed" | "delivery" | "pickup">>; message: string }
  | { type: "add" }
  | { type: "add-simulated-order"; slots: readonly SimulationSlot[] }
  | { type: "import-orders"; orders: readonly ImportedOrder[] }
  | { type: "stop"; id: string; patch: Partial<Pick<StopDraft, "point" | "state">> }
  | { type: "resize-slots"; minutes: number }
  | { type: "select-slots"; id: string; first: number; last: number }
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
export const minutesPerDay = 1440;
const km = new Intl.NumberFormat("it-IT", { style: "unit", unit: "kilometer", maximumFractionDigits: 2 });
export const formatDistance = (distance: number) => km.format(distance);
export const roundMinutes = (minutes: number) => Math.ceil(minutes - 1e-7);

export function timeInput(minutes: number): string {
  const minute = roundMinutes(minutes) % minutesPerDay;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function formatTime(minutes: number): string {
  const days = Math.floor(roundMinutes(minutes) / minutesPerDay);
  return days ? `${timeInput(minutes)} (+${days} g)` : timeInput(minutes);
}

export function readTime(value: string): number | null {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours! * 60 + minutes!;
}

export function scenarioTime(current: number, clock: string): number | null {
  const minutes = readTime(clock);
  return minutes === null ? null : Math.floor(roundMinutes(current) / minutesPerDay) * minutesPerDay + minutes;
}

export function pointDraft({ latitude, longitude }: Coordinates): PointDraft {
  return { latitude: String(Number(latitude.toFixed(6))), longitude: String(Number(longitude.toFixed(6))) };
}

export function coordinates(point: PointDraft): Coordinates | null {
  const value = { latitude: Number(point.latitude), longitude: Number(point.longitude) };
  return point.latitude !== "" && point.longitude !== "" && validCoordinates(value) ? value : null;
}

export function timeWindow(stop: StopDraft, slotMinutes: number): TimeWindow | null {
  if (stop.assignedWindow) return stop.assignedWindow;
  return stop.slots ? { starts: stop.slots.start, ends: stop.slots.start + stop.slots.count * slotMinutes } : null;
}

export function validSlotDuration(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= 120;
}

function isSlotStart(start: number, minutes: number): boolean {
  return Number.isSafeInteger(start) && start >= 0 && start % minutes === 0;
}

function resizeSlots(stop: StopDraft, previous: number, minutes: number): StopDraft {
  if (stop.assignedWindow) return stop;
  const window = timeWindow(stop, previous);
  if (!window) return stop;
  const { starts, ends } = window;
  const slots = isSlotStart(starts, minutes) && isSlotStart(ends, minutes)
    ? { start: starts, count: (ends - starts) / minutes } : null;
  return { ...stop, slots };
}

export function nextStopId(index: number): string {
  const letter = String.fromCharCode(65 + index % 26);
  return index < 26 ? letter : `${letter}${Math.floor(index / 26)}`;
}

function freeStopIndex(index: number, stops: readonly StopDraft[]): number {
  const occupied = new Set(stops.map(stop => stop.id));
  while (occupied.has(nextStopId(index))) index++;
  return index;
}

function simulatedDestination(index: number): PointDraft {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const angle = index * goldenAngle;
  // Reverse the binary digits to sample the disk's area from near to far.
  let area = 0;
  let bitWeight = 0.5;
  for (let digits = index + 1; digits > 0; digits = Math.floor(digits / 2)) {
    area += (digits % 2) * bitWeight;
    bitWeight /= 2;
  }
  const radius = Math.sqrt(area);
  return pointDraft({
    latitude: bustoCenter.latitude + 0.008 * radius * Math.cos(angle),
    longitude: bustoCenter.longitude + 0.012 * radius * Math.sin(angle)
  });
}

function availableSimulatedSlot(scenario: Scenario, slots: readonly SimulationSlot[]): SimulationSlot | undefined {
  const dayStart = Math.floor(scenario.now / minutesPerDay) * minutesPerDay;
  const dayEnd = dayStart + minutesPerDay;
  const first = slots.findIndex(slot => slot.starts >= dayStart && slot.starts < dayEnd && slot.ends > scenario.now);
  if (first === -1) return undefined;
  const occupiedWindows = scenario.stops.map(stop => timeWindow(stop, scenario.slotMinutes));
  const available: SimulationSlot[] = [];
  let previousEnd = slots[first]!.starts;
  for (const slot of slots.slice(first)) {
    if (slot.starts !== previousEnd || slot.starts >= dayEnd) break;
    previousEnd = slot.ends;
    const occupied = occupiedWindows.filter(window => window && window.starts < slot.ends && window.ends > slot.starts).length;
    if (occupied < slot.capacity) available.push(slot);
  }
  // Give each earlier choice 75% of the probability left, with the final choice absorbing the rest.
  const sequence = scenario.nextStop * ((Math.sqrt(5) - 1) / 2);
  let sample = sequence % 1;
  let index = 0;
  while (index < available.length - 1 && sample >= 0.75) {
    sample = (sample - 0.75) * 4;
    index++;
  }
  return available[index];
}

function duration(value: string): number | null {
  const number = Number(value);
  return value !== "" && Number.isFinite(number) && number >= 0 ? number : null;
}

function calculate(scenario: Scenario): Simulation["comparison"] {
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
    const window = timeWindow(stop, scenario.slotMinutes);
    if (!point || !window) {
      incompleteLoad ||= stop.state !== "pending";
      continue;
    }
    orders.push({ id: stop.id, state: stop.state, point, receivedAt: stop.receivedAt, ...window });
  }
  const input: TimedInput = { origin, store, now: scenario.now, speedKmH, deliveryMinutes, pickupMinutes,
    orders: incompleteLoad ? orders.filter(order => order.state !== "pending") : orders };
  const comparison = compareTimedRoutes(input);
  return { ...comparison, benchmark: benchmarkTimedRoutes(input, comparison.suggested) };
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
  speed: String(riderTimingDefaults.speedKmH),
  delivery: String(riderTimingDefaults.deliveryMinutes),
  pickup: String(riderTimingDefaults.pickupMinutes),
  slotMinutes: 30,
  nextStop: 2,
  stops: [
    { id: "A", point: pointDraft({ latitude: 45.6131, longitude: 8.8422 }), state: "onboard", slots: { start: 19 * 60, count: 1 } },
    { id: "B", point: pointDraft({ latitude: 45.6192, longitude: 8.8537 }), state: "onboard", slots: { start: 19 * 60 + 30, count: 1 } }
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
    case "import-orders": {
      if (!action.orders.length) return current;
      const offset = Math.floor(roundMinutes(scenario.now) / minutesPerDay) * minutesPerDay;
      const stops: StopDraft[] = action.orders.map(order => ({
        id: order.id,
        point: { latitude: String(order.point.latitude), longitude: String(order.point.longitude) },
        state: "pending",
        slots: null,
        assignedWindow: { starts: offset + order.starts, ends: offset + order.ends },
        ...(order.receivedAt === undefined ? {} : { receivedAt: offset + order.receivedAt })
      }));
      const message = stops.length === 1 ? "Importato 1 ordine." : `Importati ${stops.length} ordini.`;
      return update(current, { ...scenario, stops, nextStop: freeStopIndex(0, stops) }, message);
    }
    case "add":
    case "add-simulated-order": {
      const id = nextStopId(scenario.nextStop);
      let stop: StopDraft;
      if (action.type === "add") {
        const start = Math.floor(scenario.now / scenario.slotMinutes) * scenario.slotMinutes;
        stop = { id, point: { latitude: "", longitude: "" }, state: "pending", slots: { start, count: 1 } };
      } else {
        const slot = availableSimulatedSlot(scenario, action.slots);
        if (!slot) {
          const notice = "Nessuna fascia con posto nella sessione.";
          if (current.notice === notice) return current;
          const last = current.events.at(-1)?.id ?? 0;
          return { ...current, notice, events: [...current.events, { id: last + 1, time: scenario.now, message: notice }] };
        }
        stop = {
          id, point: simulatedDestination(scenario.nextStop), state: "pending", slots: null,
          assignedWindow: { starts: slot.starts, ends: slot.ends }
        };
      }
      const stops = [...scenario.stops, stop];
      return update(current, { ...scenario, stops, nextStop: freeStopIndex(scenario.nextStop + 1, stops) },
        `Aggiunto ordine ${id}, da ritirare.`);
    }
    case "stop": {
      const stops = scenario.stops.map(stop => stop.id === action.id ? { ...stop, ...action.patch } : stop);
      const changed = action.patch.state ? stateLabels[action.patch.state] : "Coordinate aggiornate";
      return update(current, { ...scenario, stops }, `Ordine ${action.id} · ${changed}.`);
    }
    case "resize-slots": {
      const minutes = action.minutes;
      if (!validSlotDuration(minutes) || minutes === scenario.slotMinutes) return current;
      const stops = scenario.stops.map(stop => resizeSlots(stop, scenario.slotMinutes, minutes));
      const cleared = stops.filter((stop, index) => !stop.slots && scenario.stops[index]?.slots).map(stop => stop.id);
      const affected = cleared.length ? ` Riseleziona gli ordini ${cleared.join(", ")}.` : "";
      return update(current, { ...scenario, slotMinutes: minutes, stops }, `Durata timeslot impostata a ${minutes} min.${affected}`);
    }
    case "select-slots": {
      const { slotMinutes } = scenario;
      const { first, last } = action;
      const stop = scenario.stops.find(item => item.id === action.id);
      if (!stop || !isSlotStart(first, slotMinutes) || !isSlotStart(last, slotMinutes)
        || !Number.isSafeInteger(Math.max(first, last) + slotMinutes)) return current;
      const slots = { start: Math.min(first, last), count: Math.abs(first - last) / slotMinutes + 1 };
      if (stop.slots?.start === slots.start && stop.slots.count === slots.count) return current;
      const stops = scenario.stops.map(item => item === stop ? { ...stop, slots, assignedWindow: undefined } : item);
      const end = slots.start + slots.count * slotMinutes;
      return update(current, { ...scenario, stops }, `Ordine ${action.id} · timeslot ${formatTime(slots.start)}–${formatTime(end)}.`);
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
