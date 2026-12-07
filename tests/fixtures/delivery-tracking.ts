import type { RiderPositionSample, RiderTrackingState, SelectDeliveryTracking } from "@pizzaos/domain";
import type { buildOrderingApp, OrderingHttpOptions } from "../../services/checkout-api/src/http-app";
import type { OrderingState } from "../../services/checkout-api/src/ordering-contract";

/** Transport stub for browser acceptance. Authorization and atomicity are tested against PostgreSQL. */
export function registerFixtureDeliveryTracking(app: ReturnType<typeof buildOrderingApp>,
  authenticate: OrderingHttpOptions["authenticate"], state: () => OrderingState, changed: (customerId: string) => void) {
  let selected: RiderTrackingState = { version: null, active: null };
  let latest: (RiderPositionSample & { receivedAt: number }) | undefined;
  const rider = "/v1/pilot/rider/tracking";
  app.get(rider, async () => selected);
  app.put<{ Body: SelectDeliveryTracking }>(rider, async (request, reply) => {
    if (selected.version !== request.body.expectedVersion) return reply.code(409).send();
    const old = selected.active && state().orders[selected.active.orderId];
    const input = request.body;
    selected = { version: input.version, active: input.orderId ? { orderId: input.orderId, vehicle: input.vehicle, sequence: 0 } : null };
    latest = undefined;
    if (old) changed(old.customerId);
    if (input.orderId) changed(state().orders[input.orderId].customerId);
    return selected;
  });
  app.post<{ Body: RiderPositionSample }>(`${rider}/position`, async (request, reply) => {
    if (!selected.active || selected.version !== request.body.version || selected.active.sequence >= request.body.sequence) return reply.code(409).send();
    selected.active.sequence = request.body.sequence;
    latest = { ...request.body, receivedAt: Date.now() };
    changed(state().orders[selected.active.orderId].customerId);
    return reply.code(204).send();
  });
  app.get<{ Params: { id: string } }>("/v1/pilot/orders/:id/tracking", async (request, reply) => {
    const actor = await authenticate(request);
    const order = state().orders[request.params.id];
    if (!actor || order?.customerId !== actor.id) return reply.code(404).send();
    if (order.status !== "out_for_delivery" || request.params.id !== selected.active?.orderId || !latest) return { position: null };
    const remainingMs = latest.receivedAt + 45_000 - Date.now();
    return { position: remainingMs > 0 ? { latitude: latest.latitude, longitude: latest.longitude, remainingMs,
      receivedAt: new Date(latest.receivedAt).toISOString(), vehicle: selected.active.vehicle } : null };
  });
}
