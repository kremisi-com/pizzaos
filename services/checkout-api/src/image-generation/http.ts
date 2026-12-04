import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor, StartMenuImageGeneration } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import type { ImageGenerationService } from "./contract";

export function registerImageGenerationRoutes(app: FastifyInstance, options: {
  generation: ImageGenerationService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
}): void {
  const path = "/v1/pilot/stores/:id/menu-image-generations";
  app.post<{ Params: { id: string }; Body: StartMenuImageGeneration }>(path, { bodyLimit: 8192 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const result = await options.generation.start(await options.authenticate(request), request.params.id, request.body);
    return reply.code(202).send(result);
  });
  app.get<{ Params: { id: string; requestId: string } }>(`${path}/:requestId`, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return options.generation.get(await options.authenticate(request), request.params.id, request.params.requestId);
  });
  app.get<{ Params: { id: string }; Querystring: { draftId: string; productId: string } }>(path, async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (Object.keys(request.query).some(key => !["draftId", "productId"].includes(key))) throw new OrderingError("invalid_input", "Controlla la richiesta della generazione.");
    return options.generation.latest(await options.authenticate(request), request.params.id, request.query.draftId, request.query.productId);
  });
}
