import { orderStorageKey } from "./draft";
import type { IndividualCart, IndividualOrder } from "@pizzaos/domain";
import { copyIndividualCart, isIndividualCart } from "./draft";
import { readCheckoutAttempt } from "./checkout-attempt";

export const ORDER_MODIFICATION_KEY = "pizzaos.order-modification.v1";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/** Browser-owned additions only. Purchased snapshots are always read from the service. */
export interface OrderModificationDraft {
  version: 1; id: string; orderId: string; customerId: string; updatedAt: string; cart: IndividualCart;
}

export function readOrderModification(storage: Pick<Storage, "getItem" | "removeItem">, now = new Date()): OrderModificationDraft | null {
  let raw: string | null;
  try { raw = storage.getItem(orderStorageKey(ORDER_MODIFICATION_KEY)); } catch { return null; }
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && "version" in value && value.version === 1
      && "id" in value && typeof value.id === "string" && value.id.length > 0
      && "orderId" in value && typeof value.orderId === "string" && value.orderId.length > 0
      && "customerId" in value && typeof value.customerId === "string" && value.customerId.length > 0
      && "updatedAt" in value && typeof value.updatedAt === "string"
      && Number.isFinite(Date.parse(value.updatedAt)) && Date.parse(value.updatedAt) <= now.getTime()
      && now.getTime() - Date.parse(value.updatedAt) < MAX_AGE
      && "cart" in value && isIndividualCart(value.cart)) {
      return { version: 1, id: value.id, orderId: value.orderId, customerId: value.customerId,
        updatedAt: value.updatedAt, cart: copyIndividualCart(value.cart) };
    }
  } catch { /* Invalid composition is discarded, never trusted. */ }
  try { storage.removeItem(orderStorageKey(ORDER_MODIFICATION_KEY)); } catch { /* Standard ordering still works in memory when storage is denied. */ }
  return null;
}

export function beginOrderModification(storage: Storage, order: IndividualOrder): OrderModificationDraft {
  if (readCheckoutAttempt(storage)) throw new Error("Recupera il tentativo esistente prima di modificare l'ordine.");
  const recovering = order.additions?.some(item => !item.applied && ["requires_action", "processing"].includes(item.payment));
  if (!["awaiting_acceptance", "awaiting_customer", "accepted"].includes(order.status) && !recovering) throw new Error("L'ordine non consente più aggiunte.");
  if (storage.getItem(orderStorageKey(`pizzaos.group-active.${order.storeId}`)) || storage.getItem(orderStorageKey(`pizzaos.cart-transition.${order.storeId}`))) {
    throw new Error("Concludi il flusso del gruppo prima di modificare l'ordine.");
  }
  const current = readOrderModification(storage);
  if (current) {
    if (current.orderId === order.id && current.customerId === order.customerId) return current;
    throw new Error("Annulla la modifica ordine attuale prima di modificarne un altro.");
  }
  const draft: OrderModificationDraft = { version: 1, id: crypto.randomUUID(), orderId: order.id,
    customerId: order.customerId, updatedAt: new Date().toISOString(),
    cart: { storeId: order.storeId, mode: order.cart.mode, slotId: null, notes: "", lines: [] } };
  storage.setItem(orderStorageKey(ORDER_MODIFICATION_KEY), JSON.stringify(draft));
  return draft;
}

export function writeOrderModification(storage: Storage, draft: OrderModificationDraft): void {
  const current = readOrderModification(storage);
  if (!current || current.id !== draft.id || current.orderId !== draft.orderId || current.customerId !== draft.customerId
    || current.cart.storeId !== draft.cart.storeId) throw new Error("La modifica ordine è terminata. Riapri il carrello.");
  if (!isIndividualCart(draft.cart)) throw new Error("Composizione non valida.");
  const next: OrderModificationDraft = { version: 1, id: current.id, orderId: current.orderId, customerId: current.customerId,
    updatedAt: new Date().toISOString(), cart: copyIndividualCart(draft.cart) };
  storage.setItem(orderStorageKey(ORDER_MODIFICATION_KEY), JSON.stringify(next));
}

export function endOrderModification(storage: Storage, id: string): void {
  if (readOrderModification(storage)?.id === id) storage.removeItem(orderStorageKey(ORDER_MODIFICATION_KEY));
}
