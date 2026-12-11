import type {
  DraftPilotAnalyticsPriceProposal,
  IndividualActor,
  PilotAnalyticsInsight,
  PilotAnalyticsInsightQuery,
  PilotAnalyticsOverview,
  PilotAnalyticsOverviewQuery,
  PilotAnalyticsPriceProposal
} from "@pizzaos/domain";

export interface AnalyticsContract {
  overview(actor: IndividualActor | null, query: PilotAnalyticsOverviewQuery): Promise<PilotAnalyticsOverview>;
  insight(actor: IndividualActor | null, storeId: string, query: PilotAnalyticsInsightQuery): Promise<PilotAnalyticsInsight>;
  draftPriceProposal(actor: IndividualActor | null, storeId: string, draft: DraftPilotAnalyticsPriceProposal): Promise<PilotAnalyticsPriceProposal>;
  confirmPriceProposal(actor: IndividualActor | null, storeId: string, proposalId: string): Promise<void>;
}
