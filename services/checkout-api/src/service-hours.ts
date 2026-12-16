import { z } from "zod";
import { calendarDay, type ServiceCalendar, type WeeklyOrderSchedule } from "@pizzaos/domain";

const integer = (min: number, max: number) => z.number().int().min(min).max(max);
const intervals = z
  .array(z.strictObject({ from: integer(0, 1439), until: integer(1, 1440) }))
  .max(48)
  .overwrite((rows) => rows.sort((a, b) => a.from - b.from))
  .refine((rows) => rows.every((r, i) => r.from < r.until && (!i || rows[i - 1]!.until <= r.from)));
const changes = z
  .array(
    z.strictObject({
      from: integer(0, 1439),
      until: integer(1, 1440),
      reserve: integer(0, 100).optional(),
      ovens: z
        .array(
          z.strictObject({
            id: z.string().min(1).max(120),
            size: integer(1, 1000),
            cycle: integer(1, 240),
            active: z.boolean(),
          }),
        )
        .max(40)
        .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
    }),
  )
  .max(48)
  .overwrite((rows) => rows.sort((a, b) => a.from - b.from))
  .refine((rows) => rows.every((r, i) => r.from < r.until && (!i || rows[i - 1]!.until <= r.from)));
const day = z.strictObject({ changes: changes.optional(), kitchen: intervals, pickup: intervals, delivery: intervals });
export const servicesSchema = z
  .strictObject({
    week: z.array(day).length(7),
    exceptions: z.record(z.iso.date(), day),
    ovens: z
      .array(z.strictObject({ id: z.string().min(1).max(120), size: integer(1, 1000), cycle: integer(1, 240) }))
      .max(40)
      .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
    interval: integer(5, 180),
    deliveryLead: integer(0, 180),
    reserve: integer(0, 100),
    age: integer(1, 180),
  })
  .refine((calendar) =>
    [...calendar.week, ...Object.values(calendar.exceptions)].every(
      (day) =>
        !day.changes ||
        day.changes.every((change) => change.ovens.every((oven) => calendar.ovens.some((o) => o.id === oven.id))),
    ),
  );
export function intervalsFor(schedule: WeeklyOrderSchedule, date: string) {
  const calendar = schedule.services!;
  const day = calendarDay(calendar, date);
  return (["pickup", "delivery"] as const).flatMap((service) =>
    day[service].map(({ from, until }) => ({
      startMinute: from,
      endMinute: until,
      service,
      capacity: 1,
    })),
  );
}
export function readyCalendar(value: ServiceCalendar) {
  return (
    value.ovens.length > 0 &&
    [...value.week, ...Object.values(value.exceptions)].some(
      (day) => day.kitchen.length && (day.pickup.length || day.delivery.length),
    )
  );
}
