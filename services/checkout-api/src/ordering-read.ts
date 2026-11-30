import type { OrderingRepository, OrderingState } from "./ordering-contract";

/** PostgreSQL production repositories provide read; older in-memory fixtures retain transact. */
export function readOrdering<T>(repository: OrderingRepository, work: (state: OrderingState) => T | Promise<T>): Promise<T> {
  return repository.read ? repository.read(work) : repository.transact(work);
}
