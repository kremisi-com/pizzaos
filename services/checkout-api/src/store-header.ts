import { STORE_LOGO_MAX_BYTES } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor } from "@pizzaos/domain";
import type { OrderingService } from "./ordering-contract";
import type { MenuImages } from "./menu-images";
import { OrderingError } from "./ordering-service";
import { optimizeStoreHeader } from "./store-header-image";

export function registerStoreHeaderRoutes(app: FastifyInstance, options: {
  service: OrderingService;
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  menuImages?: MenuImages;
}) {
  const { service, authenticate, menuImages } = options;
  const path = "/v1/pilot/stores/:id/header-images";
  async function operator(actor: IndividualActor | null, storeId: string) {
    if (!service.menu) throw new OrderingError("service_unavailable", "Caricamento immagine header non disponibile.");
    await service.menu.imageAccess(actor, storeId);
  }
  app.post<{ Params: { id: string }; Body: Buffer }>(path, { bodyLimit: STORE_LOGO_MAX_BYTES }, async request => {
    const { id } = request.params;
    await operator(await authenticate(request), id);
    if (!menuImages) throw new OrderingError("service_unavailable", "Caricamento immagine header non disponibile.");
    if (!Buffer.isBuffer(request.body)) throw new OrderingError("invalid_input", "Immagine header non valida.");
    const image = await optimizeStoreHeader({ type: request.headers["content-type"]?.split(";", 1)[0]?.trim() ?? "", bytes: request.body });
    if (!image) throw new OrderingError("invalid_input", "Scegli un’immagine header PNG, JPEG o WebP valido, fino a 5 MB.");
    return { id: await menuImages.save(id, image) };
  });
  app.get<{ Params: { id: string; imageId: string } }>(`${path}/:imageId`, async (request, reply) => {
    const { id, imageId } = request.params;
    const actor = await authenticate(request);
    if ((await service.catalog(id, actor)).headerImageId !== imageId) await operator(actor, id);
    const image = await menuImages?.get(id, imageId);
    if (!image) throw new OrderingError("not_found", "Immagine header non trovata.");
    return reply.type(image.type).header("x-content-type-options", "nosniff")
      .header("cache-control", "no-store").send(image.bytes);
  });
}
