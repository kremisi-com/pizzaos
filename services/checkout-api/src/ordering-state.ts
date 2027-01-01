import { addQuantity, fulfillmentWindow, type IndividualOrder } from "@pizzaos/domain";
import { createHash } from "node:crypto";
import type { GroupCanonicalContext, OrderingState } from "./ordering-contract";
import { fail, text } from "./ordering-input";
import { scopedAvailability } from "./ordering-scope";
import { orderingSelectionError } from "./ordering-selection";

interface Reservation { ingredients: Record<string, number>; slotId: string; }
export interface State extends OrderingState {
  reservations?: Record<string, Reservation>;
  groupAdditionRefundRequests?: Record<string, { fingerprint: string; additionIds: string[] }>;
  groupCheckouts?: Record<string, GroupCanonicalContext>;
  additionIdempotency?: Record<string, { hash: string; orderId: string; additionId: string }>;
}

export function hash(value: unknown): string { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
export function copy<T>(value: T): T { return structuredClone(value); }
export function getStore(state: OrderingState, id: string): OrderingState["stores"][string] {
  text(id);
  const store = Object.hasOwn(state.stores, id) ? state.stores[id] : undefined;
  if (!store) fail("not_found", "Sede non trovata.");
  return store;
}
export function getOrder(state: OrderingState, id: string): OrderingState["orders"][string] {
  text(id);
  if (state.__context && !state.__context.loadedOrderIds.has(id) && !state.__context.createdOrderIds.has(id)) throw orderingSelectionError();
  const order = Object.hasOwn(state.orders, id) ? state.orders[id] : undefined;
  if (!order) fail("not_found", "Ordine non trovato.");
  return order;
}

export function reservations(state: State): Record<string, Reservation> { return state.reservations ??= {}; }
export function activeReservation(order: IndividualOrder): boolean { return !order.reservationReleased && order.status !== "completed" && order.status !== "cancelled"; }
function slotOccupied(order: IndividualOrder): boolean { return order.status !== "cancelled" && order.payment !== "failed"; }
export function ingredientsReserved(state: State, storeId: string, excluded: string[] = []): Record<string, number> {
  const scoped = scopedAvailability(state, storeId);
  if (scoped) {
    const reserved = { ...scoped.reservedIngredients };
    for (const ownerId of excluded) for (const [ingredientId, quantity] of Object.entries(scoped.ownReservations[ownerId] ?? {})) {
      reserved[ingredientId] = addQuantity(reserved[ingredientId] ?? 0, -quantity);
      if (reserved[ingredientId] < 0) throw orderingSelectionError();
    }
    return reserved;
  }
  const result: Record<string, number> = {};
  const include = (recipe: Record<string, number>) => {
    for (const [id, quantity] of Object.entries(recipe)) result[id] = addQuantity(result[id] ?? 0, quantity);
  };
  for (const order of Object.values(state.orders)) {
    if (order.storeId !== storeId) continue;
    if (activeReservation(order)) include(reservations(state)[order.id]?.ingredients ?? {});
    for (const addition of order.additions ?? []) {
      if (!addition.applied && !addition.reservationReleased) include(reservations(state)[addition.id]?.ingredients ?? {});
    }
  }
  for (const [key, reservation] of Object.entries(state.groupReservations ?? {})) {
    if (reservation.storeId === storeId && !excluded.includes(key)) include(reservation.recipe);
  }
  return result;
}
export function slotCount(state: State, storeId: string, slotId: string): number {
  const scoped = scopedAvailability(state, storeId);
  if (scoped) {
    if (!scoped.slotIds.has(slotId)) throw orderingSelectionError();
    return scoped.slotOccupancy[slotId] ?? 0;
  }
  return Object.values(state.orders).filter(order => order.storeId === storeId && fulfillmentWindow(order).slotId === slotId && slotOccupied(order)).length;
}
export function changed(order: IndividualOrder): void { order.revision += 1; }
export function release(order: IndividualOrder): void { order.reservationReleased = true; order.reservationExpiresAt = null; order.acceptanceDeadline = null; }

export function occupiedOrders(state: State, storeId: string) {
  return Object.values(state.orders).filter(order => order.storeId === storeId && slotOccupied(order));
}

export function restorePrepaid(state: State, order: IndividualOrder) {
  const context = state.groupCheckouts?.[order.id];
  if (!context) return;
  // Restore only prepaid ingredients atomically before the failed final reservation is released.
  state.groupReservations ??= {};
  const recipe: Record<string, number> = {};
  for (const locked of context.lockedLines) for (const [key, quantity] of Object.entries(locked.recipe)) recipe[key] = addQuantity(recipe[key] ?? 0, quantity);
  if (context.reservationIds.length) state.groupReservations[context.reservationIds[0]] = { storeId: order.storeId, recipe };
}
