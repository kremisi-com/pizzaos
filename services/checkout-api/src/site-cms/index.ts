import { notifyLead } from "./notify-lead";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import sharp from "sharp";
import { z } from "zod";
import type { IndividualActor } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import { event, lead, mutation, parse } from "./validation";
import { change, readPublishedSite, version } from "./versions";
import { leadsPage, historyPage, consoleState, recordEvent, recordLead } from "./acquisition";

export { readPublishedSite, lockedPublishedSite } from "./versions";
export { recordSiteRegistration } from "./acquisition";

async function transaction<T>(pool: Pool, operation: (db: PoolClient) => Promise<T>, readonly = false) {
  const db = await pool.connect();
  try {
    await db.query(readonly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    const result = await operation(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

async function convert(raw: unknown) {
  const { dataUrl } = parse(
    z.strictObject({ dataUrl: z.string().regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/) }),
    raw,
  );
  const bytes = Buffer.from(dataUrl.split(",")[1], "base64");
  try {
    if (bytes.length > 1048576) throw Error();
    const image = sharp(bytes, { limitInputPixels: 16_000_000 });
    const { format } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format)) throw Error();
    return await image
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .webp()
      .toBuffer();
  } catch {
    throw new OrderingError("invalid_input", "Immagine non valida o troppo grande.");
  }
}
export function registerSiteRoutes(
  app: FastifyInstance,
  options: {
    pool: Pool;
    superadminEmails: readonly string[];
    mailEndpoint?: string;
    mediaOrigin?: string;
    authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  },
) {
  const { pool } = options;
  async function admin(request: FastifyRequest) {
    const actor = await options.authenticate(request);
    if (!actor || !options.superadminEmails.includes(actor.email.toLowerCase()))
      throw new OrderingError("forbidden", "Funzione riservata al superadmin.");
    return actor.email;
  }
  app.get("/v1/site", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return readPublishedSite(pool);
  });
  app.post("/v1/site/leads", { bodyLimit: 32768 }, async (request) => {
    const input = parse(lead, request.body);
    const inserted = await transaction(pool, (db) => recordLead(db, input));
    if (inserted && options.mailEndpoint && !(await notifyLead(input, options.mailEndpoint))) {
      request.log.warn("Notifica email del contatto non confermata");
    }
    return { ok: true };
  });
  app.post("/v1/site/events", { bodyLimit: 16384 }, async (request) => {
    await recordEvent(pool, parse(event, request.body));
    return { ok: true };
  });
  const path = "/v1/pilot/platform/site";
  app.get(path, async (request, reply) => {
    reply.header("cache-control", "no-store");
    await admin(request);
    return transaction(pool, consoleState, true);
  });
  app.get<{ Querystring: { revision: string } }>(path + "/version", async (request, reply) => {
    reply.header("cache-control", "no-store");
    await admin(request);
    return version(pool, Number(request.query.revision));
  });
  app.get<{ Querystring: { before: string } }>(path + "/leads", async (request, reply) => {
    reply.header("cache-control", "no-store");
    await admin(request);
    return leadsPage(pool, parse(z.string().max(120), request.query.before));
  });
  app.get<{ Querystring: { before: string } }>(path + "/history", async (request, reply) => {
    reply.header("cache-control", "no-store");
    await admin(request);
    return historyPage(pool, parse(z.int().positive().max(2147483647), Number(request.query.before)));
  });
  app.post(path, { bodyLimit: 1024 * 1024 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    const author = await admin(request);
    const input = parse(mutation, request.body);
    return transaction(pool, async (db) => {
      await change(db, input, author);
      return consoleState(db);
    });
  });
  app.post(path + "/image", { bodyLimit: 1450000 }, async (request) => {
    await admin(request);
    const bytes = await convert(request.body);
    const id = createHash("sha256").update(bytes).digest("hex");
    await pool.query("INSERT INTO pizzaos_site_images(id,image) VALUES ($1,$2) ON CONFLICT DO NOTHING", [
      id,
      bytes,
    ]);
    const origin = options.mediaOrigin ?? "http://localhost:" + request.port;
    return { url: new URL("/v1/site/images/" + id, origin).href };
  });
  app.get<{ Params: { id: string } }>("/v1/site/images/:id", async (request, reply) => {
    const image = (
      await pool.query<{ image: Buffer }>("SELECT image FROM pizzaos_site_images WHERE id=$1", [
        request.params.id,
      ])
    ).rows[0];
    if (!image) return reply.code(404).send();
    return reply
      .type("image/webp")
      .header("x-content-type-options", "nosniff")
      .header("cache-control", "public,max-age=31536000,immutable")
      .send(image.image);
  });
}
