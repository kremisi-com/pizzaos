import { readGroupCapability } from "./group/group-cookie";
import type { IndividualActor, IndividualCart } from "@pizzaos/domain";
import type { FastifyRequest } from "fastify";
import type { GroupOrderingService } from "./group/group-service";

/** A stale individual page must not submit alongside the current shared cart. */
export function createIndividualCartGuard(groups: Pick<GroupOrderingService, "assertIndividualCart">) {
  return async (request: FastifyRequest, cart: IndividualCart, actor: IndividualActor | null): Promise<void> => {
    const capability = readGroupCapability(request.headers.cookie);
    if (!actor && !capability) return;
    await groups.assertIndividualCart({ actor, ...(capability ? { capability } : {}) }, cart.storeId);
  };
}
