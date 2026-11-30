import { STORE_LOGO_MAX_BYTES } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import type { MenuImages } from "./menu-images";
import { OrderingError } from "./ordering-service";
import { optimizeStoreLogo } from "./store-logo-image";

export function registerStoreLogoRoutes(app: FastifyInstance, options: {
  service: OrderingService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  menuImages?: MenuImages;
}) {
  const { service, authenticate, menuImages } = options;
  const path = "/v1/pilot/stores/:id/logo-images";
  app.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: STORE_LOGO_MAX_BYTES }, (_request, body, done) => done(null, body));
  async function operator(request: FastifyRequest, storeId: string) {
    if (!service.menu) throw new OrderingError("service_unavailable", "Caricamento logo non disponibile.");
    await service.menu.imageAccess(await authenticate(request), storeId);
  }
  app.post<{ Params: { id: string }; Body: Buffer }>(path, { bodyLimit: STORE_LOGO_MAX_BYTES }, async request => {
    const { id } = request.params;
    await operator(request, id);
    if (!menuImages) throw new OrderingError("service_unavailable", "Caricamento logo non disponibile.");
    if (!Buffer.isBuffer(request.body)) throw new OrderingError("invalid_input", "Logo non valido.");
    const image = await optimizeStoreLogo({ type: request.headers["content-type"]?.split(";", 1)[0]?.trim() ?? "", bytes: request.body });
    if (!image) throw new OrderingError("invalid_input", "Scegli un logo PNG, JPEG o WebP valido, fino a 5 MB.");
    return { id: await menuImages.save(id, image) };
  });
  app.get<{ Params: { id: string; imageId: string } }>(`${path}/:imageId`, async (request, reply) => {
    const { id, imageId } = request.params;
    const active = (await service.catalog(id, null)).logoImageId === imageId;
    if (!active) await operator(request, id);
    const image = await menuImages?.get(id, imageId);
    if (!image) throw new OrderingError("not_found", "Logo non trovato.");
    return reply.type(image.type).header("x-content-type-options", "nosniff")
      .header("cache-control", active ? "public, max-age=300" : "no-store").send(image.bytes);
  });
}
