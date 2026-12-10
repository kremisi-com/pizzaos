import { TIP_LEDGER_STATUSES, TIP_RECIPIENTS, type IndividualActor, type TipLedgerFilters, type TipRecipient } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { OrderingError } from "../ordering-service";
import { isTipId, type DeliveryTipService } from "./service";

const invalid = () => new OrderingError("invalid_input", "Controlla i dati della mancia.");

function values(value: unknown, fields: string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const actual = value as Record<string, unknown>;
  if (Object.keys(actual).some(key => !fields.includes(key))) throw invalid();
  return actual;
}

function identifier(value: string) {
  if (!value || value.length > 200 || value.includes("\0") || value !== value.trim()) throw invalid();
  return value;
}

function ledgerFilters(value: unknown): TipLedgerFilters {
  const { riderId, status, cursor } = values(value, ["riderId", "status", "cursor"]);
  if ((riderId !== undefined && typeof riderId !== "string") || (cursor !== undefined && !isTipId(cursor))) throw invalid();
  const match = TIP_LEDGER_STATUSES.find(option => option === status);
  if (status !== undefined && !match) throw invalid();
  return { riderId: riderId === undefined ? undefined : identifier(riderId), status: match, cursor };
}

export function registerDeliveryTipRoutes(app: FastifyInstance, options: {
  tips: DeliveryTipService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
}) {
  const customer = "/v1/pilot/orders/:id/tip";
  const ledger = "/v1/pilot/stores/:id/tips";
  const { tips } = options;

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
    routes.get<{ Params: { id: string } }>(customer, request => actor(request).then(user => tips.read(user, identifier(request.params.id))));
    routes.post<{ Params: { id: string } }>(customer, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      const { amountCents, recipient } = values(request.body, ["amountCents", "recipient"]);
      if (typeof amountCents !== "number" || !TIP_RECIPIENTS.some(option => option === recipient)) throw invalid();
      return tips.start(user, identifier(request.params.id), { amountCents, recipient: recipient as TipRecipient });
    });
    routes.post<{ Params: { id: string } }>(`${customer}/reconcile`, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      values(request.body, []);
      return tips.reconcile(user, identifier(request.params.id));
    });
    routes.post<{ Params: { id: string } }>(`${customer}/cancel`, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      const { tipId } = values(request.body, ["tipId"]);
      if (!isTipId(tipId)) throw invalid();
      return tips.cancel(user, identifier(request.params.id), tipId);
    });
    routes.get<{ Params: { id: string } }>(ledger, async request => tips.list(await actor(request), identifier(request.params.id), ledgerFilters(request.query)));
    routes.get<{ Params: { id: string; tipId: string } }>(`${ledger}/:tipId`, async request => {
      const user = await actor(request);
      if (!isTipId(request.params.tipId)) throw invalid();
      return tips.ledgerEntry(user, identifier(request.params.id), request.params.tipId);
    });
    routes.post<{ Params: { id: string; tipId: string } }>(`${ledger}/:tipId/settle`, { bodyLimit: 1024 }, async request => {
      const user = await actor(request, true);
      const { expectedRevision } = values(request.body, ["expectedRevision"]);
      if (!isTipId(request.params.tipId) || typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw invalid();
      return tips.settle(user, identifier(request.params.id), request.params.tipId, expectedRevision);
    });
  });
}
