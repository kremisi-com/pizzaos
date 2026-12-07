import { DELIVERY_VEHICLES, type DeliveryVehicle, type IndividualActor, type RiderPositionSample, type SelectDeliveryTracking } from "@pizzaos/domain";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { sessionCookie } from "../auth-session-cookie";
import { DeliveryError } from "./delivery-service";
import { createDeliveryTrackingRepository } from "./tracking-repository";

const invalid = () => new DeliveryError("invalid_input", "Dati della posizione non validi.");
const uuid = (value: unknown): value is string => typeof value === "string"
  && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const identifier = (value: unknown): value is string => typeof value === "string" && value.length > 0
  && value.length <= 200 && value === value.trim() && !value.includes("\0");
const vehicle = (value: unknown): value is DeliveryVehicle => DELIVERY_VEHICLES.some(mode => mode === value);
const between = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

function body(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

function selection(value: unknown): SelectDeliveryTracking {
  const { expectedVersion, version, orderId, vehicle: mode, ...extra } = body(value);
  if (Object.keys(extra).length || (expectedVersion !== null && !uuid(expectedVersion)) || !uuid(version)) throw invalid();
  if (orderId === null && mode === undefined) return { expectedVersion, version, orderId };
  if (!identifier(orderId) || !vehicle(mode)) throw invalid();
  return { expectedVersion, version, orderId, vehicle: mode };
}

function position(value: unknown): RiderPositionSample {
  const { version, sequence, latitude, longitude, accuracy, ...extra } = body(value);
  if (Object.keys(extra).length || !uuid(version) || !between(sequence, 1, 2_147_483_647) || !Number.isInteger(sequence)
    || !between(latitude, -90, 90) || !between(longitude, -180, 180) || !between(accuracy, 0, 100)) throw invalid();
  return { version, sequence, latitude, longitude, accuracy };
}

export function registerDeliveryTrackingRoutes(app: FastifyInstance, options: {
  pool: Pool;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  now?: () => Date;
}): void {
  const tracking = createDeliveryTrackingRepository(options.pool, options.now);
  const riderPath = "/v1/pilot/rider/tracking";
  async function noStore(_request: FastifyRequest, reply: FastifyReply): Promise<void> {
    reply.header("cache-control", "no-store");
  }
  async function authenticate(request: FastifyRequest): Promise<IndividualActor> {
    const actor = await options.authenticate(request);
    if (!actor) throw new DeliveryError("unauthorized", "Accedi per continuare.");
    return actor;
  }
  function authorizeWrite(request: FastifyRequest): void {
    const origin = request.headers["x-pizzaos-origin"];
    if (typeof origin === "string" && request.headers.origin !== origin) {
      throw new DeliveryError("forbidden", "Origine richiesta non consentita.");
    }
  }
  app.get(riderPath, { onRequest: noStore }, async request => tracking.rider(await authenticate(request), sessionCookie(request)));
  app.put(riderPath, { onRequest: noStore, bodyLimit: 1024 }, async request => {
    authorizeWrite(request);
    return tracking.select(await authenticate(request), sessionCookie(request), selection(request.body));
  });
  app.post(`${riderPath}/position`, { onRequest: noStore, bodyLimit: 1024 }, async (request, reply) => {
    authorizeWrite(request);
    await tracking.publish(await authenticate(request), sessionCookie(request), position(request.body));
    return reply.code(204).send();
  });
  app.get<{ Params: { id: string } }>("/v1/pilot/orders/:id/tracking", { onRequest: noStore }, async request => {
    if (!identifier(request.params.id)) throw invalid();
    return tracking.customer(await authenticate(request), request.params.id);
  });
}
