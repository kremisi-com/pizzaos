import type { IndividualActor, PilotAnalyticsOverview, PilotAnalyticsOverviewQuery } from "@pizzaos/domain";
import type { Pool } from "pg";
import type { PilotAnalyticsService } from "../analytics";
import { PilotAnalyticsError } from "../analytics/error";
import { analyticsRange } from "../analytics/period";
import type { OrderingService } from "../ordering-contract";
import { createAnalyticsAccess, selectAnalyticsSlices } from "./access";
import { emptyAnalyticsTotals, readWarehouseAnalytics, type WarehouseAnalyticsSnapshot } from "./warehouse-read";
import { createPriceProposalService } from "./price-proposals";
import { readWarehouseMenuTelemetry } from "./telemetry";
import type { createWarehouseAssistant } from "./assistant";

const dayMs = 86_400_000;
const freshnessMs = 15 * 60_000;
const metricVersion = "d59-d60.v1";
function offsetDay(iso: string, days: number) {
  return new Date(Date.parse(iso) + days * dayMs).toISOString().slice(0, 10);
}
export function warehouseIsCurrent(snapshot: Pick<WarehouseAnalyticsSnapshot, "updatedAt" | "oldestPendingAt">, now: Date) {
  const threshold = now.getTime() - freshnessMs;
  return Date.parse(snapshot.updatedAt) >= threshold &&
    (!snapshot.oldestPendingAt || Date.parse(snapshot.oldestPendingAt) >= threshold);
}

export function warehouseAnalytics(options: {
  operational: Pool; warehouse?: Pool; service: Pick<OrderingService, "session" | "menu">;
  legacy: PilotAnalyticsService; usePublishedReport: boolean; menuTelemetry?: boolean; assistant?: ReturnType<typeof createWarehouseAssistant>; now?: () => Date; onWarehouseError?: (error: unknown) => void;
}): PilotAnalyticsService {
  const now = options.now ?? (() => new Date());
  const access = createAnalyticsAccess(options.operational, options.service);
  const proposals = createPriceProposalService(options.operational, options.service.menu, access.authorize, now);
  async function readySource() {
    const result = await options.operational.query<{ epoch: string; store_ids: string[] | null }>(
      "SELECT epoch,store_ids FROM warehouse_source_state WHERE id=1 AND bootstrapped_at IS NOT NULL");
    return result.rows[0];
  }
  async function sourceEpoch() { return (await readySource())?.epoch; }
  const inScope = (source: Awaited<ReturnType<typeof readySource>> | undefined, id: string) =>
    Boolean(source && (!source.store_ids || source.store_ids.includes(id)));

  async function overview(actor: IndividualActor | null, query: PilotAnalyticsOverviewQuery, audience: "panel" | "agent" = "panel"): Promise<PilotAnalyticsOverview> {
    const scope = query.scope ?? "store";
    const limit = query.limit ?? 15;
    if ((scope !== "store" && scope !== "brand") || !Number.isInteger(limit) || limit < 1 || limit > 30) {
      throw new PilotAnalyticsError("invalid_input", "Filtri delle statistiche non validi.");
    }
    const { timeZone: zone, allowedStores, intervals } = await access.scope(actor, query.storeId);
    const instant = now();
    const { fromDate, throughDate } = analyticsRange(query, zone, instant);
    if (Date.parse(throughDate) - Date.parse(fromDate) >= 31 * dayMs) {
      throw new PilotAnalyticsError("invalid_input", "Seleziona un intervallo da uno a 31 giorni.");
    }
    const today = analyticsRange({ storeId: query.storeId, period: "today" }, zone, instant).fromDate;
    let source: Awaited<ReturnType<typeof readySource>> | undefined;
    try {
      if (options.warehouse) source = await readySource();
    } catch (error) { options.onWarehouseError?.(error); }
    const scopedStores = allowedStores.filter(id => inScope(source,id));
    const selected = selectAnalyticsSlices(query.storeId, scopedStores, intervals, scope, today, fromDate, throughDate);
    const next = selectAnalyticsSlices(query.storeId, scopedStores, intervals, scope, today,
      offsetDay(today, -39), offsetDay(today, 7));
    const scopeDays = selected.slices.reduce((sum, slice) => sum + (Date.parse(slice.through_date) - Date.parse(slice.from_date)) / dayMs + 1, 0);
    const requestedDays = (Date.parse(throughDate) - Date.parse(fromDate)) / dayMs + 1;
    const partialScope = scope === "brand" && scopeDays < requestedDays * selected.storeIds.length;
    const base = { scope, partialScope, brandAvailable: inScope(source,query.storeId) && selected.brandAvailable, storeIds: selected.storeIds,
      fromDate, throughDate, metricVersion, revenueCurrency: "EUR" as const, assistantAvailable: Boolean(options.assistant && options.warehouse) };
    let snapshot: WarehouseAnalyticsSnapshot | null = null;
    let menuTelemetry: PilotAnalyticsOverview["menuTelemetry"];
    try {
      const epoch = source?.epoch;
      if (options.warehouse && epoch && inScope(source,query.storeId)) {
        snapshot = await readWarehouseAnalytics(options.warehouse, selected.slices, next.slices, selected.storeIds, epoch, instant,
          true, audience === "panel" && scope === "store");
        if (snapshot && await sourceEpoch() !== epoch) snapshot = null;
        if (snapshot && options.menuTelemetry && audience === "panel" && scope === "store" && selected.slices.length === 1) {
          const slice = selected.slices[0];
          try {
            menuTelemetry = await readWarehouseMenuTelemetry(options.warehouse, options.operational, {
              storeId: query.storeId, fromDate: slice.from_date, throughDate: slice.through_date
            }) ?? undefined;
          } catch (error) { options.onWarehouseError?.(error); }
        }
      }
    } catch (error) { options.onWarehouseError?.(error); }
    if (!snapshot) return { ...base, status: "unavailable", updatedAt: null, coverageFrom: null, totals: emptyAnalyticsTotals,
      products: [], workload: [], forecast: [], proposals: [] };
    const status = warehouseIsCurrent(snapshot, instant) ? "current" : "stale";
    return { ...base, status, updatedAt: snapshot.updatedAt, coverageFrom: snapshot.coverageFrom, totals: snapshot.totals,
      products: snapshot.products.slice(0, limit), workload: snapshot.workload, forecast: snapshot.forecast,
      ...(snapshot.weeklyForecast ? { weeklyForecast: snapshot.weeklyForecast, forecastResults: snapshot.forecastResults } : {}),
      ...(menuTelemetry ? { menuTelemetry } : {}),
      proposals: audience === "panel" && scope === "store" ? await proposals.list(query.storeId) : [] };
  }

  return {
    overview,
    async insight(actor, storeId, query) {
      if (!options.assistant) throw new PilotAnalyticsError("service_unavailable", "Dot non è configurato per queste statistiche.");
      const source = await readySource();
      const epoch = source?.epoch;
      const previous = await access.scope(actor, storeId);
      const snapshot = await overview(actor, { ...query, storeId }, "agent");
      const answer = await options.assistant(query.kind, snapshot);
      const current = await access.scope(actor, storeId);
      const date = analyticsRange({ storeId, period: "today" }, current.timeZone, now()).fromDate;
      const live = selectAnalyticsSlices(storeId, current.allowedStores.filter(id => inScope(source,id)), current.intervals, snapshot.scope, date,
        snapshot.fromDate, snapshot.throughDate);
      const original = selectAnalyticsSlices(storeId, previous.allowedStores.filter(id => inScope(source,id)), previous.intervals, snapshot.scope, date,
        snapshot.fromDate, snapshot.throughDate);
      if (live.storeIds.join("\n") !== snapshot.storeIds.join("\n") ||
        JSON.stringify(live.slices) !== JSON.stringify(original.slices) || !epoch || await sourceEpoch() !== epoch) {
        throw new PilotAnalyticsError("revision_conflict", "I dati o le sedi autorizzate sono cambiati. Riprova.");
      }
      return answer;
    },
    async report(actor, query) {
      const reader = options.warehouse;
      if (!options.usePublishedReport || !reader) return options.legacy.report(actor, query);
      const { timeZone: zone, intervals } = await access.scope(actor, query.storeId);
      const instant = now();
      const range = analyticsRange(query, zone, instant);
      // The authorized legacy endpoint may cover older periods than the warehouse.
      if (intervals.some(item => item.store_id === query.storeId && item.brand_id === null)) {
        return options.legacy.report(actor, query);
      }
      try {
        const source = await readySource();
        const epoch = source?.epoch;
        const snapshot = epoch && inScope(source,query.storeId) ? await readWarehouseAnalytics(reader,
          [{ store_id: query.storeId, from_date: range.fromDate, through_date: range.throughDate }], [], [query.storeId], epoch, instant, false) : null;
        if (snapshot?.coverageFrom && snapshot.coverageFrom <= range.fromDate && warehouseIsCurrent(snapshot, instant) && await sourceEpoch() === epoch) {
          return { storeId: query.storeId, range, ...snapshot.totals, topProducts: snapshot.products.map(({ productId, name, quantity }) => ({ productId, name, quantity })) };
        }
      } catch (error) { options.onWarehouseError?.(error); }
      return options.legacy.report(actor, query);
    },
    async draftPriceProposal(actor, storeId, input) {
      const epoch = await sourceEpoch();
      const read = await overview(actor, { storeId, period: "last_30_days", limit: 30 }, "agent");
      if (!epoch || read.status !== "current" || !read.updatedAt) throw new PilotAnalyticsError("service_unavailable", "Aggiorna i dati prima di preparare una proposta.");
      return proposals.draft(actor, storeId, input, read, epoch);
    },
    async confirmPriceProposal(actor, storeId, proposalId) {
      await proposals.confirm(actor, storeId, proposalId, async () =>
        (await overview(actor, { storeId, period: "today", limit: 1 }, "agent")).status === "current");
    }
  };
}
