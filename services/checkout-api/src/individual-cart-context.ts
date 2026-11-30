import type { IndividualActor, IndividualCart } from "@pizzaos/domain";
import type { FastifyRequest } from "fastify";
import type { GroupOrderingService } from "./group/group-service";

/** A stale individual page must not submit alongside the current shared cart. */
export function createIndividualCartGuard(groups: Pick<GroupOrderingService, "assertIndividualCart">) {
  return async (request: FastifyRequest, cart: IndividualCart, actor: IndividualActor | null): Promise<void> => {
    const raw = request.headers.cookie?.split(";").map(part => part.trim())
      .find(part => part.startsWith("pizzaos-group-access="))?.slice("pizzaos-group-access=".length);
    let capability: string | undefined;
    if (raw) {
      try {
        const decoded = decodeURIComponent(raw);
        if (/^[A-Za-z0-9_-]{32,100}$/.test(decoded)) capability = decoded;
      } catch { /* An invalid cookie grants no group identity. */ }
    }
    if (!actor && !capability) return;
    await groups.assertIndividualCart({ actor, ...(capability ? { capability } : {}) }, cart.storeId);
  };
}
