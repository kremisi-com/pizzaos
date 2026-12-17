import { z } from "zod";
import { servicesSchema } from "../service-hours";

const id = z.string().min(1).max(200);
const dateTime = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const cents = count.max(Number.MAX_SAFE_INTEGER);
const timeZone = z.string().min(1).max(100);
const configuredSlot = z.strictObject({
  id, startsAt: dateTime, endsAt: dateTime.optional(), capacity: count, timeZone: timeZone.optional()
});
const orderSchedule = z.strictObject({
  services: servicesSchema.optional(),
  revision: count,
  days: z.array(z.strictObject({
    weekday: count,
    windows: z.array(z.strictObject({ startMinute: count, endMinute: count, capacity: count }))
  }))
});
const slot = z.strictObject({
  id, startsAt: dateTime, endsAt: dateTime.nullable(), capacity: count.nullable(),
  occupied: count.nullable(), timeZone: z.string().min(1).max(100)
});
const event = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("sale"), storeId: id, entityId: id, value: z.strictObject({
      occurredAt: dateTime, timeZone: z.string().min(1).max(100),
      status: z.enum(["completed", "cancelled"]), totalCents: cents, refundedCents: cents,
      lines: z.array(z.strictObject({ productId: id, name: z.string(), quantity: count }))
    }).nullable()
  }),
  z.strictObject({
    kind: z.literal("order"), storeId: id, entityId: id, value: z.strictObject({
      load: z.record(z.string().regex(/^(?:pizzas|ovenUnits|samples|mapped|department:.+)$/), count).optional(),
      submittedAt: dateTime.nullable(), status: z.enum(["pending_payment", "awaiting_acceptance",
        "awaiting_customer", "accepted", "preparing", "ready", "out_for_delivery", "completed", "cancelled"]),
      mode: z.enum(["pickup", "delivery"]), slotId: id, startsAt: dateTime, endsAt: dateTime.nullable(),
      timeZone: z.string().min(1).max(100)
    }).nullable()
  }),
  z.strictObject({
    kind: z.literal("slot"), storeId: id, entityId: id, value: slot.nullable()
  }),
  z.strictObject({
    kind: z.literal("store"), storeId: id, entityId: id, value: z.strictObject({
      split: count.max(1440).optional(),
      departments: z.array(z.strictObject({ id, name: z.string() })).optional(),
      timeZone, acceptingOrders: z.boolean(), orderSchedule: orderSchedule.nullable(),
      slots: z.array(configuredSlot), protectedDates: z.record(z.iso.date(), z.array(configuredSlot))
    }).nullable()
  })
]);
export type AnalyticsExport = z.infer<typeof event>;

export const analyticsExportVersion = 1;
export function readAnalyticsExport(version: number, value: unknown): AnalyticsExport {
  if (version !== analyticsExportVersion) throw new Error("Versione dell'evento analytics non supportata.");
  return event.parse(value);
}
