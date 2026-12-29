import type { IndividualDeliveryAddress } from "./individual-ordering";

/** Older drafts can contain a typed address with coordinates still at their default. */
export function hasDeliveryPoint(address: IndividualDeliveryAddress | undefined): boolean {
  return Boolean(address?.text.trim() && Math.abs(address.latitude) <= 90 && Math.abs(address.longitude) <= 180
    && (address.latitude !== 0 || address.longitude !== 0));
}
