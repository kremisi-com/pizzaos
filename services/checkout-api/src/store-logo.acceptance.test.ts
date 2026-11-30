// @vitest-environment node
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import type { IndividualActor, IndividualStore } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { buildOrderingApp } from "./http-app";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";

const accounts = {
  owner: { id: "owner", name: "Titolare", email: "owner@example.test" },
  operator: { id: "operator", name: "Operatore Roma", email: "roma@example.test" },
  outsider: { id: "outsider", name: "Operatore Milano", email: "milano@example.test" },
  customer: { id: "customer", name: "Cliente", email: "cliente@example.test" },
} satisfies Record<string, IndividualActor>;
type Account = keyof typeof accounts;
const base = "/v1/pilot/stores";
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

function store(id: string): IndividualStore {
  return { id, name: id, latitude: 41.9, longitude: 12.5, acceptingOrders: true,
    deliveryBands: [], products: [], ingredients: [], slots: [] };
}

function fixture(singleConnection = false) {
  const diagnostics = createDiagnostics({ level: "silent" });
  let state: OrderingState = {
    stores: { roma: { ...store("roma"), orderingSubdomain: "roma" }, milano: { ...store("milano"), orderingSubdomain: "milano" } },
    memberships: [{ storeId: "roma", email: accounts.operator.email }, { storeId: "milano", email: accounts.outsider.email }],
    orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  let tail = Promise.resolve();
  let connectionInUse = false;
  const repository: OrderingRepository = {
    transact(work) {
      const result = tail.then(async () => {
        connectionInUse = true;
        try {
        const draft = structuredClone(state);
        const value = await work(draft);
        state = draft;
        return structuredClone(value);
        } finally { connectionInUse = false; }
      });
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
  };
  let serial = 0;
  const images = new Map<string, { type: string; bytes: Buffer }>();
  const storeImages = {
    async save(storeId: string, image: { type: string; bytes: Buffer }) {
      const id = `image-${++serial}`;
      images.set(`${storeId}/${id}`, image);
      return id;
    },
    async get(storeId: string, imageId: string) {
      if (singleConnection && connectionInUse) throw new Error("La connessione condivisa è occupata dalla transazione ordini.");
      return images.get(`${storeId}/${imageId}`) ?? null;
    },
  };
  const service = createOrderingService({ repository, superadminEmails: [accounts.owner.email], storeImages, diagnostics,
    now: () => new Date("2030-01-01T12:00:00Z"),
    payments: {
      create: async ({ orderId }) => ({ id: orderId, status: "paid" }),
      read: async id => ({ id, status: "paid" }), cancel: async id => ({ id, status: "cancelled" }),
      refund: async ({ intentId }) => ({ id: intentId, status: "succeeded" }),
      readRefund: async id => ({ id, status: "succeeded" }),
    },
  });
  const app = buildOrderingApp({ service, menuImages: storeImages, diagnostics,
    orderingSites: { domain: "pizzaos.example", origins: ["https://client.pizzaos.example"], repository },
    authenticate: async request =>
    Object.values(accounts).find(account => account.id === request.headers["x-test-account"]) ?? null });
  apps.push(app);
  const request = (method: "GET" | "POST" | "PUT", url: string, account?: Account,
    payload?: Record<string, unknown> | Buffer, type?: string) => app.inject({ method, url, payload,
      headers: { ...(account ? { "x-test-account": accounts[account].id } : {}), ...(type ? { "content-type": type } : {}) } });
  const read = async (storeId = "roma") => {
    const response = await request("GET", `${base}/${storeId}`, "owner");
    expect(response.statusCode, response.body).toBe(200);
    return response.json<IndividualStore>();
  };
  const upload = async (bytes: Buffer, storeId = "roma", account: Account = "operator", type = "image/png") => {
    const response = await request("POST", `${base}/${storeId}/logo-images`, account, bytes, type);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ id: expect.any(String) });
    return response.json<{ id: string }>().id;
  };
  return { app, request, read, upload, images };
}

async function png(width = 1200, height = 600) {
  return sharp({ create: { width, height, channels: 4, background: { r: 150, g: 30, b: 90, alpha: 0.3 } } }).png().toBuffer();
}

describe("logo della sede: contratto HTTP", () => {
  it("salva il logo anche quando dati e immagini condividono una sola connessione disponibile", async () => {
    const f = fixture(true);
    const id = await f.upload(await png());
    const configuration = await f.read();
    const saved = await f.request("PUT", `${base}/roma`, "operator", { ...configuration, logoImageId: id });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await f.read()).logoImageId).toBe(id);
  });
  it("ottimizza PNG trasparente in WebP 512×256 senza attivarlo prima del salvataggio", async () => {
    const f = fixture();
    const id = await f.upload(await png());
    const preview = await f.request("GET", `${base}/roma/logo-images/${id}`, "operator");
    expect(preview.statusCode).toBe(200);
    expect(preview.headers["content-type"]).toBe("image/webp");
    expect(preview.headers["x-content-type-options"]).toBe("nosniff");
    expect(await sharp(preview.rawPayload).metadata()).toMatchObject({ format: "webp", width: 512, height: 256, hasAlpha: true });
    expect((await f.read()).logoImageId).toBeFalsy();
    for (const actor of [undefined, "customer", "outsider"] as const) {
      expect([401, 403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${id}`, actor)).statusCode);
    }
  });

  it.each(["png", "jpeg", "webp"] as const)("accetta %s e non ingrandisce immagini 80×40", async format => {
    const f = fixture();
    const bytes = await sharp({ create: { width: 80, height: 40, channels: 3, background: "#a04020" } })[format]().toBuffer();
    const id = await f.upload(bytes, "roma", "operator", `image/${format}`);
    const response = await f.request("GET", `${base}/roma/logo-images/${id}`, "operator");
    expect(await sharp(response.rawPayload).metadata()).toMatchObject({ format: "webp", width: 80, height: 40 });
  });

  it("accetta un logo valido oltre 2 MiB e conserva il limite delle foto prodotto", async () => {
    const f = fixture();
    const bytes = await sharp({ create: { width: 1000, height: 800, channels: 3, background: "#a04020" } }).png({ compressionLevel: 0 }).toBuffer();
    expect(bytes.length).toBeGreaterThan(2 * 1024 * 1024);
    expect(bytes.length).toBeLessThan(5 * 1024 * 1024);
    await f.upload(bytes);
    expect((await f.request("POST", `${base}/roma/menu-images`, "operator", bytes, "image/png")).statusCode).toBe(413);
  });

  it("rifiuta file vuoti, corrotti, MIME discordanti, SVG e troppi pixel senza salvare immagini", async () => {
    const f = fixture();
    const invalid = [
      { bytes: Buffer.alloc(0), type: "image/png" },
      { bytes: Buffer.from("immagine corrotta"), type: "image/png" },
      { bytes: await png(), type: "image/jpeg" },
      { bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'), type: "image/svg+xml" },
      { bytes: await png(4001, 4000), type: "image/png" },
    ];
    for (const { bytes, type } of invalid) {
      const response = await f.request("POST", `${base}/roma/logo-images`, "operator", bytes, type);
      expect(response.statusCode, response.body).toBe(400);
      expect(response.json()).toMatchObject({ code: "invalid_input" });
    }
    expect(f.images.size).toBe(0);
  });

  it("rifiuta oltre 5 MiB senza salvare immagini", async () => {
    const f = fixture();
    const response = await f.request("POST", `${base}/roma/logo-images`, "operator", Buffer.alloc(5 * 1024 * 1024 + 1), "image/png");
    expect(response.statusCode).toBe(413);
    expect(f.images.size).toBe(0);
  });

  it("rifiuta WebP animato senza memorizzarne il primo fotogramma", async () => {
    const f = fixture();
    const frame = Buffer.alloc(80 * 40 * 3, 180);
    const bytes = await sharp(Buffer.concat([frame, Buffer.alloc(frame.length, 40)]), {
      raw: { width: 80, height: 80, channels: 3, pageHeight: 40 },
    }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
    expect((await sharp(bytes, { animated: true }).metadata()).pages).toBe(2);
    const response = await f.request("POST", `${base}/roma/logo-images`, "operator", bytes, "image/webp");
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(f.images.size).toBe(0);
  });

  it("rifiuta APNG animato anche quando il decoder espone soltanto il primo fotogramma", async () => {
    const f = fixture();
    // Valid 1×1 APNG with two frames, acTL, fcTL and fdAT chunks.
    const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAABAAAAAQAAAAAAAAAAAAEACgAAWn8w0AAAAA1JREFUeJxj+M/A8B8ABQAB/4mZPR0AAAAaZmNUTAAAAAEAAAABAAAAAQAAAAAAAAAAAAEACgAAwQzaBAAAABFmZEFUAAAAAnicY/jPwPAfAAUAAf+alZNkAAAAAElFTkSuQmCC", "base64");
    expect(await sharp(bytes).metadata()).toMatchObject({ format: "png", width: 1, height: 1 });
    const response = await f.request("POST", `${base}/roma/logo-images`, "operator", bytes, "image/png");
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(f.images.size).toBe(0);
  });

  it.each([
    [undefined, 401], ["customer", 403], ["outsider", 403],
  ] as const)("nega il caricamento a %s con HTTP %s", async (actor, status) => {
    const f = fixture();
    const response = await f.request("POST", `${base}/roma/logo-images`, actor, await png(80, 40), "image/png");
    expect(response.statusCode).toBe(status);
    expect(f.images.size).toBe(0);
  });

  it("consente upload e anteprima al superadmin", async () => {
    const f = fixture();
    const id = await f.upload(await png(80, 40), "roma", "owner");
    expect((await f.request("GET", `${base}/roma/logo-images/${id}`, "owner")).statusCode).toBe(200);
  });

  it("rende pubblico soltanto il logo attivo e revoca l'accesso pubblico alla sostituzione o rimozione", async () => {
    const f = fixture();
    const first = await f.upload(await png(80, 40));
    const second = await f.upload(await png(40, 80));
    const save = async (logoImageId: string | null) => {
      const response = await f.request("PUT", `${base}/roma`, "operator", { ...await f.read(), logoImageId });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ logoImageId });
    };
    await save(first);
    for (const actor of [undefined, "customer"] as const) {
      expect((await f.request("GET", `${base}/roma/logo-images/${first}`, actor)).statusCode).toBe(200);
      expect([401, 403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${second}`, actor)).statusCode);
    }
    expect((await f.request("GET", `${base}/roma`)).json()).toMatchObject({ logoImageId: first });
    const { logoImageId: omitted, ...withoutLogo } = await f.read();
    expect(omitted).toBe(first);
    const retained = await f.request("PUT", `${base}/roma`, "operator", { ...withoutLogo, contactPhone: "0612345" });
    expect(retained.statusCode, retained.body).toBe(200);
    expect(retained.json()).toMatchObject({ logoImageId: first, contactPhone: "0612345" });
    await save(second);
    expect([401, 403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${first}`)).statusCode);
    expect((await f.request("GET", `${base}/roma/logo-images/${second}`)).statusCode).toBe(200);
    await save(null);
    expect([401, 403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${second}`)).statusCode);
  });

  it("rifiuta riferimenti inesistenti o di un'altra sede e conserva tutta la configurazione", async () => {
    const f = fixture();
    const foreign = await f.upload(await png(80, 40), "milano", "outsider");
    const current = await f.read();
    for (const logoImageId of [foreign, "image-assente"]) {
      const response = await f.request("PUT", `${base}/roma`, "operator", { ...current, name: "Non salvata", logoImageId });
      expect(response.statusCode, response.body).toBe(400);
      expect(response.json()).toMatchObject({ code: "invalid_input" });
      expect(await f.read()).toEqual(current);
    }
    expect([403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${foreign}`, "operator")).statusCode);
  });

  it("rifiuta una foto prodotto della propria sede come logo se non rispetta formato e dimensioni ottimizzate", async () => {
    const f = fixture();
    const activeId = await f.upload(await png(80, 40));
    const activated = await f.request("PUT", `${base}/roma`, "operator", { ...await f.read(), logoImageId: activeId });
    expect(activated.statusCode, activated.body).toBe(200);
    const previous = await f.read();
    const productPhoto = await f.request("POST", `${base}/roma/menu-images`, "operator", await png(), "image/png");
    expect(productPhoto.statusCode, productPhoto.body).toBe(200);
    const { id } = productPhoto.json<{ id: string }>();
    const response = await f.request("PUT", `${base}/roma`, "operator", { ...previous, logoImageId: id, name: "Non salvata" });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(await f.read()).toEqual(previous);
    expect((await f.request("GET", `${base}/roma/logo-images/${activeId}`)).statusCode).toBe(200);
    expect([401, 403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${id}`)).statusCode);
  });

  it("mantiene autorevole la revisione anche quando un salvataggio tenta di attivare un logo", async () => {
    const f = fixture();
    const id = await f.upload(await png(80, 40));
    const stale = await f.read();
    const changed = await f.request("PUT", `${base}/roma`, "operator", { ...stale, contactPhone: "0612345" });
    expect(changed.statusCode).toBe(200);
    const response = await f.request("PUT", `${base}/roma`, "operator", { ...stale, logoImageId: id });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: "revision_conflict" });
    expect(await f.read()).toEqual(changed.json());
    expect([401, 403, 404]).toContain((await f.request("GET", `${base}/roma/logo-images/${id}`)).statusCode);
  });

  it("espone il logo attivo nel contesto dominio e limita il dominio alla lettura della propria sede", async () => {
    const f = fixture();
    const id = await f.upload(await png(80, 40));
    const saved = await f.request("PUT", `${base}/roma`, "operator", { ...await f.read(), logoImageId: id });
    expect(saved.statusCode).toBe(200);
    const headers = { "x-pizzaos-origin": "https://roma.pizzaos.example" };
    const site = await f.app.inject({ url: "/v1/pilot/ordering-site", headers });
    expect(site.statusCode).toBe(200);
    expect(site.json()).toMatchObject({ storeId: "roma", name: "roma", logoImageId: id });
    expect((await f.app.inject({ url: `${base}/roma/logo-images/${id}`, headers })).statusCode).toBe(200);
    expect([403, 404]).toContain((await f.app.inject({ url: `${base}/milano/logo-images/${id}`, headers })).statusCode);
    expect((await f.app.inject({ method: "POST", url: `${base}/roma/logo-images`,
      headers: { ...headers, "x-test-account": accounts.operator.id, "content-type": "image/png" }, payload: await png(80, 40) })).statusCode).toBe(403);
  });
});
