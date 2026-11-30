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
    const response = await request("POST", `${base}/${storeId}/header-images`, account, bytes, type);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({ id: expect.any(String) });
    return response.json<{ id: string }>().id;
  };
  return { app, request, read, upload, images };
}

async function png(width = 1200, height = 600) {
  return sharp({ create: { width, height, channels: 4, background: { r: 150, g: 30, b: 90, alpha: 0.3 } } }).png().toBuffer();
}

describe("immagine header della sede", () => {
  it("upload privato, attivazione revisionata, visibilità pubblica e ripristino", async () => {
    const f = fixture(true);
    const id = await f.upload(await png(2400, 1200));
    expect((await f.request("GET", `${base}/roma/header-images/${id}`)).statusCode).toBe(401);
    const preview = await f.request("GET", `${base}/roma/header-images/${id}`, "operator");
    expect(preview.statusCode).toBe(200);
    const metadata = await sharp(preview.rawPayload).metadata();
    expect(metadata).toMatchObject({ width: 1920, height: 960, format: "webp" });
    const before = await f.read();
    const saved = await f.request("PUT", `${base}/roma`, "operator", { ...before, headerImageId: id });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await f.request("GET", `${base}/roma`)).json()).toMatchObject({ headerImageId: id });
    expect((await f.request("GET", `${base}/roma/header-images/${id}`)).statusCode).toBe(200);
    const site = await f.app.inject({ method: "GET", url: "/v1/pilot/ordering-site", headers: { "x-pizzaos-origin": "https://roma.pizzaos.example" } });
    expect(site.json()).toMatchObject({ headerImageId: id });
    const stale = await f.request("PUT", `${base}/roma`, "operator", { ...before, headerImageId: null });
    expect(stale.statusCode).toBe(409);
    const current = await f.read();
    const { headerImageId: omitted, ...withoutHeader } = current;
    expect(omitted).toBe(id);
    expect((await f.request("PUT", `${base}/roma`, "operator", { ...withoutHeader, contactPhone: "06123" })).json()).toMatchObject({ headerImageId: id });
    const reset = await f.request("PUT", `${base}/roma`, "operator", { ...await f.read(), headerImageId: null });
    expect(reset.statusCode, reset.body).toBe(200);
    expect((await f.read()).headerImageId).toBeNull();
    expect((await f.request("GET", `${base}/roma/header-images/${id}`)).statusCode).toBe(401);
  });
  it("rifiuta immagini estranee, file falsi e operatori di altre sedi", async () => {
    const f = fixture();
    const bytes = await png();
    const foreign = await f.upload(bytes, "milano", "outsider");
    const result = await f.request("PUT", `${base}/roma`, "operator", { ...await f.read(), headerImageId: foreign });
    expect(result.statusCode).toBe(400);
    for (const account of ["customer", "outsider"] as const) {
      expect((await f.request("POST", `${base}/roma/header-images`, account, bytes, "image/png")).statusCode).toBe(403);
    }
    expect((await f.request("POST", `${base}/roma/header-images`, "operator", Buffer.from("fake"), "image/png")).statusCode).toBe(400);
    const own = await f.upload(bytes);
    const wrongSite = await f.app.inject({ method: "GET", url: `${base}/roma/header-images/${own}`, headers: { "x-pizzaos-origin": "https://milano.pizzaos.example" } });
    expect(wrongSite.statusCode).toBe(404);
  });
});
