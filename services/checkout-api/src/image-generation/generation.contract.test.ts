// @vitest-environment node
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { IndividualActor, StartMenuImageGeneration } from "@pizzaos/domain";
import type { MenuImage, MenuImages } from "../menu-images";
import { OrderingError } from "../ordering-service";
import type { OrderingService } from "../ordering-contract";
import { buildOrderingApp } from "../http-app";
import type { ImageGenerationContext, ImageGenerationOptions } from "./contract";
import { createImageGenerationService } from "./index";
import { imageGenerationSchemaSql } from "./schema";
import { registerImageGenerationRoutes } from "./http";

const schema = `image_generation_contract_${randomUUID().replaceAll("-", "")}`;
let admin: Pool;
let pool: Pool;

beforeAll(async () => {
  const url = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!url || new URL(url).pathname !== "/pizzaos_individual_test"
    || !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) {
    throw new Error("Dedicated local pizzaos_individual_test PostgreSQL database required.");
  }
  admin = new Pool({ connectionString: url });
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString: url, options: `-c search_path=${schema},public`, max: 8 });
  await pool.query(imageGenerationSchemaSql);
  png.bytes = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#123456" } }).png().toBuffer();
});

afterAll(async () => {
  await pool?.end();
  if (admin) {
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});

const png: MenuImage = { type: "image/png", bytes: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") };
const actor: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };

function fixture() {
  const storeId = `store-${randomUUID()}`;
  const draftId = "draft";
  const productId = "product";
  let time = new Date("2026-12-04T12:00:00.000Z");
  const context: ImageGenerationContext = {
    title: "Bevanda in vetro", description: "Bottiglia da 33 cl", ingredients: ["Bevanda"], details: ["33 cl", "Bottiglia in vetro"],
    palette: { primary: "#123456", secondary: "#ABCDEF" }
  };
  const authorize = vi.fn(async (requestedActor: IndividualActor | null, requestedStore: string) => {
    if (!requestedActor) throw new OrderingError("unauthorized", "Accedi.");
    if (requestedActor.id !== actor.id || requestedStore !== storeId) throw new OrderingError("forbidden", "Accesso negato.");
  });
  const loadContext = vi.fn(async (_actor: IndividualActor | null, requestedStore: string, requestedDraft: string, requestedProduct: string) => {
    if (requestedStore !== storeId || requestedDraft !== draftId || requestedProduct !== productId) throw new OrderingError("not_found", "Prodotto assente.");
    return structuredClone(context);
  });
  const saved = new Map<string, MenuImage>();
  const images: MenuImages = {
    save: vi.fn(async (requestedStore, image) => {
      expect(requestedStore).toBe(storeId);
      saved.set("result-image", image);
      return "result-image";
    }),
    get: vi.fn(async (_store, id) => id === "source-image" ? png : saved.get(id) ?? null),
    owns: vi.fn(async (requestedStore, id) => requestedStore === storeId && (id === "source-image" || saved.has(id)))
  };
  const provider = { generate: vi.fn<ImageGenerationOptions["provider"]["generate"]>(async () => png) };
  const admit = vi.fn<ImageGenerationOptions["admit"]>(async () => undefined);
  const options: ImageGenerationOptions = { pool, authorize, loadContext, images, provider, admit, now: () => time };
  const service = createImageGenerationService(options);
  const input = (change: Partial<StartMenuImageGeneration> = {}): StartMenuImageGeneration => ({ requestId: randomUUID(), draftId, productId, ...change });
  return { storeId, draftId, productId, context, authorize, loadContext, images, provider, admit, options, service, input,
    advance(milliseconds: number) { time = new Date(time.getTime() + milliseconds); } };
}

function httpFixture(authenticatedActor: IndividualActor | null = actor) {
  const f = fixture();
  const unexpected = async (): Promise<never> => { throw new Error("Unrelated ordering operation called"); };
  const ordering: OrderingService = {
    session: unexpected, stores: unexpected, catalog: unexpected, quote: unexpected, checkout: unexpected, operatorQuote: unexpected, operatorOrder: unexpected, operatorContact: unexpected, recoverOperatorOrder: unexpected,
    orders: unexpected, reconcile: unexpected, action: unexpected, notes: unexpected, additionQuote: unexpected,
    additions: unexpected, searchStoreAddresses: unexpected, duplicateStore: unexpected, saveStore: unexpected, invite: unexpected,
    tick: unexpected, reconcileJob: unexpected
  };
  const authenticate = async () => authenticatedActor;
  const app = buildOrderingApp({ service: ordering, authenticate, authorizeProxy: () => true });
  registerImageGenerationRoutes(app, { generation: f.service, authenticate });
  const url = `/v1/pilot/stores/${f.storeId}/menu-image-generations`;
  const headers = { origin: "http://127.0.0.1:3702", "x-pizzaos-origin": "http://127.0.0.1:3702" };
  return { ...f, app, url, headers };
}

describe("generazione immagini: confine HTTP amministrativo", () => {
  it("restituisce 202 e letture no-store senza chiamare il provider", async () => {
    const f = httpFixture();
    try {
      const input = f.input();
      const accepted = await f.app.inject({ method: "POST", url: f.url, headers: f.headers, payload: input });
      expect(accepted.statusCode).toBe(202);
      expect(accepted.json()).toMatchObject({ id: input.requestId, status: "queued" });
      for (const url of [`${f.url}/${input.requestId}`, `${f.url}?draftId=draft&productId=product`]) {
        const read = await f.app.inject({ method: "GET", url, headers: f.headers });
        expect(read.statusCode).toBe(200);
        expect(read.headers["cache-control"]).toContain("no-store");
        expect(read.json()).toMatchObject({ id: input.requestId });
        expect(read.body).not.toContain(actor.email);
      }
      expect(f.provider.generate).not.toHaveBeenCalled();
    } finally { await f.app.close(); }
  });

  it("rifiuta null, chiavi extra e indicazioni oltre il limite prima dell'ammissione", async () => {
    const f = httpFixture();
    try {
      for (const extra of [{ sourceImageId: null }, { model: "browser-selected-model" }, { instructions: "a".repeat(1001) }]) {
        const response = await f.app.inject({ method: "POST", url: f.url, headers: f.headers, payload: { ...f.input(), ...extra } });
        expect(response.statusCode).toBe(400);
      }
      expect(f.admit).not.toHaveBeenCalled();
      expect(f.provider.generate).not.toHaveBeenCalled();
    } finally { await f.app.close(); }
  });

  it("nega la richiesta anonima con 401", async () => {
    const f = httpFixture(null);
    try {
      const response = await f.app.inject({ method: "POST", url: f.url, headers: f.headers, payload: f.input() });
      expect(response.statusCode).toBe(401);
      expect(f.admit).not.toHaveBeenCalled();
    } finally { await f.app.close(); }
  });
});

describe("generazione immagini: contratto pubblico persistente", () => {
  it("accetta e recupera il lavoro senza chiamare il provider durante POST o letture", async () => {
    const f = fixture();
    const input = f.input();
    const accepted = await f.service.start(actor, f.storeId, input);
    expect(accepted).toMatchObject({ id: input.requestId, draftId: f.draftId, productId: f.productId, status: "queued" });
    expect(f.admit).toHaveBeenCalledOnce();
    expect(await f.service.get(actor, f.storeId, accepted.id)).toEqual(accepted);
    expect(await f.service.latest(actor, f.storeId, f.draftId, f.productId)).toEqual(accepted);
    expect(f.provider.generate).not.toHaveBeenCalled();
    expect(f.images.save).not.toHaveBeenCalled();
    for (const privateKey of ["prompt", "email", "bytes", "apiKey"]) expect(accepted).not.toHaveProperty(privateKey);
  });

  it("riconosce una richiesta già committata dopo una risposta persa, senza nuova ammissione", async () => {
    const f = fixture();
    const input = f.input();
    const accepted = await f.service.start(actor, f.storeId, input);
    const restarted = createImageGenerationService(f.options);
    expect(await restarted.start(actor, f.storeId, { ...input })).toEqual(accepted);
    expect(f.admit).toHaveBeenCalledOnce();
  });

  it("rifiuta il riuso dello stesso ID per un'intenzione diversa", async () => {
    const f = fixture();
    const input = f.input({ instructions: "Vista dall’alto" });
    await f.service.start(actor, f.storeId, input);
    await expect(f.service.start(actor, f.storeId, { ...input, instructions: "Vista laterale" })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(f.admit).toHaveBeenCalledOnce();
  });

  it("tratta indicazioni omesse e vuote come la stessa intenzione", async () => {
    const f = fixture();
    const input = f.input();
    const accepted = await f.service.start(actor, f.storeId, input);
    expect(await f.service.start(actor, f.storeId, { ...input, instructions: "" })).toEqual(accepted);
    expect(f.admit).toHaveBeenCalledOnce();
  });

  it("una sede diversa non può recuperare l'operazione mediante il suo ID", async () => {
    const f = fixture();
    const job = await f.service.start(actor, f.storeId, f.input());
    await expect(f.service.get(actor, "another-store", job.id)).rejects.toMatchObject({ code: "forbidden" });
    expect(f.provider.generate).not.toHaveBeenCalled();
  });

  it("deduplica ID concorrenti anche da due istanze del servizio", async () => {
    const f = fixture();
    const second = createImageGenerationService(f.options);
    const input = f.input();
    const results = await Promise.all([f.service.start(actor, f.storeId, input), second.start(actor, f.storeId, { ...input })]);
    expect(results[0]).toEqual(results[1]);
    expect(f.admit).toHaveBeenCalledOnce();
  });

  it("non ammette due intenzioni contemporanee sulla stessa risorsa", async () => {
    const f = fixture();
    const second = createImageGenerationService(f.options);
    const results = await Promise.allSettled([f.service.start(actor, f.storeId, f.input()), second.start(actor, f.storeId, f.input())]);
    const fulfilled = results.filter((result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof f.service.start>>> => result.status === "fulfilled");
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    expect(new Set(fulfilled.map(result => result.value.id)).size).toBe(1);
    expect(f.admit).toHaveBeenCalledOnce();
  });

  it("due prodotti concorrenti completano le letture di contesto usando lo stesso pool limitato", async () => {
    const f = fixture();
    const sharedPool = new Pool({
      connectionString: process.env.PIZZAOS_TEST_DATABASE_URL,
      options: `-c search_path=${schema},public`, max: 2, connectionTimeoutMillis: 1500
    });
    let arrivals = 0;
    let release!: () => void;
    const bothReading = new Promise<void>(resolve => { release = resolve; });
    const releaseOnFailure = setTimeout(() => release(), 2000);
    const loadContext: ImageGenerationOptions["loadContext"] = async () => {
      if (++arrivals === 2) release();
      await bothReading;
      await sharedPool.query("SELECT 1");
      return structuredClone(f.context);
    };
    const service = createImageGenerationService({ ...f.options, pool: sharedPool, loadContext });
    try {
      const outcomes = await Promise.allSettled([
        service.start(actor, f.storeId, f.input({ productId: "first-product" })),
        service.start(actor, f.storeId, f.input({ productId: "second-product" }))
      ]);
      expect(outcomes.map(outcome => outcome.status)).toEqual(["fulfilled", "fulfilled"]);
      expect(f.admit).toHaveBeenCalledTimes(2);
      expect(f.provider.generate).not.toHaveBeenCalled();
    } finally {
      clearTimeout(releaseOnFailure);
      await sharedPool.end();
    }
  }, 10_000);

  it("un errore di ammissione non lascia una richiesta accettata né avvia OpenAI", async () => {
    const f = fixture();
    f.admit.mockRejectedValueOnce(new Error("admission unavailable"));
    await expect(f.service.start(actor, f.storeId, f.input())).rejects.toBeInstanceOf(Error);
    expect(await f.service.latest(actor, f.storeId, f.draftId, f.productId)).toBeNull();
    expect(f.provider.generate).not.toHaveBeenCalled();
  });

  it("nega anonimi e operatori esterni prima di accedere alla foto o ammettere lavoro", async () => {
    const f = fixture();
    await expect(f.service.start(null, f.storeId, f.input())).rejects.toMatchObject({ code: "unauthorized" });
    await expect(f.service.start({ ...actor, id: "other-store-operator" }, f.storeId, f.input({ sourceImageId: "source-image" }))).rejects.toMatchObject({ code: "forbidden" });
    expect(f.images.get).not.toHaveBeenCalled();
    expect(f.admit).not.toHaveBeenCalled();
  });

  it("non utilizza foto appartenenti a un'altra sede", async () => {
    const f = fixture();
    await expect(f.service.start(actor, f.storeId, f.input({ sourceImageId: "foreign-image" }))).rejects.toBeInstanceOf(Error);
    expect(f.images.get).not.toHaveBeenCalledWith(f.storeId, "foreign-image");
    expect(f.admit).not.toHaveBeenCalled();
    expect(f.provider.generate).not.toHaveBeenCalled();
  });

  it("usa il contesto catturato all'avvio, la palette e la foto autorizzata; salva soltanto il risultato privato", async () => {
    const f = fixture();
    const job = await f.service.start(actor, f.storeId, f.input({ sourceImageId: "source-image", instructions: "Vista dall’alto" }));
    f.context.title = "Prodotto modificato successivamente";
    f.context.palette.primary = "#654321";
    await f.service.run(job.id);
    const result = await f.service.get(actor, f.storeId, job.id);
    expect(result).toMatchObject({ status: "succeeded", imageId: "result-image" });
    expect(f.provider.generate).toHaveBeenCalledOnce();
    const providerInput = vi.mocked(f.provider.generate).mock.calls[0]?.[0];
    expect(providerInput).toMatchObject({ source: png });
    expect(providerInput).toHaveProperty("prompt", expect.stringContaining("Bevanda in vetro"));
    expect(providerInput).toHaveProperty("prompt", expect.stringContaining("#123456"));
    expect(providerInput).toHaveProperty("prompt", expect.stringContaining("#ABCDEF"));
    expect(providerInput).toHaveProperty("prompt", expect.stringContaining("Vista dall’alto"));
    expect(JSON.stringify(providerInput)).not.toContain(actor.email);
    expect(f.images.save).toHaveBeenCalledOnce();
    const media = vi.mocked(f.images.save).mock.calls[0]?.[1];
    expect(media?.type).toBe("image/webp");
    expect(media?.bytes.length).toBeLessThanOrEqual(2 * 1024 * 1024);
  });

  it("due esecuzioni concorrenti e un replay dopo successo inviano al provider una sola volta", async () => {
    const f = fixture();
    const job = await f.service.start(actor, f.storeId, f.input());
    await Promise.all([f.service.run(job.id), createImageGenerationService(f.options).run(job.id)]);
    const result = await f.service.get(actor, f.storeId, job.id);
    await f.service.run(job.id);
    expect(await f.service.get(actor, f.storeId, job.id)).toEqual(result);
    expect(f.provider.generate).toHaveBeenCalledOnce();
  });

  it("un errore di rete dopo possibile invio rimane incerto e sanitizzato, senza retry automatico", async () => {
    const f = fixture();
    f.provider.generate.mockRejectedValue(new TypeError("fetch failed sk-test-do-not-expose"));
    const job = await f.service.start(actor, f.storeId, f.input());
    await f.service.run(job.id);
    await f.service.run(job.id);
    const result = await f.service.get(actor, f.storeId, job.id);
    expect(result.status).toBe("uncertain");
    expect(JSON.stringify(result)).not.toContain("sk-test-do-not-expose");
    expect(f.provider.generate).toHaveBeenCalledOnce();
    expect(f.images.save).not.toHaveBeenCalled();
  });

  it("dopo un esito terminale una rigenerazione intenzionale ammette una nuova richiesta", async () => {
    const f = fixture();
    f.provider.generate.mockRejectedValueOnce(new TypeError("network disconnected"));
    const first = await f.service.start(actor, f.storeId, f.input());
    await f.service.run(first.id);
    const second = await f.service.start(actor, f.storeId, f.input());
    expect(second.id).not.toBe(first.id);
    expect(f.admit).toHaveBeenCalledTimes(2);
  });

  it("esito scaduto dopo dieci minuti non causa un nuovo invio né viene sostituito da risposta tardiva", async () => {
    const f = fixture();
    let complete!: (image: MenuImage) => void;
    f.provider.generate.mockImplementationOnce(() => new Promise<MenuImage>(resolve => { complete = resolve; }));
    const job = await f.service.start(actor, f.storeId, f.input());
    const execution = f.service.run(job.id);
    await vi.waitFor(() => expect(f.provider.generate).toHaveBeenCalledOnce());
    f.advance(10 * 60_000 + 1);
    expect((await f.service.get(actor, f.storeId, job.id)).status).toBe("uncertain");
    await f.service.run(job.id);
    complete(png);
    await execution;
    expect((await f.service.get(actor, f.storeId, job.id)).status).toBe("uncertain");
    expect(f.provider.generate).toHaveBeenCalledOnce();
  });

  it("una richiesta ancora in coda scaduta non viene inviata al provider dopo aver esposto uncertain", async () => {
    const f = fixture();
    const job = await f.service.start(actor, f.storeId, f.input());
    f.advance(10 * 60_000 + 1);
    const expired = await f.service.get(actor, f.storeId, job.id);
    expect(expired.status).toBe("uncertain");
    await f.service.run(job.id);
    expect(f.provider.generate).not.toHaveBeenCalled();
    expect(f.images.save).not.toHaveBeenCalled();
    expect(await f.service.get(actor, f.storeId, job.id)).toEqual(expired);
  });
});
