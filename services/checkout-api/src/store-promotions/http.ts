import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { IndividualActor, IndividualLine, StorePromotionCreation, StorePromotionMutation } from "@pizzaos/domain";
import type { StorePromotionsService } from "./index";
import type { ImageGenerationService } from "../image-generation/contract";
import type { GroupAccess } from "../group/group-service";
import { MENU_IMAGE_BODY_LIMIT, validMenuImage, type MenuImages } from "../menu-images";
import { OrderingError } from "../ordering-service";
import { isMonthlyOfferId } from "./state";
export function offerGuestCapability(request: FastifyRequest): string | undefined {
  const raw = request.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith("pizzaos-group-access="))?.slice("pizzaos-group-access=".length);
  try { const value = raw && decodeURIComponent(raw); return value && /^[A-Za-z0-9_-]{32,100}$/.test(value) ? value : undefined; } catch { return undefined; }
}
export function registerStorePromotionRoutes(app: FastifyInstance, options: { offers: StorePromotionsService; authenticate(request: FastifyRequest): Promise<IndividualActor | null>; images?: MenuImages; generation?: ImageGenerationService }): void {
  const base = "/v1/pilot/stores/:id/offers";
  async function access(request: FastifyRequest, reply: FastifyReply): Promise<GroupAccess> {
    let capability = offerGuestCapability(request);
    if (!capability) { capability = randomBytes(32).toString("base64url"); reply.header("set-cookie", `pizzaos-group-access=${capability}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${String(request.headers["x-pizzaos-origin"]).startsWith("https:") ? "; Secure" : ""}`); }
    return { actor: await options.authenticate(request), capability };
  }
  app.register(async routes => {
    routes.addHook("onRequest", async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (request.method !== "GET") {
        const canonical = request.headers["x-pizzaos-origin"];
        if (typeof canonical !== "string" || request.headers.origin !== canonical) throw new OrderingError("forbidden", "Origine non consentita.");
        try { if (new URL(canonical).origin !== canonical) throw new Error("origin"); } catch { throw new OrderingError("forbidden", "Origine non consentita."); }
      }
    });
    routes.get<{ Params: { id: string } }>(base, request => options.offers.list(request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/schedule`, request => options.offers.schedule(request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/awards`, async request => options.offers.awards(await options.authenticate(request), request.params.id));
    routes.get<{ Params: { id: string } }>(`${base}/admin`, async request => options.offers.adminList(await options.authenticate(request), request.params.id));
    routes.post<{ Params: { id: string }; Body: StorePromotionCreation }>(`${base}/admin`, async request => options.offers.create(await options.authenticate(request), request.params.id, request.body));
    routes.patch<{ Params: { id: string; promotionId: string }; Body: StorePromotionMutation }>(`${base}/:promotionId/admin`, async request => options.offers.save(await options.authenticate(request), request.params.id, request.params.promotionId, request.body));
    routes.post<{ Params: { id: string; promotionId: string }; Body: { revision: number } }>(`${base}/:promotionId/publish`, async request => options.offers.publish(await options.authenticate(request), request.params.id, request.params.promotionId, request.body));
    routes.post<{ Params: { id: string; promotionId: string }; Body: { revision: number } }>(`${base}/:promotionId/suspend`, async request => options.offers.suspend(await options.authenticate(request), request.params.id, request.params.promotionId, request.body));
    routes.put<{ Params: { id: string }; Body: { expected: string[]; value: string[] } }>(`${base}/order`, async request => options.offers.reorder(await options.authenticate(request), request.params.id, request.body));
    routes.get<{ Params: { id: string; promotionId: string } }>(`${base}/:promotionId/destination`, request => options.offers.destination(request.params.id, request.params.promotionId));
    routes.get<{ Params: { id: string; promotionId: string } }>(`${base}/:promotionId/context`, async request => {
      const { id, promotionId } = request.params;
      return options.offers.context(id, promotionId, isMonthlyOfferId(promotionId) ? await options.authenticate(request) : null);
    });
    routes.post<{ Params: { id: string; promotionId: string }; Body: { requestId: string; expectedRevision: number; expectedCatalogRevision: string; line: IndividualLine; groupId?: string } }>(`${base}/:promotionId/activate`, async (request, reply) => options.offers.activate(await access(request, reply), request.params.id, request.params.promotionId, request.body));
    routes.get<{ Params: { id: string; activationId: string } }>("/v1/pilot/stores/:id/offer-activations/:activationId/context", async (request, reply) => options.offers.activationContext(await access(request, reply), request.params.id, request.params.activationId));
    routes.post<{ Params: { id: string }; Body: Buffer }>("/v1/pilot/stores/:id/offer-images", { bodyLimit: MENU_IMAGE_BODY_LIMIT }, async request => {
      await options.offers.imageAccess(await options.authenticate(request), request.params.id);
      if (!options.images) throw new OrderingError("service_unavailable", "Caricamento immagine non disponibile.");
      const type = request.headers["content-type"]?.split(";", 1)[0]?.trim() ?? "";
      if (!Buffer.isBuffer(request.body) || !await validMenuImage({ type, bytes: request.body })) throw new OrderingError("invalid_input", "Scegli JPEG, PNG o WebP fino a 2 MB.");
      return { imageId: await options.images.save(request.params.id, { type, bytes: request.body }) };
    });
    routes.get<{ Params: { id: string; imageId: string } }>("/v1/pilot/stores/:id/offer-images/:imageId", async (request, reply) => {
      await options.offers.imageAccess(await options.authenticate(request), request.params.id, request.params.imageId);
      const image = await options.images?.get(request.params.id, request.params.imageId); if (!image) throw new OrderingError("not_found", "Immagine non trovata.");
      return reply.type(image.type).header("x-content-type-options", "nosniff").header("cache-control", "no-store").send(image.bytes);
    });
    if (options.generation) {
      const generation = options.generation; const path = "/v1/pilot/stores/:id/offer-image-generation";
      const outward = (value: Awaited<ReturnType<ImageGenerationService["get"]>>) => {
        if (!value.draftId.startsWith("offer:")) throw new OrderingError("not_found", "Generazione della promozione non trovata.");
        return { ...value, draftId: value.draftId.slice(6) };
      };
      routes.post<{ Params: { id: string }; Body: Parameters<ImageGenerationService["start"]>[2] }>(path, async request => {
        if (!request.body || typeof request.body !== "object" || Array.isArray(request.body) || typeof request.body.draftId !== "string") throw new OrderingError("invalid_input", "Richiesta di generazione non valida.");
        return outward(await generation.start(await options.authenticate(request), request.params.id, { ...request.body, draftId: `offer:${request.body.draftId}` }));
      });
      routes.get<{ Params: { id: string }; Querystring: { draftId: string; productId: string } }>(`${path}/latest`, async request => { const result = await generation.latest(await options.authenticate(request), request.params.id, `offer:${request.query.draftId}`, request.query.productId); return result ? outward(result) : null; });
      routes.get<{ Params: { id: string; requestId: string } }>(`${path}/:requestId`, async request => outward(await generation.get(await options.authenticate(request), request.params.id, request.params.requestId)));
    }
  });
}
