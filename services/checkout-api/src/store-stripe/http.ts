import type { IndividualActor } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { OrderingError } from "../ordering-error";
import type { StoreStripeService } from "./service";

const invalid = () => new OrderingError("invalid_input", "Controlla i dati del collegamento Stripe.");

function values(value: unknown, fields: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const actual = value as Record<string, unknown>;
  if (Object.keys(actual).some(key => !fields.includes(key))) throw invalid();
  return actual;
}

function storeId(value: string): string {
  if (!value || value.length > 200 || value.includes("\0") || value !== value.trim()) throw invalid();
  return value;
}

function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw invalid();
  return value;
}

export function registerStoreStripeRoutes(app: FastifyInstance, options: {
  service: StoreStripeService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  origins: readonly string[];
}) {
  const root = "/v1/pilot/stores/:storeId/stripe";
  const { service } = options;

  async function actor(request: FastifyRequest, write = false) {
    const origin = request.headers["x-pizzaos-origin"];
    if (write && typeof origin === "string" && request.headers.origin !== origin) {
      throw new OrderingError("forbidden", "Origine richiesta non consentita.");
    }
    const user = await options.authenticate(request);
    if (!user) throw new OrderingError("unauthorized", "Accedi per continuare.");
    return user;
  }

  return app.register(async routes => {
    routes.addHook("onRequest", async (_request, reply) => { reply.header("cache-control", "no-store"); });
    routes.get<{ Params: { storeId: string } }>(root, async request =>
      service.read(await actor(request), storeId(request.params.storeId)));

    routes.post<{ Params: { storeId: string } }>(`${root}/reconcile`, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      values(request.body, []);
      return service.reconcile(user, storeId(request.params.storeId));
    });

    routes.patch<{ Params: { storeId: string } }>(root, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      const { enabled, expectedRevision } = values(request.body, ["enabled", "expectedRevision"]);
      if (typeof enabled !== "boolean") throw invalid();
      return service.setEnabled(user, storeId(request.params.storeId), { enabled, expectedRevision: revision(expectedRevision) });
    });

    routes.post<{ Params: { storeId: string } }>(`${root}/onboarding`, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      const { requestId } = values(request.body, ["requestId"]);
      if (typeof requestId !== "string" || !/^[a-zA-Z0-9-]{1,100}$/.test(requestId)) throw invalid();
      const origin = request.headers["x-pizzaos-origin"];
      if (typeof origin !== "string" || !options.origins.includes(origin)) {
        throw new OrderingError("forbidden", "Origine richiesta non consentita.");
      }
      return service.startOnboarding(user, storeId(request.params.storeId), { requestId }, origin);
    });

    routes.post<{ Params: { storeId: string } }>(`${root}/adopt`, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      const { expectedRevision, confirm } = values(request.body, ["expectedRevision", "confirm"]);
      if (typeof confirm !== "boolean") throw invalid();
      return service.adoptExisting(user, storeId(request.params.storeId), { expectedRevision: revision(expectedRevision), confirm });
    });
  });
}
