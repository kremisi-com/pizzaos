import { currentDeliveryCoordinates } from "@pizzaos/domain";
import type { IndividualDeliveryAddress, IndividualOrder } from "@pizzaos/domain";
import { OrderingError } from "./ordering-error";
import { normalizePhone } from "./phone-number";

export interface OperatorContact {
  name: string;
  addresses: IndividualDeliveryAddress[];
}

/** Calendar anniversary in UTC. Leap-day anniversaries fall on the last day of February. */
function expiresAt(time: number) {
  const expiry = new Date(time);
  const month = expiry.getUTCMonth();
  expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  if (expiry.getUTCMonth() !== month) expiry.setUTCDate(0);
  return expiry.getTime();
}

function phoneKey(value: string) {
  if (!value) return null;
  try {
    return normalizePhone(value);
  } catch (error) {
    // Older orders can carry a non-standard contact. Never match partial digits.
    if (error instanceof OrderingError && error.code === "invalid_input") return null;
    throw error;
  }
}

/** Derive a local projection without copying order records into the marketing directory. */
export function lookupOperatorContact(
  orders: Iterable<IndividualOrder>, storeId: string, phone: string, now: Date, requireCoordinateTime = false
): OperatorContact | null {
  const number = normalizePhone(phone);
  const matches: IndividualOrder[] = [];
  for (const order of orders) {
    if (order.storeId !== storeId || !order.submittedAt || !Number.isFinite(Date.parse(order.submittedAt))) continue;
    if (phoneKey(order.contact.phone) === number) matches.push(order);
  }
  matches.sort((a, b) => Date.parse(b.submittedAt ?? "") - Date.parse(a.submittedAt ?? ""));
  const addresses = new Map<string, IndividualDeliveryAddress>();
  let name = "";
  let account: string | undefined;
  let unnamedGuestAddress = false;
  let nextGuest = now.getTime();
  for (const order of matches) {
    if (order.operator) {
      // A new order after expiry cannot bring an expired guest's history back.
      const submitted = Date.parse(order.submittedAt ?? "");
      if (expiresAt(submitted) <= nextGuest) continue;
      nextGuest = submitted;
    } else {
      if (account && account !== order.customerId) return null;
      account = order.customerId;
    }
    const label = order.contact.name.trim().replace(/\s+/g, " ");
    if (name && label && name.toLocaleLowerCase("it") !== label.toLocaleLowerCase("it")) return null;
    name ||= label;
    const address = order.cart.address;
    if (order.cart.mode === "delivery" && address && Number.isFinite(address.latitude) && Number.isFinite(address.longitude)
      && ((!requireCoordinateTime && address.coordinatesAt === undefined) || currentDeliveryCoordinates(address.coordinatesAt, now.getTime()))) {
      if (order.operator && !label) unnamedGuestAddress = true;
      const { text, latitude, longitude } = address;
      const key = text.trim().toLocaleLowerCase("it");
      if (key && !addresses.has(key)) addresses.set(key, { text, latitude, longitude, ...(address.coordinatesAt ? { coordinatesAt: address.coordinatesAt } : {}) });
    }
  }
  if (unnamedGuestAddress && addresses.size > 1) return null;
  return name || addresses.size ? { name, addresses: [...addresses.values()] } : null;
}
