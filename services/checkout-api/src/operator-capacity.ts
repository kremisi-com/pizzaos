import { fulfillmentWindow, type IndividualCart, type IndividualQuote, type IndividualSlot } from "@pizzaos/domain";
import { validCoordinates } from "@pizzaos/routing";
import type { planner } from "./delivery-planning";
import type { OrderingState } from "./ordering-contract";
import { scopedAvailability } from "./ordering-scope";
import { localTime, serviceDay, units } from "./planning-time";
import { departmentFor } from "./production-routing";
import { ovenCycles } from "./oven-capacity";

type Store = OrderingState["stores"][string];

/** Called only after regular allocation failed for a specific operator request.
 * The offered windows already enforce the calendar and service boundaries. */
export function operatorCapacity(
  state: OrderingState, store: Store, instant: number, cart: IndividualCart, lines: IndividualQuote["lines"],
  ovenUnits: number, offered: IndividualSlot[], available: IndividualSlot[], fit?: ReturnType<typeof planner>
) {
  const slot = offered.find(item => item.id === cart.slotId && item.capacity > 0);
  if (!slot || (slot.service && slot.service !== cart.mode) || Date.parse(slot.startsAt) <= instant) return;
  const start = localTime(Date.parse(slot.startsAt), store.timeZone);
  const calendar = store.orderSchedule?.services;
  const settings = store.operationalSettings;
  if (calendar && ovenUnits && !ovenCycles(calendar, start.date).some(cycle =>
    cycle.end <= start.time && start.time - cycle.end <= calendar.age)) return;
  let kitchen = true;
  let riders = false;
  if (fit) {
    const day = settings && serviceDay(settings, start.date);
    if (!settings || !day || units(lines).some(item => {
      const id = departmentFor(store, settings, item.id, item.oven);
      return !id || day.unavailable.includes(id) || !settings.departments.some(dep => dep.id === id);
    })) return;
    if (cart.mode === "delivery") {
      if (!cart.address || !validCoordinates(cart.address) || !validCoordinates(store)) return;
      riders = fit(slot, cart, lines, "route-only") === undefined;
      if (riders) kitchen = fit({ ...slot, service: "pickup" }, { ...cart, mode: "pickup" }, lines) === undefined;
    }
  }
  const alternative = available.find(item => item.capacity > 0 && Date.parse(item.startsAt) > Date.parse(slot.startsAt)
    && localTime(Date.parse(item.startsAt), store.timeZone).date === start.date);
  const warning = { kitchen, riders, ovenUnits, ...(alternative ? {
    alternativeAt: alternative.startsAt,
    delayMinutes: Math.ceil((Date.parse(alternative.startsAt) - Date.parse(slot.startsAt)) / 60000)
  } : {}) };
  // Two saturated projections can have the same warning but different commitments.
  const scoped = scopedAvailability(state, store.id);
  const orders = (scoped?.planningOrders ?? Object.values(state.orders))
    .filter(order => order.storeId === store.id && order.status !== "cancelled" && order.payment !== "failed")
    .filter(order => order.status === "out_for_delivery" ||
      localTime(Date.parse(fulfillmentWindow(order).slotStartsAt), store.timeZone).date === start.date)
    .map(order => [order.id, order.revision, order.status, scoped?.planningAssignments?.[order.id]] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const impact = { orders, capacity: slot.capacity, occupied: scoped?.slotOccupancy[slot.id],
    settings, calendar, riders: scoped?.planningRiders?.slice().sort() };
  return { slot, warning, impact };
}
