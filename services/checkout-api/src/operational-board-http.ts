import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor, OperationalRescheduleCommand, OperationalSettingsPatch, OperationalWorkCommand } from "@pizzaos/domain";
import type { OperationalBoardService } from "./ordering-contract";

type StoreParams = { storeId: string };
type OrderParams = StoreParams & { orderId: string };

export function registerOperationalBoardRoutes(app: FastifyInstance, service: OperationalBoardService, authenticate: (request: FastifyRequest) => Promise<IndividualActor | null>): void {
  const base = "/v1/pilot/stores/:storeId/operational-board";
  const rider = "/v1/pilot/rider/stores/:storeId";
  app.get<{ Params: StoreParams }>(`${rider}/load`, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return service.load(await authenticate(request), request.params.storeId);
  });
  app.post<{ Params: StoreParams }>(`${rider}/depart`, { bodyLimit: 16384 }, async (request, reply) => {
    await service.startLoad(await authenticate(request), request.params.storeId, request.body);
    return reply.code(204).send();
  });
  app.post<{ Params: StoreParams }>(`${rider}/availability`, { bodyLimit: 4096 }, async (request, reply) => {
    await service.availability(await authenticate(request), request.params.storeId, request.body);
    return reply.code(204).send();
  });
  app.get<{ Params: StoreParams }>(base, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return service.board(await authenticate(request), request.params.storeId);
  });
  app.get<{ Params: StoreParams }>(`${base}/settings`, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return service.setup(await authenticate(request), request.params.storeId);
  });
  app.post<{ Params: StoreParams; Body: import("@pizzaos/domain").StaffingProposalConfirmation }>(
    `${base}/staffing`, { bodyLimit: 262144 }, async request =>
      service.confirmStaffing(await authenticate(request), request.params.storeId, request.body));
  app.patch<{ Params: StoreParams; Body: OperationalSettingsPatch }>(`${base}/settings`, { bodyLimit: 65536 }, async request => {
    return service.saveSettings(await authenticate(request), request.params.storeId, request.body);
  });
  app.post<{ Params: OrderParams; Body: OperationalWorkCommand }>(`${base}/orders/:orderId/work`, { bodyLimit: 4096 }, async request => {
    return service.updateWork(await authenticate(request), request.params.storeId, request.params.orderId, request.body);
  });
  app.post<{ Params: OrderParams; Body: OperationalRescheduleCommand }>(`${base}/orders/:orderId/reschedule`, { bodyLimit: 4096 }, async request => {
    return service.reschedule(await authenticate(request), request.params.storeId, request.params.orderId, request.body);
  });
}
