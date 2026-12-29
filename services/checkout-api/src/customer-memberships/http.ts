import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CustomerPlanInput, IndividualActor, WithdrawalConfirmation } from "@pizzaos/domain";
import { assignedWithdrawalStore } from "../ordering-sites";
import { OrderingError } from "../ordering-service";
import type { CustomerMembershipService } from "./contract";

export function registerCustomerMembershipRoutes(app: FastifyInstance, options: { memberships: CustomerMembershipService; authenticate(request: FastifyRequest): Promise<IndividualActor | null> }): void {
  app.register(async routes => {
    routes.addHook("onRequest", async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (request.method !== "GET") {
        const origin = request.headers["x-pizzaos-origin"];
        if (typeof origin !== "string" || request.headers.origin !== origin) throw new OrderingError("forbidden", "Origine non consentita.");
        try { if (new URL(origin).origin !== origin) throw new Error("origin"); } catch { throw new OrderingError("forbidden", "Origine non consentita."); }
      }
    });
    const body = <T>(request: FastifyRequest, required: string[]): T => {
      const input = request.body;
      if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !required.includes(key)) || required.some(key => !Object.hasOwn(input, key))) throw new OrderingError("invalid_input", "Controlla i dati inseriti.");
      return input as T;
    };
    type Store = { id: string }; type Member = Store & { membershipId: string }; type Plan = Store & { planId: string };
    const base = "/v1/pilot/stores/:id"; const service = options.memberships;
    routes.get("/v1/pilot/customer-withdrawal-stores", async request =>
      service.withdrawalStores(await options.authenticate(request), assignedWithdrawalStore(request)));
    routes.get<{ Params: Store }>(`${base}/customer-withdrawals`, async request => service.withdrawals(await options.authenticate(request), request.params.id));
    routes.get<{ Params: Store }>(`${base}/customer-withdrawals/admin`, async request => service.withdrawalNotices(await options.authenticate(request), request.params.id));
    routes.post<{ Params: Member }>(`${base}/customer-membership/:membershipId/withdraw`, async request =>
      service.withdraw(await options.authenticate(request), request.params.id, request.params.membershipId,
        body<WithdrawalConfirmation>(request, ["expectedActorId", "name", "channel", "confirm"])));
    routes.get<{ Params: Store }>(`${base}/customer-plans`, async request => service.plans(await options.authenticate(request), request.params.id));
    routes.get<{ Params: Store }>(`${base}/customer-plans/admin`, async request => service.plans(await options.authenticate(request), request.params.id, true));
    routes.put<{ Params: Store; Body: CustomerPlanInput }>(`${base}/customer-plans/admin`, async request => service.savePlan(await options.authenticate(request), request.params.id, request.body));
    routes.post<{ Params: Plan }>(`${base}/customer-plans/:planId/publish`, async request => service.publish(await options.authenticate(request), request.params.id, request.params.planId, body<{ revision: number }>(request, ["revision"]).revision));
    const expectedActor = async (request: FastifyRequest, id: unknown) => {
      const user = await options.authenticate(request);
      if (!user) throw new OrderingError("unauthorized", "Accedi di nuovo per continuare.");
      if (user.id !== id) throw new OrderingError("revision_conflict", "Account cambiato. Ricarica il profilo.");
      return user;
    };
    routes.get<{ Params: Store; Querystring: { expectedActorId?: string } }>(`${base}/customer-membership`, async request =>
      service.current(await expectedActor(request, request.query.expectedActorId), request.params.id));
    routes.post<{ Params: Store }>(`${base}/customer-membership/purchase`, async request => {
      const input = body<{ planId: string; requestId: string; expectedActorId: string }>(request, ["planId", "requestId", "expectedActorId"]);
      const user = await expectedActor(request, input.expectedActorId);
      return service.purchase(user, request.params.id, input.planId, input.requestId);
    });
    routes.post<{ Params: Member }>(`${base}/customer-membership/:membershipId/reconcile`, async request => {
      const input = body<{ expectedActorId: string }>(request, ["expectedActorId"]);
      return service.reconcile(await expectedActor(request, input.expectedActorId), request.params.id, request.params.membershipId);
    });
    routes.post<{ Params: Member }>(`${base}/customer-membership/:membershipId/cancel`, async request => {
      const input = body<{ expectedActorId: string; requestId: string }>(request, ["expectedActorId", "requestId"]);
      return service.cancelRenewal(await expectedActor(request, input.expectedActorId), request.params.id, request.params.membershipId, input.requestId);
    });
    routes.get<{ Params: Store }>(`${base}/customer-memberships/admin`, async request => service.memberships(await options.authenticate(request), request.params.id));
    routes.post<{ Params: Member }>(`${base}/customer-memberships/:membershipId/refund`, async request => service.refund(await options.authenticate(request), request.params.id, request.params.membershipId, body<{ requestId: string }>(request, ["requestId"]).requestId));
  });
}
