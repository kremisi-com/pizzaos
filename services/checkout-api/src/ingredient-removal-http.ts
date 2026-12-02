import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IngredientRemovalRequest, IndividualActor } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import { OrderingError } from "./ordering-service";

export function registerIngredientRemovalRoutes(app: FastifyInstance, options: {
  service: OrderingService; authenticate: (request: FastifyRequest) => Promise<IndividualActor | null>;
}) {
  const capability = options.service.ingredients;
  if (!capability) return;
  const path = "/v1/pilot/stores/:id/ingredients/:ingredientId/removal";
  type Params = { id: string; ingredientId: string };
  app.get<{ Params: Params }>(path, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return capability.preview(await options.authenticate(request), request.params.id, request.params.ingredientId);
  });
  app.post<{ Params: Params; Body: IngredientRemovalRequest }>(path, { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (!request.body || typeof request.body !== "object") throw new OrderingError("invalid_input", "Scelte di eliminazione non valide.");
    return capability.remove(await options.authenticate(request), request.params.id, request.params.ingredientId, request.body);
  });
}
