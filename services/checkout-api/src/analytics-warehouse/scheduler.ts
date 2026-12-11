import type { Pool } from "pg";
import { publishWarehouseForecast } from "./forecast";
import { syncAnalyticsWarehouse } from "./worker";

/** Repeated ticks drain bounded batches and issue each eligible local forecast once. */
export async function runAnalyticsWarehouseTick(source: Pool, warehouse: Pool) {
  let cycle = await syncAnalyticsWarehouse(source, warehouse);
  for (let batch = 1; batch < 4 && cycle.pending > 0 && cycle.claimed > 0; batch++) {
    cycle = await syncAnalyticsWarehouse(source, warehouse);
  }
  const forecast = cycle.state === "available" ? await publishWarehouseForecast(warehouse) : { stores: 0, slots: 0 };
  return { ...cycle, forecast };
}
