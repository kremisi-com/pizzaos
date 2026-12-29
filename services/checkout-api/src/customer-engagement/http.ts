import type { CustomerBirthdayCampaign, CustomerCampaignInput, StoreMarketingCommand, CustomerFieldChange, CustomerOfMonthMutation, IndividualActor } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CustomerEngagementService } from "./contract";
import { OrderingError } from "../ordering-service";

function exact(value: unknown, keys: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw new OrderingError("invalid_input", "Richiesta non valida.");
}

export function registerCustomerEngagementRoutes(app: FastifyInstance, options: { engagement: CustomerEngagementService; authenticate(request: FastifyRequest): Promise<IndividualActor | null> }) {
  const base = "/v1/pilot/stores/:id"; const { engagement } = options;
  app.register(async routes => {
    routes.addHook("onRequest", async (_request, reply) => { reply.header("cache-control", "no-store"); });
    routes.addHook("preValidation", async request => {
      if (Object.keys(request.query as Record<string, unknown>).length) throw new OrderingError("invalid_input", "Parametri non validi.");
      if (request.method !== "POST") return;
      if (request.url.endsWith("/assign")) exact(request.body, ["couponId", "customerId", "requestId"]);
      else if (request.url.endsWith("/send")) exact(request.body, ["revision", "requestId"]);
      else if (request.body !== undefined) exact(request.body, []);
    });
    routes.get<{ Params: { id: string } }>(`${base}/customer-communications`, async request => engagement.preferences(await options.authenticate(request), request.params.id));
    routes.patch<{ Params: { id: string }; Body: StoreMarketingCommand }>(`${base}/customer-communications`, async request => engagement.savePreferences(await options.authenticate(request), request.params.id, request.body));
    routes.get<{ Params: { id: string } }>(`${base}/customer-coupons`, async request => engagement.coupons(await options.authenticate(request), request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/customers`, async request => engagement.customers(await options.authenticate(request), request.params.id));
    routes.patch<{ Params: { id: string; customerId: string }; Body: CustomerFieldChange<string | null> & { revision: number } }>(`${base}/customers/:customerId/birth-date`, async request => engagement.correctBirthDate(await options.authenticate(request), request.params.id, request.params.customerId, request.body));
    routes.post<{ Params: { id: string }; Body: { couponId: string; customerId: string; requestId: string } }>(`${base}/customer-coupons/assign`, async (request, reply) => { await engagement.assignCoupon(await options.authenticate(request), request.params.id, request.body.couponId, request.body.customerId, request.body.requestId); return reply.code(204).send(); });
    routes.get<{ Params: { id: string } }>(`${base}/campaigns`, async request => engagement.campaigns(await options.authenticate(request), request.params.id));
    routes.put<{ Params: { id: string }; Body: CustomerCampaignInput }>(`${base}/campaigns`, async request => engagement.saveCampaign(await options.authenticate(request), request.params.id, request.body));
    routes.post<{ Params: { id: string; campaignId: string } }>(`${base}/campaigns/:campaignId/preview`, async request => engagement.preview(await options.authenticate(request), request.params.id, request.params.campaignId));
    routes.post<{ Params: { id: string; campaignId: string }; Body: { revision: number; requestId: string } }>(`${base}/campaigns/:campaignId/send`, async request => engagement.send(await options.authenticate(request), request.params.id, request.params.campaignId, request.body.revision, request.body.requestId));
    routes.post<{ Params: { id: string; campaignId: string } }>(`${base}/campaigns/:campaignId/reconcile`, async (request, reply) => { await engagement.reconcile(await options.authenticate(request), request.params.id, request.params.campaignId); return reply.code(204).send(); });
    routes.get<{ Params: { id: string } }>(`${base}/birthday-campaign`, async request => engagement.birthday(await options.authenticate(request), request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/review-request`, async request => engagement.reviewRequest(await options.authenticate(request), request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/marketing-automations`, async request => engagement.automation(await options.authenticate(request), request.params.id));
    routes.patch<{ Params: { id: string }; Body: import("@pizzaos/domain").CustomerMarketingAutomationMutation }>(`${base}/marketing-automations`, async request => engagement.saveAutomation(await options.authenticate(request), request.params.id, request.body));
    routes.get<{ Params: { id: string } }>(`${base}/marketing-automations/deliveries`, async request => engagement.automationDeliveries(await options.authenticate(request), request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/marketing-automations/customer-of-month`, async request =>
      engagement.customerOfMonth(await options.authenticate(request), request.params.id));
    routes.patch<{ Params: { id: string }; Body: CustomerOfMonthMutation }>(`${base}/marketing-automations/customer-of-month`, async request =>
      engagement.saveCustomerOfMonth(await options.authenticate(request), request.params.id, request.body));
    routes.get<{ Params: { id: string } }>(`${base}/marketing-automations/customer-of-month/results`, async request =>
      engagement.customerOfMonthResults(await options.authenticate(request), request.params.id));
    routes.patch<{ Params: { id: string }; Body: import("@pizzaos/domain").CustomerReviewRequestMutation }>(`${base}/review-request`, async request => engagement.saveReviewRequest(await options.authenticate(request), request.params.id, request.body));
    routes.put<{ Params: { id: string }; Body: CustomerBirthdayCampaign }>(`${base}/birthday-campaign`, async request => engagement.saveBirthday(await options.authenticate(request), request.params.id, request.body));
  });
}
