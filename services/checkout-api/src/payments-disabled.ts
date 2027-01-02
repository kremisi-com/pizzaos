import { OrderingError } from "./ordering-error";
import { readOrdering } from "./ordering-read";
import { suspendRestaurantOrders } from "./restaurant-order-access";
import type { OrderingRepository } from "./ordering-contract";

export function paymentsUnavailable(): never {
  throw new OrderingError("service_unavailable", "Pagamenti non disponibili.");
}

/** All writers, including jobs and staff, must pass through this boundary before reserving an order. */
export function withoutPayments(repository: OrderingRepository): OrderingRepository {
  return {
    ...repository,
    async read(work, selection) {
      return readOrdering(repository, (state, context) => {
        suspendRestaurantOrders(state);
        return work(state, context);
      }, selection);
    },
    async transact(work, selection) {
      if (selection?.kind === "pricing" && selection.operation === "quote") {
        throw new OrderingError("ordering_suspended", "La sede non accetta nuovi ordini in questo momento.");
      }
      if (!selection || selection.kind === "checkout" || selection.kind === "order"
        || selection.kind === "group" || selection.kind === "group-context"
        || selection.kind === "customer-membership" && ["purchase", "reconcile", "cancel", "refund"].includes(selection.operation)
        || selection.kind === "operational-board" && ["work", "depart", "reschedule"].includes(selection.operation)
        || selection.kind === "delivery" && ["assign", "failure"].includes(selection.operation)) {
        paymentsUnavailable();
      }
      return repository.transact(async (state, context) => {
        suspendRestaurantOrders(state);
        const storeId = selection.kind === "store" ? selection.storeId : undefined;
        const wasOpen = storeId && state.stores[storeId]?.acceptingOrders;
        const result = await work(state, context);
        if (storeId && !wasOpen && state.stores[storeId]?.acceptingOrders) paymentsUnavailable();
        return result;
      }, selection);
    }
  };
}
