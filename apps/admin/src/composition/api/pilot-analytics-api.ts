import type { OperationalSetup, PilotAnalyticsApi, PilotAnalyticsInsight, PilotAnalyticsOverview, PilotAnalyticsPriceProposal, PilotAnalyticsQuery, PilotAnalyticsReport } from "@pizzaos/domain";
import { IndividualApiError } from "./individual-api";

function reportParameters(query: PilotAnalyticsQuery) {
  const parameters = new URLSearchParams({ period: query.period });
  if (query.period === "custom") {
    if (query.fromDate !== undefined) parameters.set("fromDate", query.fromDate);
    if (query.throughDate !== undefined) parameters.set("throughDate", query.throughDate);
  }
  return parameters;
}

function analyticsPath(storeId: string) {
  return `/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/analytics`;
}

async function analyticsRequest(path: string, method: "GET" | "POST" = "GET", body?: unknown): Promise<Response> {
  const response = await fetch(path, {
    method, credentials: "same-origin", cache: "no-store",
    ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  });
  if (!response.ok) {
    const value: unknown = await response.json().catch(() => null);
    const payload = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const missingOverview = response.status === 404 && method === "GET" && path.includes("/analytics/overview?")
      && (payload.code === "not_found" && payload.message === "Percorso non disponibile."
        || payload.error === "Not Found" && typeof payload.message === "string"
          && payload.message.startsWith("Route GET:") && payload.message.endsWith(" not found"));
    if (missingOverview) throw new IndividualApiError("analytics_overview_missing", "Percorso non disponibile.");
    throw new IndividualApiError(
      typeof payload.code === "string" ? payload.code : "service_unavailable",
      typeof payload.message === "string" ? payload.message : "Impossibile caricare le statistiche."
    );
  }
  return response;
}

/** Same-origin browser port; the proxy and service remain responsible for identity. */
export function createPilotAnalyticsApi(): PilotAnalyticsApi {
  return {
    async staffingSetup(storeId) {
      const response = await analyticsRequest(`/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/operational-board/settings`);
      return response.json() as Promise<OperationalSetup>;
    },
    async confirmStaffing(storeId, input) {
      const response = await analyticsRequest(`/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/operational-board/staffing`, "POST", input);
      return response.json() as Promise<OperationalSetup>;
    },
    async report(query) {
      const response = await analyticsRequest(`${analyticsPath(query.storeId)}?${reportParameters(query)}`);
      return response.json() as Promise<PilotAnalyticsReport>;
    },
    async overview(query) {
      const parameters = reportParameters(query);
      if (query.scope) parameters.set("scope", query.scope);
      if (query.limit !== undefined) parameters.set("limit", String(query.limit));
      const response = await analyticsRequest(`${analyticsPath(query.storeId)}/overview?${parameters}`);
      return response.json() as Promise<PilotAnalyticsOverview>;
    },
    async insight(storeId, query) {
      const response = await analyticsRequest(`${analyticsPath(storeId)}/insight`, "POST", query);
      return response.json() as Promise<PilotAnalyticsInsight>;
    },
    async draftPriceProposal(storeId, input) {
      const response = await analyticsRequest(`${analyticsPath(storeId)}/price-proposals`, "POST", input);
      return response.json() as Promise<PilotAnalyticsPriceProposal>;
    },
    async confirmPriceProposal(storeId, proposalId) {
      await analyticsRequest(`${analyticsPath(storeId)}/price-proposals/${encodeURIComponent(proposalId)}/confirm`, "POST");
    }
  };
}
