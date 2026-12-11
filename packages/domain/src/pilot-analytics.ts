import type { MenuTelemetryCell } from "./menu-telemetry";

/** Calendar filters evaluated in the configured store time zone. */
export type PilotAnalyticsPeriod = "today" | "last_7_days" | "last_30_days" | "custom";
export interface PilotAnalyticsQuery { storeId: string; period: PilotAnalyticsPeriod; fromDate?: string; throughDate?: string; }
export interface PilotAnalyticsRange { timeZone: string; fromDate: string; throughDate: string; startsAt: string; endsAt: string; }
export interface PilotAnalyticsProduct { productId: string; name: string; quantity: number; }
/** Sales are completed order value including delivery, not profit or cash balance. */
export interface PilotAnalyticsReport { storeId: string; range: PilotAnalyticsRange; completedOrders: number; salesCents: number; averageOrderCents: number; cancelledOrders: number; topProducts: PilotAnalyticsProduct[]; }
export interface PilotAnalyticsApi {
  report(query: PilotAnalyticsQuery): Promise<PilotAnalyticsReport>;
  overview?(query: PilotAnalyticsOverviewQuery): Promise<PilotAnalyticsOverview>;
  draftPriceProposal?(storeId: string, input: DraftPilotAnalyticsPriceProposal): Promise<PilotAnalyticsPriceProposal>;
  insight?(storeId: string, query: PilotAnalyticsInsightQuery): Promise<PilotAnalyticsInsight>;
  confirmPriceProposal?(storeId: string, proposalId: string): Promise<void>;
}

export type PilotAnalyticsScope = "store" | "brand";
export interface PilotAnalyticsOverviewQuery extends PilotAnalyticsQuery {
  scope?: PilotAnalyticsScope;
  /** Bounds the product ranking. */
  limit?: number;
}
export interface PilotAnalyticsTotals {
  completedOrders: number;
  salesCents: number;
  averageOrderCents: number;
  cancelledOrders: number;
}
export interface PilotAnalyticsWorkload {
  storeId: string;
  localDate: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  occupied: number | null;
  submittedOrders: number;
}
export interface PilotAnalyticsForecast {
  storeId: string;
  localDate: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  expectedOrders: number | null;
  lowerOrders: number | null;
  upperOrders: number | null;
  issuedAt: string;
}
/** A price candidate supplied by an operator for evaluation against the current published menu. */
export interface DraftPilotAnalyticsPriceProposal {
  productId: string;
  proposedPriceCents: number;
}
export interface PilotAnalyticsPriceProposal {
  id: string;
  productId: string;
  productName: string;
  currentPriceCents: number;
  proposedPriceCents: number;
  reason: string;
  status: "pending" | "applied" | "conflict";
}
/** Aggregated counts for one structural product placement in a published layout. */
export interface PilotAnalyticsMenuTelemetryCell extends MenuTelemetryCell {
  menuId: string;
  layoutRevision: string;
  impressions: number;
  clicks: number;
}
export interface PilotAnalyticsMenuTelemetry {
  storeId: string;
  fromDate: string;
  throughDate: string;
  cells: PilotAnalyticsMenuTelemetryCell[];
  truncated: boolean;
}
/** Guided questions grounded in the selected store or brand report. */
export interface PilotAnalyticsInsightQuery extends Omit<PilotAnalyticsQuery, "storeId"> {
  kind: "sales" | "products" | "workload";
  scope: PilotAnalyticsScope;
}
export interface PilotAnalyticsInsight {
  text: string;
  updatedAt: string;
  metricVersion: string;
}
export interface PilotAnalyticsOverview {
  scope: PilotAnalyticsScope;
  brandAvailable: boolean;
  /** Some requested dates lie outside the effective brand participation of a selected store. */
  partialScope?: boolean;
  storeIds: string[];
  fromDate: string;
  throughDate: string;
  status: "current" | "stale" | "unavailable";
  /** Source observation time of the published data. */
  updatedAt: string | null;
  coverageFrom: string | null;
  metricVersion: string;
  revenueCurrency: "EUR";
  totals: PilotAnalyticsTotals;
  products: (PilotAnalyticsProduct & { storeId: string })[];
  workload: PilotAnalyticsWorkload[];
  forecast: PilotAnalyticsForecast[];
  proposals: PilotAnalyticsPriceProposal[];
  menuTelemetry?: PilotAnalyticsMenuTelemetry;
  assistantAvailable?: boolean;
}
