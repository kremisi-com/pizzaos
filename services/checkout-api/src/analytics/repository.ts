import type { OrderingRepository } from "../ordering-contract";
import { PilotAnalyticsError } from "./error";
import type { AnalyticsState } from "./journal";

/** Capture terminal transitions inside the same transaction as the authoritative order. */
export function withPilotAnalytics(repository: OrderingRepository, now: () => Date = () => new Date()): OrderingRepository {
  return {
    read: repository.read?.bind(repository),
    transact(work, selection) {
      return repository.transact(async (state: AnalyticsState, context) => {
        const previous = new Map(Object.values(state.orders).map((order) => [order.id, order.status]));
        const value = await work(state, context);
        for (const order of Object.values(state.orders)) {
          const recorded = state.analytics?.entries[order.id];
          if (recorded && order.settlement && recorded.status === "completed") {
            recorded.refundedCents = Math.min(recorded.totalCents, Math.max(recorded.refundedCents ?? 0, order.settlement.refundedCents));
          }
        }
        const changed = Object.values(state.orders).filter((order) =>
          !order.simulatedCard && (order.status === "completed" || order.status === "cancelled") && previous.get(order.id) !== order.status
        );
        if (changed.length === 0) return value;
        const instant = now();
        if (!Number.isFinite(instant.getTime())) throw new PilotAnalyticsError("invalid_input", "Data del servizio non valida.");
        const occurredAt = instant.toISOString();
        const journal = state.analytics ??= { entries: {} };
        for (const order of changed) {
          if (order.status !== "completed" && order.status !== "cancelled") continue;
          journal.entries[order.id] = {
            orderId: order.id,
            storeId: order.storeId,
            status: order.status,
            occurredAt,
            timeZone: state.stores[order.storeId]?.timeZone ?? "Europe/Rome",
            totalCents: order.quote.totalCents,
            ...(order.settlement ? { refundedCents: order.settlement.refundedCents } : {}),
            lines: order.quote.lines.map(({ productId, name, quantity }) => ({ productId, name, quantity }))
          };
        }
        return value;
      }, selection);
    }
  };
}
