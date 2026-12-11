import type { DraftPilotAnalyticsPriceProposal, PilotAnalyticsInsightQuery, IndividualActor, PilotAnalyticsOverviewQuery } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { PilotAnalyticsService } from "../analytics";
import { PilotAnalyticsError } from "../analytics/error";

const id = { type: "string", minLength: 1, maxLength: 200 };
const date = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" };
const storeParams = { type: "object", properties: { id }, required: ["id"], additionalProperties: false };

export function registerWarehouseAnalyticsRoutes(app: FastifyInstance, analytics: PilotAnalyticsService,
  authenticate: (request: FastifyRequest) => Promise<IndividualActor | null>) {
  app.get<{ Params: { id: string }; Querystring: Omit<PilotAnalyticsOverviewQuery, "storeId"> }>(
    "/v1/pilot/stores/:id/analytics/overview", { schema: { params: storeParams, querystring: {
      type: "object", required: ["period"], additionalProperties: false, properties: {
        period: { type: "string", enum: ["today", "last_7_days", "last_30_days", "custom"] },
        fromDate: date, throughDate: date, scope: { type: "string", enum: ["store", "brand"] },
        limit: { type: "integer", minimum: 1, maximum: 30 }
      }
    } } }, async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (!analytics.overview) throw unavailable();
      return analytics.overview(await authenticate(request), { ...request.query, storeId: request.params.id });
    });
  app.post<{ Params: { id: string }; Body: PilotAnalyticsInsightQuery }>(
    "/v1/pilot/stores/:id/analytics/insight", { schema: { params: storeParams, body: {
      type: "object", required: ["kind", "scope", "period"], additionalProperties: false, properties: {
        kind: { type: "string", enum: ["sales", "products", "workload"] }, scope: { type: "string", enum: ["store", "brand"] },
        period: { type: "string", enum: ["today", "last_7_days", "last_30_days", "custom"] }, fromDate: date, throughDate: date
      }
    } } }, async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (!analytics.insight) throw unavailable();
      return analytics.insight(await authenticate(request), request.params.id, request.body);
    });
  app.post<{ Params: { id: string }; Body: DraftPilotAnalyticsPriceProposal }>(
    "/v1/pilot/stores/:id/analytics/price-proposals", {
      async preValidation(request) {
        const input = request.body;
        if (!input || typeof input !== "object" || typeof input.productId !== "string"
          || typeof input.proposedPriceCents !== "number" || Object.keys(input).some(key => key !== "productId" && key !== "proposedPriceCents")) {
          throw new PilotAnalyticsError("invalid_input", "Controlla prodotto e prezzo proposto.");
        }
      },
      schema: { params: storeParams, body: { type: "object", additionalProperties: false,
        required: ["productId", "proposedPriceCents"], properties: { productId: id, proposedPriceCents: { type: "integer", minimum: 1, maximum: 2147483647 } } } }
    }, async (request, reply) => {
      if (!analytics.draftPriceProposal) throw unavailable();
      const proposal = await analytics.draftPriceProposal(await authenticate(request), request.params.id, request.body);
      return reply.code(201).header("cache-control", "no-store").send(proposal);
    });
  app.post<{ Params: { id: string; proposalId: string } }>(
    "/v1/pilot/stores/:id/analytics/price-proposals/:proposalId/confirm", { schema: { params: {
      type: "object", required: ["id", "proposalId"], additionalProperties: false, properties: { id, proposalId: id }
    } } }, async (request, reply) => {
      if (!analytics.confirmPriceProposal) throw unavailable();
      await analytics.confirmPriceProposal(await authenticate(request), request.params.id, request.params.proposalId);
      return reply.code(204).header("cache-control", "no-store").send();
    });
}

function unavailable() { return new PilotAnalyticsError("service_unavailable", "Statistiche analitiche temporaneamente indisponibili."); }
