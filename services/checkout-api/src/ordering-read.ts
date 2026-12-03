import type { OrderingContext, OrderingRepository, OrderingSelection, OrderingState } from "./ordering-contract";

/** PostgreSQL production repositories provide read; older in-memory fixtures retain transact. */
export function readOrdering<T>(repository: OrderingRepository, work: (state: OrderingState, context?: OrderingContext) => T | Promise<T>, selection?: OrderingSelection): Promise<T> {
  return repository.read ? repository.read(work, selection) : repository.transact(work, selection);
}
