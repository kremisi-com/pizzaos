import type { StoreProfileInput } from "@pizzaos/domain";

type Reject = (message: string) => never;
function fields(value: unknown, allowed: string[], invalid: Reject): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) invalid("Campi del Profilo non validi.");
}

/** Additional profile fields are rejected on the raw body, including catalogue snapshots. */
export function validateStoreProfileInput(value: unknown, invalid: Reject): asserts value is StoreProfileInput {
  fields(value, ["id", "name", "latitude", "longitude", "acceptingOrders", "deliveryBands", "slots", "publicInformation", "openingHours", "logoImageId", "headerImageId", "logoBackgroundColor", "clientPalette", "logoCrop", "outOfStockBehavior", "configurationRevision", "orderingSubdomain", "address", "timeZone", "contactEmail", "contactPhone", "orderSchedule", "protectedOrderDates", "reservedIngredients"], invalid);
  if (!Array.isArray(value.deliveryBands) || !Array.isArray(value.slots)) invalid("Profilo incompleto.");
  for (const band of value.deliveryBands) fields(band, ["upToKm", "feeCents", "minimumCents"], invalid);
  for (const slot of value.slots) fields(slot, ["id", "startsAt", "capacity"], invalid);
  if (value.orderSchedule !== undefined) {
    fields(value.orderSchedule, ["revision", "days", "services"], invalid);
    if (!Array.isArray(value.orderSchedule.days)) invalid("Calendario non valido.");
    for (const day of value.orderSchedule.days) {
      fields(day, ["weekday", "windows"], invalid);
      if (!Array.isArray(day.windows)) invalid("Calendario non valido.");
      for (const window of day.windows) fields(window, ["startMinute", "endMinute", "capacity"], invalid);
    }
  }
  if (value.openingHours !== undefined) {
    if (!Array.isArray(value.openingHours)) invalid("Orari non validi.");
    for (const day of value.openingHours) {
      fields(day, ["weekday", "windows"], invalid);
      if (typeof day.weekday !== "number" || !Number.isInteger(day.weekday) || day.weekday < 1 || day.weekday > 7 || !Array.isArray(day.windows)) invalid("Orari non validi.");
      for (const window of day.windows) {
        fields(window, ["startMinute", "endMinute"], invalid);
        if (typeof window.startMinute !== "number" || !Number.isInteger(window.startMinute) || window.startMinute < 0 || typeof window.endMinute !== "number" || !Number.isInteger(window.endMinute) || window.endMinute > 1440 || window.endMinute <= window.startMinute) invalid("Orari non validi.");
      }
    }
  }
  if (value.reservedIngredients !== undefined && (!value.reservedIngredients || typeof value.reservedIngredients !== "object"
    || Array.isArray(value.reservedIngredients) || Object.values(value.reservedIngredients).some(amount => typeof amount !== "number" || !Number.isFinite(amount) || amount < 0))) invalid("Riserve non valide.");
  if (value.protectedOrderDates !== undefined && (!Array.isArray(value.protectedOrderDates) || value.protectedOrderDates.some(day => typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)))) invalid("Date protette non valide.");
}
