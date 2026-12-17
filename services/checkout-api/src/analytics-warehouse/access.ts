import type { IndividualActor } from "@pizzaos/domain";
import type { Pool } from "pg";
import { PilotAnalyticsError } from "../analytics/error";
import type { OrderingService } from "../ordering-contract";

export interface AnalyticsSlice { store_id: string; from_date: string; through_date: string }
export interface BrandInterval { store_id: string; brand_id: string | null; starts: string; ends: string | null }

export function selectAnalyticsSlices(storeId: string, allowedStores: readonly string[], intervals: readonly BrandInterval[],
  scope: "store" | "brand", today: string, from: string, through: string) {
  const active = intervals.filter(row => row.starts <= today && (!row.ends || row.ends > today));
  const anchor = active.find(row => row.store_id === storeId);
  const stores = anchor?.brand_id ? active.filter(row => row.brand_id === anchor.brand_id &&
    allowedStores.includes(row.store_id)).map(row => row.store_id).sort() : [storeId];
  const brandAvailable = stores.length > 1;
  if (scope === "brand" && !anchor?.brand_id) {
    throw new PilotAnalyticsError("invalid_input", "Il marchio di questa sede non è configurato.");
  }
  const storeIds = scope === "brand" ? stores : [storeId];
  const slices = (anchor ? intervals.filter(row => storeIds.includes(row.store_id) &&
    row.brand_id === anchor.brand_id && (scope === "brand" || anchor.brand_id !== null || row === anchor))
    : [{ store_id: storeId, brand_id: null, starts: from,
      ends: intervals.find(row => row.store_id === storeId && row.starts > today)?.starts ?? null }])
    .flatMap(row => {
      const first = row.starts > from ? row.starts : from;
      const last = row.ends && row.ends <= through
        ? new Date(Date.parse(row.ends) - 86_400_000).toISOString().slice(0, 10) : through;
      return first <= last ? [{ store_id: row.store_id, from_date: first, through_date: last }] : [];
    });
  return { brandAvailable, storeIds, slices };
}

export function createAnalyticsAccess(pool: Pool, service: Pick<OrderingService, "session">) {
  async function authorize(actor: IndividualActor | null, storeId: string) {
    if (!actor) throw new PilotAnalyticsError("unauthorized", "Accedi per consultare le statistiche.");
    if (typeof storeId !== "string" || !storeId.trim() || storeId.length > 200) {
      throw new PilotAnalyticsError("invalid_input", "Seleziona una sede valida.");
    }
    const session = await service.session(actor);
    if (!session.storeIds.includes(storeId)) {
      if (session.superadmin) throw new PilotAnalyticsError("not_found", "Sede non trovata.");
      throw new PilotAnalyticsError("forbidden", "Non puoi consultare le statistiche di questa sede.");
    }
    return session;
  }
  return {
    authorize,
    async scope(actor: IndividualActor | null, storeId: string) {
      const current = await authorize(actor, storeId);
      const [configuration, rows] = await Promise.all([
        pool.query<{ timeZone: string | null }>(`
          SELECT document->'value'->>'timeZone' AS "timeZone"
          FROM ordering_entity_records WHERE namespace='ordering-stores' AND id=$1`, [storeId]),
        pool.query<BrandInterval>(`
        SELECT store_id, brand_id, effective_from::text AS starts,
          lead(effective_from) OVER (PARTITION BY store_id ORDER BY effective_from)::text AS ends
        FROM analytics_store_brands WHERE store_id = ANY($1::text[])
        ORDER BY store_id,effective_from`, [current.storeIds])
      ]);
      if (!configuration.rows[0]) throw new PilotAnalyticsError("not_found", "Sede non trovata.");
      return { timeZone: configuration.rows[0].timeZone ?? "Europe/Rome", allowedStores: current.storeIds, intervals: rows.rows };
    }
  };
}
