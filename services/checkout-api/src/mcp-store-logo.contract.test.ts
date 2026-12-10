// @vitest-environment node
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import { registerPizzaOsMcp } from "./mcp/http";
import { createOrderingService } from "./ordering-service";
import { customer, memoryRepository, operator, outsider, root, store, TestPayments } from "./promotions/promotions.test-fixture";
import { createStorePromotionsService } from "./store-promotions";

type ToolResult = Awaited<ReturnType<Client["callTool"]>>;
const storeA = "store-a";
const storeB = "store-b";
const resource = "http://127.0.0.1/mcp";
const publicPath = `/v1/pilot/stores/${storeA}`;
const disposals: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of disposals.splice(0).reverse()) await close();
});

function success(result: ToolResult) {
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  expect(result.structuredContent).toEqual(expect.any(Object));
  return result.structuredContent as Record<string, unknown>;
}

function error(result: ToolResult, code?: string) {
  const blocks = result.content as Array<{ type: string; text?: string }>;
  expect(result.isError, JSON.stringify(blocks)).toBe(true);
  if (code) {
    const raw = blocks[0]?.text;
    const body = result.structuredContent ?? (raw?.startsWith("{") ? JSON.parse(raw) as unknown : raw);
    expect(body).toMatchObject({ code });
  }
}

async function fixture({ storage = true, acceptingOrders = false } = {}) {
  const media = new Map<string, { type: string; bytes: Buffer }>();
  const storeMedia = async (storeId: string, image: { type: string; bytes: Buffer }) => {
    const id = createHash("sha256").update(storeId).update(image.bytes).digest("hex");
    media.set(`${storeId}/${id}`, image);
    return id;
  };
  const images = storage ? {
    save: storeMedia,
    saveOriginal: storeMedia,
    async get(storeId: string, id: string) { return media.get(`${storeId}/${id}`) ?? null; },
  } : undefined;
  const repository = memoryRepository();
  const diagnostics = createDiagnostics({ level: "silent" });
  const options = { repository, diagnostics, payments: new TestPayments(), superadminEmails: [root.email], storeImages: images };
  const service = createOrderingService(options);
  await service.saveStore(root, { ...store(storeA), acceptingOrders });
  await service.saveStore(root, { ...store(storeB), acceptingOrders: false });
  const app = buildOrderingApp({ service, diagnostics, authenticate: async () => null, menuImages: images });
  const actors = new Map([customer, operator, outsider, root].map(actor => [actor.id, actor] as const));
  registerPizzaOsMcp(app, {
    resource, issuer: "https://admin.example.test", verify: async token => actors.get(token) ?? null,
    service, offers: createStorePromotionsService(options), images,
  });
  await app.ready();
  disposals.push(() => app.close());

  async function connect(actor = operator, lostTool?: string) {
    const client = new Client({ name: "test-contratto-mcp-logo", version: "1.0.0" });
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const payload = request.body ? await request.text() : undefined;
      const requestHeaders: Record<string, string> = {};
      request.headers.forEach((value, name) => { requestHeaders[name] = value; });
      const response = await app.inject({
        method: request.method as "GET" | "POST" | "DELETE",
        url: new URL(request.url).pathname,
        headers: requestHeaders,
        payload,
      });
      if (lostTool && payload?.includes('"method":"tools/call"') && payload.includes(`"name":"${lostTool}"`)) {
        expect(response.statusCode).toBe(200);
        throw new TypeError("Connessione interrotta dopo la scrittura");
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) if (typeof value === "string") headers.set(name, value);
      return new Response(response.statusCode === 204 ? null : response.body || null, { status: response.statusCode, headers });
    };
    await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { authorization: `Bearer ${actor.id}` } }, fetch,
    }));
    disposals.push(() => client.close());
    return client;
  }
  async function publicProfile() {
    const response = await app.inject({ url: publicPath });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<Record<string, unknown>>();
  }
  const publicMedia = (id: string) => app.inject({ url: `${publicPath}/logo-images/${id}` });
  return { connect, media, service, publicProfile, publicMedia };
}

const call = (client: Client, name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });
const read = async (client: Client, storeId = storeA) => success(await call(client, "store_read", { storeId }));
const save = (client: Client, configurationRevision: unknown, changes: Record<string, unknown>, storeId = storeA) =>
  call(client, "store_profile_save", { storeId, configurationRevision, changes });

async function image(format: "png" | "jpeg" | "webp" = "png", background = "#a04020") {
  const base64 = await sharp({ create: { width: 80, height: 40, channels: 3, background } })[format]().toBuffer();
  return { base64: base64.toString("base64"), mimeType: `image/${format}`, authorized: true };
}

async function upload(client: Client, input: Awaited<ReturnType<typeof image>>, storeId = storeA) {
  const result = success(await call(client, "store_logo_upload", { ...input, storeId }));
  expect(result).toEqual({ imageId: expect.any(String) });
  return result.imageId as string;
}

describe("Logo della sede via MCP", () => {
  it("espone il caricamento all’operatore abilitato e protegge le sedi senza accesso o con ordini aperti", async () => {
    const f = await fixture();
    const client = await f.connect();
    const tool = (await client.listTools()).tools.find(item => item.name === "store_logo_upload");
    expect(tool).toMatchObject({ annotations: { readOnlyHint: false } });
    expect(success(await call(client, "capabilities", { storeId: storeA })).tools).toContainEqual(expect.objectContaining({
      name: "store_logo_upload", permission: "operator", available: true,
    }));
    const args = { ...await image(), storeId: storeA };
    error(await call(await f.connect(outsider), "store_logo_upload", args), "forbidden");
    await expect(f.connect(customer)).rejects.toMatchObject({ code: 403, message: expect.stringContaining('"code":"forbidden"') });
    error(await call(await f.connect(root), "store_logo_upload", { ...args, storeId: "sede-assente" }));
    expect(f.media.size).toBe(0);
    await upload(await f.connect(root), args);

    const open = await fixture({ acceptingOrders: true });
    const openOperator = await open.connect();
    expect(success(await call(openOperator, "capabilities", { storeId: storeA })).tools).toContainEqual(expect.objectContaining({
      name: "store_logo_upload", available: false,
    }));
    error(await call(openOperator, "store_logo_upload", args), "forbidden");
    error(await call(await open.connect(root), "store_logo_upload", args), "forbidden");
    expect(open.media.size).toBe(0);
  });

  it("rifiuta file non validi, animati e non autorizzati e segnala lo storage assente", async () => {
    const f = await fixture();
    const client = await f.connect();
    const valid = { ...await image(), storeId: storeA };
    const frame = Buffer.alloc(80 * 40 * 3, 180);
    const animated = await sharp(Buffer.concat([frame, Buffer.alloc(frame.length, 40)]), {
      raw: { width: 80, height: 80, channels: 3, pageHeight: 40 },
    }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    for (const changes of [
      { base64: Buffer.from("file corrotto").toString("base64") },
      { mimeType: "image/jpeg" },
      { mimeType: "image/webp", base64: animated.toString("base64") },
      { base64: Buffer.alloc(2 * 1024 * 1024 + 1).toString("base64") },
    ]) {
      error(await call(client, "store_logo_upload", { ...valid, ...changes }), "invalid_input");
    }
    for (const changes of [{ base64: "%%%!" }, { authorized: false }]) {
      const result = await call(client, "store_logo_upload", { ...valid, ...changes });
      error(result);
      expect(result.content).toContainEqual(expect.objectContaining({ text: expect.stringMatching(/-32602: Input validation error/) }));
    }
    expect(f.media.size).toBe(0);

    const noStorage = await fixture({ storage: false });
    error(await call(await noStorage.connect(), "store_logo_upload", valid), "service_unavailable");
  });

  it("ottimizza PNG, JPEG e WebP, recupera il caricamento interrotto e mantiene privati i file fino all’attivazione", async () => {
    const f = await fixture();
    const client = await f.connect();
    const before = await read(client);
    const png = await image("png");
    const interrupted = await f.connect(operator, "store_logo_upload");
    await expect(upload(interrupted, png)).rejects.toThrow("Connessione interrotta");
    expect(f.media.size).toBe(1);
    const imageId = await upload(client, png);
    expect(await upload(client, png)).toBe(imageId);
    expect(f.media.size).toBe(1);
    const [, stored] = [...f.media.entries()][0];
    expect(stored.type).toBe("image/webp");
    expect(await sharp(stored.bytes).metadata()).toMatchObject({ format: "webp", width: 80, height: 40 });
    const largePng = await sharp({ create: { width: 800, height: 860, channels: 3, background: "#20a050" } })
      .png({ compressionLevel: 0 }).toBuffer();
    expect(largePng.length).toBeGreaterThan(2_000_000);
    expect(largePng.length).toBeLessThan(2 * 1024 * 1024);
    const otherIds = [
      await upload(client, await image("jpeg", "#2050a0")),
      await upload(client, await image("webp", "#50a020")),
      await upload(client, { ...png, base64: largePng.toString("base64") }),
    ];
    expect(new Set([imageId, ...otherIds]).size).toBe(4);
    expect(await read(client)).toEqual(before);
    expect((await f.publicProfile()).logoImageId ?? null).toBeNull();
    expect([401, 403, 404]).toContain((await f.publicMedia(imageId)).statusCode);

    const saved = success(await save(client, before.configurationRevision, { logoImageId: imageId }));
    expect(saved).toMatchObject({ logoImageId: imageId, configurationRevision: expect.any(String) });
    expect((await f.publicProfile()).logoImageId).toBe(imageId);
    expect((await f.publicMedia(imageId)).statusCode).toBe(200);
    for (const id of otherIds) expect([401, 403, 404]).toContain((await f.publicMedia(id)).statusCode);
  });

  it("preserva colore, ritaglio e campi omessi, rifiuta riferimenti estranei e applica sostituzione e rimozione", async () => {
    const f = await fixture();
    const client = await f.connect();
    const first = await upload(client, await image());
    const second = await upload(client, await image("png", "#2050a0"));
    const foreign = await upload(await f.connect(outsider), await image("png", "#50a020"), storeB);
    const presentation = { logoBackgroundColor: "#ffffff", logoCrop: { x: 0, y: 1, zoom: 2 } };
    await f.service.saveStore(operator, { ...await f.service.catalog(storeA, operator), logoImageId: first, ...presentation });
    const before = await read(client);
    expect(before).toMatchObject({ logoImageId: first, ...presentation });
    for (const logoImageId of [foreign, "logo-assente"]) {
      error(await save(client, before.configurationRevision, { contactPhone: "0612345", logoImageId }), "invalid_input");
      expect(await read(client)).toEqual(before);
    }
    error(await save(await f.connect(outsider), before.configurationRevision, { logoImageId: second }), "forbidden");
    error(await save(client, before.configurationRevision, { logoBackgroundColor: "#334455", logoCrop: null }));
    expect(await read(client)).toEqual(before);
    const retained = success(await save(client, before.configurationRevision, { contactPhone: "0612345" }));
    expect(retained).toMatchObject({ logoImageId: first, contactPhone: "0612345", ...presentation });

    const replaced = success(await save(client, retained.configurationRevision, { logoImageId: second }));
    expect(replaced).toMatchObject({ logoImageId: second, contactPhone: "0612345", logoBackgroundColor: presentation.logoBackgroundColor });
    expect(replaced.logoCrop ?? null).toBeNull();
    expect(await read(client)).toMatchObject({
      logoImageId: second, configurationRevision: replaced.configurationRevision, logoBackgroundColor: presentation.logoBackgroundColor,
    });
    expect([401, 403, 404]).toContain((await f.publicMedia(first)).statusCode);
    const removed = success(await save(client, replaced.configurationRevision, { logoImageId: null }));
    expect(removed.logoBackgroundColor).toBe(presentation.logoBackgroundColor);
    expect(removed.logoImageId ?? null).toBeNull();
    expect((await read(client)).logoImageId ?? null).toBeNull();
    expect([401, 403, 404]).toContain((await f.publicMedia(second)).statusCode);
  });

  it("conferma un esito incerto tramite rilettura e ammette una sola attivazione per revisione", async () => {
    const f = await fixture();
    const client = await f.connect();
    const secondClient = await f.connect(root);
    const first = await upload(client, await image());
    const second = await upload(client, await image("png", "#2050a0"));
    const third = await upload(client, await image("png", "#50a020"));
    const stale = await read(client);
    const contacts = success(await save(secondClient, stale.configurationRevision, { contactPhone: "0612345" }));
    error(await save(client, stale.configurationRevision, { logoImageId: first }), "revision_conflict");
    const before = await read(client);
    expect(before).toMatchObject({ contactPhone: "0612345", configurationRevision: contacts.configurationRevision });
    expect(before.logoImageId ?? null).toBeNull();

    const interrupted = await f.connect(operator, "store_profile_save");
    await expect(save(interrupted, before.configurationRevision, { logoImageId: first })).rejects.toThrow("Connessione interrotta");
    const confirmed = await read(client);
    expect(confirmed).toMatchObject({ id: storeA, logoImageId: first, contactPhone: "0612345" });
    expect(confirmed.configurationRevision).not.toBe(before.configurationRevision);
    expect((await read(secondClient, storeB)).logoImageId ?? null).toBeNull();

    const results = await Promise.all([
      save(client, confirmed.configurationRevision, { logoImageId: second }),
      save(secondClient, confirmed.configurationRevision, { logoImageId: third }),
    ]);
    const applied = results.filter(result => !result.isError);
    const rejected = results.filter(result => result.isError);
    expect(applied).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    error(rejected[0], "revision_conflict");
    const final = success(applied[0]);
    expect([second, third]).toContain(final.logoImageId);
    expect(await read(client)).toMatchObject({
      id: storeA, logoImageId: final.logoImageId, configurationRevision: final.configurationRevision, contactPhone: "0612345",
    });
  });
});
