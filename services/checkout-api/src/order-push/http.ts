import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor, PushSubscriptionData } from "@pizzaos/domain";
import type { OrderPushService, PushContext } from "./index";
import { OrderingError } from "../ordering-service";

export function registerOrderPushRoutes(app: FastifyInstance, options: {
  push: OrderPushService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  sessionId(request: FastifyRequest): string;
}) {
  async function context(request: FastifyRequest): Promise<PushContext> {
    const origin = request.headers["x-pizzaos-origin"];
    if (typeof origin !== "string" || request.method !== "GET" && request.headers.origin !== origin) throw new OrderingError("forbidden", "Origine richiesta non consentita.");
    return { rider: request.url.startsWith("/v1/pilot/rider/"), actor: await options.authenticate(request), origin, sessionId: options.sessionId(request) };
  }
  function fields(value: unknown, keys: string[]): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) throw new OrderingError("invalid_input", "Controlla i dati delle notifiche.");
    return value as Record<string, unknown>;
  }
  function marketing(request: FastifyRequest) {
    const { purpose } = request.query as Record<string, unknown>;
    if (purpose === undefined) return false;
    if (purpose !== "marketing" || request.url.startsWith("/v1/pilot/rider/")) throw new OrderingError("invalid_input", "Scopo notifiche non valido.");
    return true;
  }
  async function mutationContext(request: FastifyRequest, body: Record<string, unknown>) {
    const current = await context(request);
    if (marketing(request) && current.actor && current.actor.id !== body.expectedCustomerId) {
      throw new OrderingError("forbidden", "Account cambiato. Ricarica le preferenze.");
    }
    return current;
  }
  function string(value: unknown, max = 4096): string {
    if (typeof value !== "string" || !value || value.length > max) throw new OrderingError("invalid_input", "Controlla i dati delle notifiche.");
    return value;
  }
  for (const base of ["/v1/pilot/push", "/v1/pilot/rider/push"]) {
  app.get(base, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const query = fields(request.query, ["storeId", "endpoint", "purpose"]);
    return options.push.configuration(await context(request), string(query.storeId, 200), query.endpoint === undefined ? undefined : string(query.endpoint), marketing(request));
  });
  app.post(base + "/subscriptions", { bodyLimit: 8192 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const body = fields(request.body, ["storeId", "subscription", ...(marketing(request) ? ["expectedCustomerId"] : [])]);
    const input = fields(body.subscription, ["endpoint", "keys"]); const keys = fields(input.keys, ["p256dh", "auth"]);
    const subscription: PushSubscriptionData = { endpoint: string(input.endpoint), keys: { p256dh: string(keys.p256dh, 100), auth: string(keys.auth, 100) } };
    await options.push.subscribe(await mutationContext(request, body), string(body.storeId, 200), subscription, marketing(request));
    return reply.code(204).send();
  });
  app.post(base + "/unsubscribe", { bodyLimit: 8192 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const body = fields(request.body, ["storeId", "endpoint", ...(marketing(request) ? ["expectedCustomerId"] : [])]);
    await options.push.unsubscribe(await mutationContext(request, body), string(body.storeId, 200), string(body.endpoint), marketing(request));
    return reply.code(204).send();
  });
  }
}
