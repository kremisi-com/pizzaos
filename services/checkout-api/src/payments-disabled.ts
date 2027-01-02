import { OrderingError } from "./ordering-error";
import type { OrderingRepository } from "./ordering-contract";

export function paymentsUnavailable(): never {
  throw new OrderingError("service_unavailable", "Pagamenti non disponibili.");
}

/** All writers, including jobs and staff, must pass through this boundary before reserving an order. */
export function withoutPayments(repository: OrderingRepository): OrderingRepository {
  return {
    ...repository,
    async transact(work, selection) {
      if (!selection || selection.kind === "checkout" || selection.kind === "order"
        || selection.kind === "group" || selection.kind === "group-context"
        || selection.kind === "customer-membership" && ["purchase", "reconcile", "cancel", "refund"].includes(selection.operation)
        || selection.kind === "operational-board" && ["work", "depart", "reschedule"].includes(selection.operation)
        || selection.kind === "delivery" && ["assign", "failure"].includes(selection.operation)) {
        paymentsUnavailable();
      }
      return repository.transact(work, selection);
    }
  };
}
