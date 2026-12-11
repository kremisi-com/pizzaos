import { z } from "zod";
import { id, storeInput } from "./schema";

const date = z.iso.date();
const instant = z.iso.datetime({ offset: true });
const count = z.int().nonnegative();
const inclusiveDayLimit = 31;
const millisecondsPerDay = 86_400_000;
const productLimit = 30;

const dateQuery = storeInput.extend({
  period: z.enum(["today", "last_7_days", "last_30_days", "custom"]),
  fromDate: date.optional(),
  throughDate: date.optional(),
});

function boundedDates({ period, fromDate, throughDate }: z.output<typeof dateQuery>): boolean {
  if (period !== "custom") return fromDate === undefined && throughDate === undefined;
  if (fromDate === undefined || throughDate === undefined) return false;
  const difference = Date.parse(throughDate) - Date.parse(fromDate);
  return difference >= 0 && difference < inclusiveDayLimit * millisecondsPerDay;
}

const datesError = "Indica due date inclusive per un periodo personalizzato di massimo 31 giorni.";
export const analyticsQuery = dateQuery.refine(boundedDates, datesError);
export const analyticsProductsQuery = dateQuery.extend({ limit: z.int().min(1).max(productLimit).optional() }).refine(boundedDates, datesError);

// Strip fields outside each MCP response even if the analytics service adds them later.
const coverage = z.object({
  storeId: id,
  fromDate: date,
  throughDate: date,
  status: z.enum(["current", "stale", "unavailable"]),
  updatedAt: instant.nullable(),
  coverageFrom: date.nullable(),
  metricVersion: z.string().min(1),
});
const slot = z.object({ storeId: id, localDate: date, startsAt: instant, endsAt: instant, capacity: count.nullable() });
const expectedOrders = z.number().nonnegative().nullable();

export const analyticsOutput = {
  sales: coverage.extend({
    revenueCurrency: z.literal("EUR"),
    totals: z.object({ completedOrders: count, cancelledOrders: count, salesCents: count, averageOrderCents: count }),
  }),
  products: coverage.extend({
    products: z.array(z.object({ storeId: id, productId: id, name: z.string(), quantity: count })).max(productLimit),
  }),
  workload: coverage.extend({
    workload: z.array(slot.extend({ occupied: count.nullable(), submittedOrders: count })),
  }),
  forecast: coverage.extend({
    forecast: z.array(slot.extend({
      expectedOrders,
      lowerOrders: expectedOrders,
      upperOrders: expectedOrders,
      issuedAt: instant,
    })),
  }),
};
