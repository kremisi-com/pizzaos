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
const path = "/v1/pilot/stores/roma";
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

function store(id: string): IndividualStore {
  return { id, name: id, latitude: 41.9, longitude: 12.5, acceptingOrders: true,
    deliveryBands: [], products: [], ingredients: [], slots: [] };
}

function fixture() {
  const diagnostics = createDiagnostics({ level: "silent" });
  let state: OrderingState = {
    stores: { roma: { ...store("roma"), orderingSubdomain: "roma" }, milano: store("milano") },
    memberships: [{ storeId: "roma", email: accounts.operator.email }, { storeId: "milano", email: accounts.outsider.email }],
    orders: {}, idempotency: {}, events: [], cursor: 0,
  };
  let tail = Promise.resolve();
  const repository: OrderingRepository = {
    transact(work) {
      const result = tail.then(async () => {
        const draft = structuredClone(state);
        const value = await work(draft);
        state = draft;
        return structuredClone(value);
      });
      tail = result.then(() => undefined, () => undefined);
      return result;
    },
  };
  let serial = 0;
  const images = new Map<string, { type: string; bytes: Buffer }>();
  const storeImages = {
    async save(storeId: string, image: { type: string; bytes: Buffer }) {
      const id = `logo-${++serial}`;
      images.set(`${storeId}/${id}`, image);
      return id;
    },
    async get(storeId: string, imageId: string) { return images.get(`${storeId}/${imageId}`) ?? null; },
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
    authenticate: async request => Object.values(accounts).find(account => account.id === request.headers["x-test-account"]) ?? null });
  apps.push(app);
  const request = (method: "GET" | "POST" | "PUT", url: string, account?: Account, payload?: Record<string, unknown> | Buffer, type?: string) =>
    app.inject({ method, url, payload, headers: { ...(account ? { "x-test-account": accounts[account].id } : {}), ...(type ? { "content-type": type } : {}) } });
  const read = async () => {
    const response = await request("GET", path, "owner");
    expect(response.statusCode, response.body).toBe(200);
    return response.json<IndividualStore>();
  };
  const save = async (change: Record<string, unknown>, account: Account = "operator") => request("PUT", path, account, { ...await read(), ...change });
  const upload = async () => {
    const bytes = await sharp({ create: { width: 80, height: 40, channels: 4, background: "#ffffff80" } }).png().toBuffer();
    const response = await request("POST", `${path}/logo-images`, "operator", bytes, "image/png");
    expect(response.statusCode, response.body).toBe(200);
    return response.json<{ id: string }>().id;
  };
  return { app, service, request, read, save, upload };
}

describe("presentazione del logo: contratto HTTP", () => {
  it("salva colore e crop nella configurazione con la revisione corrente", async () => {
    const f = fixture();
    const presentation = { logoBackgroundColor: "#ffffff", logoCrop: { x: 0, y: 1, zoom: 2 } };
    const response = await f.save(presentation);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject(presentation);
    expect(await f.read()).toMatchObject(presentation);
  });

  it.each(["#000000", "#ABCDEF", "#a0b1c2"])("accetta il colore esadecimale %s", async logoBackgroundColor => {
    const f = fixture();
    const response = await f.save({ logoBackgroundColor });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ logoBackgroundColor });
  });

  it.each(["white", "#fff", "#ffffffff", "ffffff", "#12xz45", " #123456", "#123456 ", "", 123456, {}, []])("rifiuta atomicamente un colore non valido (%j)", async logoBackgroundColor => {
    const f = fixture();
    const before = await f.read();
    const response = await f.save({ name: "Non salvata", logoBackgroundColor });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(await f.read()).toEqual(before);
  });

  it.each([
    { x: .5, y: .5, zoom: .25 }, { x: 0, y: 0, zoom: 1 }, { x: 1, y: 1, zoom: 5 }, { x: .2, y: .75, zoom: 2.5 },
  ])("accetta crop nei limiti inclusivi (%j)", async logoCrop => {
    const f = fixture();
    const response = await f.save({ logoCrop });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ logoCrop });
  });

  it.each([
    {}, { x: .5, y: .5 }, { x: .5, zoom: 1 }, { y: .5, zoom: 1 },
    { x: -.01, y: .5, zoom: 1 }, { x: 1.01, y: .5, zoom: 1 },
    { x: .5, y: -.01, zoom: 1 }, { x: .5, y: 1.01, zoom: 1 },
    { x: .5, y: .5, zoom: .24 }, { x: .5, y: .5, zoom: 5.01 },
    { x: ".5", y: .5, zoom: 1 }, { x: .5, y: null, zoom: 1 },
    { x: .5, y: .5, zoom: 1, extra: true }, [], "center", 1,
  ])("rifiuta atomicamente un crop non esatto o fuori limiti (%j)", async logoCrop => {
    const f = fixture();
    const before = await f.read();
    const response = await f.save({ name: "Non salvata", logoBackgroundColor: "#abcdef", logoCrop });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ code: "invalid_input" });
    expect(await f.read()).toEqual(before);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("rifiuta numeri non finiti nel contratto servizio (%s)", async value => {
    const f = fixture();
    const before = await f.read();
    for (const key of ["x", "y", "zoom"]) {
      await expect(f.service.saveStore(accounts.operator, { ...before, logoCrop: { x: .5, y: .5, zoom: 1, [key]: value } }))
        .rejects.toMatchObject({ code: "invalid_input" });
      expect(await f.read()).toEqual(before);
    }
  });

  it("conserva i campi omessi e applica null indipendentemente per tornare ai default", async () => {
    const f = fixture();
    const presentation = { logoBackgroundColor: "#ffffff", logoCrop: { x: 0, y: 1, zoom: 2 } };
    expect((await f.save(presentation)).statusCode).toBe(200);
    const { logoBackgroundColor, logoCrop, ...withoutPresentation } = await f.read();
    expect(logoBackgroundColor).toBe(presentation.logoBackgroundColor);
    expect(logoCrop).toEqual(presentation.logoCrop);
    const retained = await f.request("PUT", path, "operator", { ...withoutPresentation, contactPhone: "0612345" });
    expect(retained.statusCode, retained.body).toBe(200);
    expect(retained.json()).toMatchObject({ ...presentation, contactPhone: "0612345" });
    expect((await f.save({ logoBackgroundColor: null })).json()).toMatchObject({ logoBackgroundColor: null, logoCrop: presentation.logoCrop });
    expect((await f.save({ logoCrop: null })).json()).toMatchObject({ logoBackgroundColor: null, logoCrop: null });
  });

  it("cambia o rimuove l'immagine azzerando il crop omesso e conservando il colore", async () => {
    const f = fixture();
    const first = await f.upload();
    const second = await f.upload();
    const presentation = { logoBackgroundColor: "#ffffff", logoCrop: { x: 0, y: 1, zoom: 2 } };
    expect((await f.save({ logoImageId: first, ...presentation })).statusCode).toBe(200);
    const { logoCrop: oldCrop, ...withoutCrop } = await f.read();
    expect(oldCrop).toEqual(presentation.logoCrop);
    const replaced = await f.request("PUT", path, "operator", { ...withoutCrop, logoImageId: second });
    expect(replaced.statusCode, replaced.body).toBe(200);
    expect(replaced.json()).toMatchObject({ logoImageId: second, logoBackgroundColor: "#ffffff" });
    expect(replaced.json<IndividualStore>().logoCrop == null).toBe(true);
    expect((await f.save({ logoCrop: presentation.logoCrop })).statusCode).toBe(200);
    const { logoCrop: removedCrop, ...withNewCrop } = await f.read();
    expect(removedCrop).toEqual(presentation.logoCrop);
    const removed = await f.request("PUT", path, "operator", { ...withNewCrop, logoImageId: null });
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json()).toMatchObject({ logoImageId: null, logoBackgroundColor: "#ffffff" });
    expect(removed.json<IndividualStore>().logoCrop == null).toBe(true);
  });

  it("mantiene un crop esplicito valido quando sostituisce il file", async () => {
    const f = fixture();
    const first = await f.upload();
    const second = await f.upload();
    expect((await f.save({ logoImageId: first, logoCrop: { x: 0, y: 0, zoom: 2 } })).statusCode).toBe(200);
    const logoCrop = { x: 1, y: 1, zoom: 3 };
    const response = await f.save({ logoImageId: second, logoCrop });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ logoImageId: second, logoCrop });
  });

  it.each([[undefined, 401], ["customer", 403], ["outsider", 403]] as const)("nega la modifica a %s con HTTP %s", async (actor, status) => {
    const f = fixture();
    const before = await f.read();
    const response = await f.request("PUT", path, actor, { ...before, logoBackgroundColor: "#ffffff", logoCrop: { x: 0, y: 1, zoom: 2 } });
    expect(response.statusCode).toBe(status);
    expect(await f.read()).toEqual(before);
  });

  it("consente al superadmin e conserva lo stato canonico quando arriva una revisione obsoleta", async () => {
    const f = fixture();
    const stale = await f.read();
    const saved = await f.save({ logoBackgroundColor: "#112233", logoCrop: { x: 0, y: 1, zoom: 2 } }, "owner");
    expect(saved.statusCode, saved.body).toBe(200);
    const conflict = await f.request("PUT", path, "operator", { ...stale, name: "Non salvata", logoBackgroundColor: "#ffffff", logoCrop: null });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ code: "revision_conflict" });
    expect(await f.read()).toEqual(saved.json());
  });

  it("espone colore e crop nel catalogo pubblico e nel contesto del dominio", async () => {
    const f = fixture();
    const presentation = { logoBackgroundColor: "#ffffff", logoCrop: { x: 0, y: 1, zoom: 2 } };
    const saved = await f.save(presentation);
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await f.request("GET", path)).json()).toMatchObject(presentation);
    const response = await f.app.inject({ url: "/v1/pilot/ordering-site", headers: { "x-pizzaos-origin": "https://roma.pizzaos.example" } });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ storeId: "roma", name: "roma", ...presentation });
    expect((await f.request("GET", "/v1/pilot/stores/milano")).json()).not.toHaveProperty("logoBackgroundColor");
    expect((await f.request("GET", "/v1/pilot/stores/milano")).json()).not.toHaveProperty("logoCrop");
  });
});
