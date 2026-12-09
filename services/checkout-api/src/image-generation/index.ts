import { createHash } from "node:crypto";
import { meterAiRequest } from "../ai-usage";
import sharp from "sharp";
import type { PoolClient } from "pg";
import { PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX, type IndividualActor, type MenuImageGeneration, type StartMenuImageGeneration } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import { validMenuImage } from "../menu-images";
import type { ImageGenerationOptions, ImageGenerationService } from "./contract";
import { imageGenerationPrompt } from "./prompt";
import { ImageGenerationProviderError } from "./provider";
export type { ImageGenerationContext, ImageGenerationOptions, ImageGenerationProvider, ImageGenerationService } from "./contract";

const staleMs = 10 * 60_000;
const uncertainMessage = "Esito della generazione non verificabile. La richiesta potrebbe essere già stata elaborata; una nuova generazione può consumare altri crediti.";
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
interface Row {
  id: string; store_id: string; draft_id: string; product_id: string; input_hash: string; prompt: string;
  actor: IndividualActor; source_image_id: string | null; image_id: string | null;
  status: MenuImageGeneration["status"]; message: string | null; created_at: Date | string; updated_at: Date | string;
}
function invalid(message = "Controlla i dati per generare l’immagine."): never { throw new OrderingError("invalid_input", message); }
function identifier(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 200 && value.trim() === value
    && !["__proto__", "prototype", "constructor"].includes(value);
}
function generationContextId(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX)
    ? identifier(value.slice(PUBLISHED_MENU_IMAGE_CONTEXT_PREFIX.length))
    : identifier(value);
}
function cleanInput(value: StartMenuImageGeneration): StartMenuImageGeneration {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !["requestId", "draftId", "productId", "sourceImageId", "instructions"].includes(key))
    || typeof value.requestId !== "string" || !uuid.test(value.requestId)
    || !generationContextId(value.draftId) || !identifier(value.productId)
    || value.sourceImageId !== undefined && !identifier(value.sourceImageId)
    || value.instructions !== undefined && (typeof value.instructions !== "string" || value.instructions.length > 1000)) invalid();
  return { requestId: value.requestId.toLowerCase(), draftId: value.draftId, productId: value.productId,
    ...(value.sourceImageId === undefined ? {} : { sourceImageId: value.sourceImageId }), instructions: value.instructions?.trim() ?? "" };
}

export function createImageGenerationService(options: ImageGenerationOptions): ImageGenerationService {
  const now = options.now ?? (() => new Date());
  function dto(row: Row): MenuImageGeneration {
    const stale = ["queued", "running"].includes(row.status) && now().getTime() - new Date(row.updated_at).getTime() >= staleMs;
    return { id: row.id, draftId: row.draft_id, productId: row.product_id, status: stale ? "uncertain" : row.status,
      createdAt: new Date(row.created_at).toISOString(), ...(row.image_id ? { imageId: row.image_id } : {}),
      ...(row.source_image_id ? { sourceImageId: row.source_image_id } : {}),
      ...(stale ? { message: uncertainMessage } : row.message ? { message: row.message } : {}) };
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await options.pool.connect();
    try { await client.query("BEGIN"); await client.query("SET LOCAL statement_timeout = '10s'"); const result = await work(client); await client.query("COMMIT"); return result; }
    catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  async function requireActor(actor: IndividualActor | null, storeId: string): Promise<void> {
    if (!actor) throw new OrderingError("unauthorized", "Accedi per generare immagini.");
    if (!identifier(storeId)) invalid();
    await options.authorize(actor, storeId);
  }
  return {
    async start(actor, storeId, untrusted) {
      await requireActor(actor, storeId);
      const input = cleanInput(untrusted);
      const hash = createHash("sha256").update(JSON.stringify({ storeId, ...input })).digest("hex");
      function existingResult(row: Row): MenuImageGeneration {
        if (row.input_hash !== hash || row.store_id !== storeId) throw new OrderingError("revision_conflict", "Questa richiesta identifica già una generazione diversa.");
        return dto(row);
      }
      async function existingRequest(): Promise<Row | undefined> {
        return (await options.pool.query<Row>("SELECT * FROM ordering_menu_image_generations WHERE id=$1", [input.requestId])).rows[0];
      }
      const previous = await existingRequest();
      if (previous) return existingResult(previous);
      // Prepare through public callbacks before reserving a connection: these callbacks may use this same bounded pool.
      let prompt: string;
      try {
        if (options.provider.available === false) {
          throw new OrderingError("service_unavailable", "Generazione immagini non configurata. Contatta l’amministratore.");
        }
        if (input.sourceImageId) {
          const owns = options.images.owns ? await options.images.owns(storeId, input.sourceImageId) : Boolean(await options.images.get(storeId, input.sourceImageId));
          if (!owns) invalid("La foto di riferimento non appartiene a questa sede.");
          const source = await options.images.get(storeId, input.sourceImageId);
          if (!source || !await validMenuImage(source)) invalid("La foto di riferimento non è valida.");
        }
        const context = await options.loadContext(actor, storeId, input.draftId, input.productId);
        if (!context.title.trim()) invalid("Inserisci il nome del prodotto prima di generare.");
        prompt = imageGenerationPrompt(context, input.instructions ?? "", Boolean(input.sourceImageId));
      } catch (error) {
        // A concurrent identical start may have committed while preparing, even if its product has since disappeared.
        const committed = await existingRequest();
        if (committed) return existingResult(committed);
        throw error;
      }
      return transaction(async client => {
        // The global ID lock also serializes an ID reused against a different resource.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`image-id:${input.requestId}`]);
        const existing = (await client.query<Row>("SELECT * FROM ordering_menu_image_generations WHERE id=$1", [input.requestId])).rows[0];
        if (existing) return existingResult(existing);
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [JSON.stringify(["image-product", storeId, input.draftId, input.productId])]);
        const clock = now();
        await client.query("UPDATE ordering_menu_image_generations SET status='uncertain',message=$4 WHERE store_id=$1 AND draft_id=$2 AND product_id=$3 AND status IN ('queued','running') AND updated_at <= $5",
          [storeId, input.draftId, input.productId, uncertainMessage, new Date(clock.getTime() - staleMs)]);
        const active = await client.query("SELECT id FROM ordering_menu_image_generations WHERE store_id=$1 AND draft_id=$2 AND product_id=$3 AND status IN ('queued','running')", [storeId, input.draftId, input.productId]);
        if (active.rowCount) throw new OrderingError("revision_conflict", "Una generazione è già in corso per questo prodotto. Recupera il risultato prima di riprovare.");
        const inserted = (await client.query<Row>(`INSERT INTO ordering_menu_image_generations
          (id,store_id,draft_id,product_id,input_hash,prompt,actor,source_image_id,status,created_at,updated_at)
          VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,'queued',$9,$9) RETURNING *`,
        [input.requestId, storeId, input.draftId, input.productId, hash, prompt, JSON.stringify(actor), input.sourceImageId ?? null, clock])).rows[0];
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([options.admit(input.requestId), new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Admission timed out")), 3000);
          })]);
        } catch { throw new OrderingError("service_unavailable", "Avvio della generazione non confermato. Recupera lo stato prima di riprovare."); }
        finally { if (timer) clearTimeout(timer); }
        return dto(inserted);
      });
    },
    async get(actor, storeId, id) {
      await requireActor(actor, storeId);
      if (!uuid.test(id)) invalid();
      const row = (await options.pool.query<Row>("SELECT * FROM ordering_menu_image_generations WHERE id=$1 AND store_id=$2", [id, storeId])).rows[0];
      if (!row) throw new OrderingError("not_found", "Generazione non trovata.");
      return dto(row);
    },
    async latest(actor, storeId, draftId, productId) {
      await requireActor(actor, storeId);
      if (!generationContextId(draftId) || !identifier(productId)) invalid();
      const row = (await options.pool.query<Row>("SELECT * FROM ordering_menu_image_generations WHERE store_id=$1 AND draft_id=$2 AND product_id=$3 ORDER BY created_at DESC,id DESC LIMIT 1", [storeId, draftId, productId])).rows[0];
      return row ? dto(row) : null;
    },
    async run(id) {
      if (!uuid.test(id)) invalid();
      const exists = (await options.pool.query<Row>("SELECT * FROM ordering_menu_image_generations WHERE id=$1", [id])).rows[0];
      if (!exists) throw new ImageGenerationNotVisibleError();
      if (exists.status !== "queued") return;
      const claimedAt = now();
      const claim = (await options.pool.query<Row>(`UPDATE ordering_menu_image_generations SET
        status=CASE WHEN updated_at <= $3 THEN 'uncertain' ELSE 'running' END,
        message=CASE WHEN updated_at <= $3 THEN $4 ELSE NULL END,updated_at=$2
        WHERE id=$1 AND status='queued' RETURNING *`,
      [id, claimedAt, new Date(claimedAt.getTime() - staleMs), uncertainMessage])).rows[0];
      if (!claim || claim.status !== "running") return;
      try {
        await options.authorize(claim.actor, claim.store_id);
        const source = claim.source_image_id ? await options.images.get(claim.store_id, claim.source_image_id) : undefined;
        if (claim.source_image_id && !source) throw new ImageGenerationProviderError("La foto di riferimento non è più disponibile.");
        const meter = meterAiRequest(options.pool, { id, storeId: claim.store_id, provider: "openai",
          action: claim.draft_id.startsWith("offer:") ? "promotion_image" : "menu_image" }, now);
        let image = await options.provider.generate({ prompt: claim.prompt, ...(source ? { source } : {}), meter });
        if (!await validMenuImage(image)) throw new ImageGenerationProviderError("Il risultato della generazione non è un’immagine valida.", true);
        if (image.type !== "image/webp") {
          image = { type: "image/webp", bytes: await sharp(image.bytes).rotate().webp({ quality: 85 }).toBuffer() };
          if (!await validMenuImage(image)) throw new ImageGenerationProviderError("Il risultato della generazione supera i limiti consentiti.", true);
        }
        const imageId = await options.images.save(claim.store_id, image);
        const finished = now();
        await options.pool.query(`UPDATE ordering_menu_image_generations SET
          status=CASE WHEN updated_at <= $4 THEN 'uncertain' ELSE 'succeeded' END,
          image_id=CASE WHEN updated_at <= $4 THEN NULL ELSE $2 END,
          message=CASE WHEN updated_at <= $4 THEN $5 ELSE NULL END,updated_at=$3
          WHERE id=$1 AND status='running'`, [id, imageId, finished, new Date(finished.getTime() - staleMs), uncertainMessage]);
      } catch (error) {
        const known = error instanceof ImageGenerationProviderError;
        const unauthorized = error instanceof OrderingError && ["unauthorized", "forbidden", "not_found"].includes(error.code);
        const uncertain = known ? error.uncertain : !unauthorized;
        const message = known ? error.message : unauthorized ? "Non hai più accesso alla sede per questa generazione." : uncertainMessage;
        const finished = now();
        await options.pool.query(`UPDATE ordering_menu_image_generations SET
          status=CASE WHEN updated_at <= $5 THEN 'uncertain' ELSE $2 END,
          message=CASE WHEN updated_at <= $5 THEN $6 ELSE $3 END,updated_at=$4
          WHERE id=$1 AND status='running'`, [id, uncertain ? "uncertain" : "failed", message, finished, new Date(finished.getTime() - staleMs), uncertainMessage]);
      }
    }
  };
}

/** A dispatcher may begin before its admitting transaction commits. No row means no provider call. */
export class ImageGenerationNotVisibleError extends Error {
  constructor() { super("Generazione non ancora visibile."); this.name = "ImageGenerationNotVisibleError"; }
}
