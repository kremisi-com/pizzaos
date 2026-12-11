// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { IndividualActor, IndividualStore, RestaurantPlatformOverview } from "@pizzaos/domain";
import { Pool } from "pg";
import sharp from "sharp";
import Stripe from "stripe";
import { afterEach, expect, it, vi } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { createDiagnostics } from "./diagnostics";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { buildOrderingApp } from "./http-app";
import { createImageGenerationService } from "./image-generation";
import { createOpenAIImageProvider } from "./image-generation/provider";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { cart, customer, operator, otherCustomer, root, store, TestPayments } from "./promotions/promotions.test-fixture";
import { createOrderingService } from "./ordering-service";
import { registerRestaurantOnboardingRoutes } from "./restaurant-onboarding/http";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
}

const base = "/v1/pilot";
const platform = `${base}/restaurant-onboarding/platform`;
const adminOrigin = "https://admin.example.test";
const clientOrigin = "https://client.example.test";
const shopOrigin = "https://pizzeria.example.test";
const shop = { ...store(), orderingSubdomain: "pizzeria", headerImageId: "cover-fixture" };
const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.useRealTimers();
  for (const close of cleanup.splice(0).reverse()) await close();
});

function headers(origin: string, actor?: IndividualActor) {
  return { origin, "x-pizzaos-origin": origin, ...(actor && { "x-test-actor": actor.id }) };
}

async function setup() {
  const schema = `superadmin_contract_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2500 });
  cleanup.push(() => admin.end());
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
  cleanup.push(async () => { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); });
  await pool.query(await databaseSchemaSql());
  await pool.query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES($1,'+393331234567','legacy'),($2,'+393331234567','legacy')", [customer.id,otherCustomer.id]);
  await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [{
    stores: { [shop.id]: shop, "store-b": store("store-b") },
    memberships: [{ storeId: shop.id, email: operator.email }], orders: {}, idempotency: {}, events: [], cursor: 0
  }]);
  const preview = await convertOrderingStorage(pool, { apply: false, environment: "test" });
  await convertOrderingStorage(pool, { apply: true, environment: "test", expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: preview.sourceHash, writersStopped: true });

  const repository = createOrderingRuntimeRepository(pool, { admit: async () => ({ runId: "run_fixture" }) });
  const payments = new TestPayments();
  const cover = { type: "image/webp", bytes: await sharp({ create: { width: 1200, height: 600, channels: 3, background: "#123456" } }).webp().toBuffer() };
  const storeImages = {
    save: async () => { throw new Error("Non è previsto l’upload della copertina."); },
    get: async (storeId: string, id: string) => storeId === shop.id && id === shop.headerImageId ? cover : null
  };
  const ordering = createOrderingService({ repository, payments, superadminEmails: [root.email],
    now: () => new Date("2030-01-01T12:00:00.000Z"), storeImages });
  const { port } = createRestaurantOnboarding({ pool, stripe: new Stripe("sk_test_fixture"), repository, ordering,
    superadminEmails: [root.email], orderingDomain: "example.test" });
  const authenticate = async (request: FastifyRequest) =>
    [root, operator, customer, otherCustomer].find(actor => actor.id === request.headers["x-test-actor"]) ?? null;
  const app = buildOrderingApp({ service: ordering, authenticate, authorizeProxy: () => true,
    diagnostics: createDiagnostics({ level: "silent" }), menuImages: storeImages,
    orderingSites: { repository, domain: "example.test", origins: [adminOrigin, clientOrigin] } });
  registerRestaurantOnboardingRoutes(app, { authenticate, onboarding: port, adminOrigin });
  cleanup.push(() => app.close());
  return { app, ordering, pool, payments };
}

it("oscura la sede una volta fra richieste concorrenti e conserva accesso operativo e ordini privati", async () => {
  const { app, ordering, payments } = await setup();
  const visibility = `${base}/restaurant-onboarding/stores/${shop.id}/site-visibility`;
  const readVisibility = async () => {
    const response = await app.inject({ url: platform, headers: headers(adminOrigin, root) });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<RestaurantPlatformOverview>().restaurants.find(row => row.storeId === shop.id)?.siteVisibility;
  };
  const change = (actor: IndividualActor | undefined, payload: object) =>
    app.inject({ method: "PATCH", url: visibility, headers: headers(adminOrigin, actor), payload });

  expect(await readVisibility()).toEqual({ revision: "0", hidden: false });
  const cover = `${base}/stores/${shop.id}/header-images/${shop.headerImageId}`;
  expect((await app.inject({ url: cover, headers: headers(shopOrigin) })).statusCode).toBe(200);
  expect((await change(undefined, { expectedRevision: "0", hidden: true })).statusCode).toBe(401);
  expect((await change(operator, { expectedRevision: "0", hidden: true })).statusCode).toBe(403);
  for (const payload of [{ hidden: true }, { expectedRevision: "0" }, { expectedRevision: null, hidden: true }, { expectedRevision: "0", hidden: "true" }]) {
    expect((await change(root, payload)).statusCode).toBe(400);
  }

  const selection = cart();
  const quote = await ordering.quote(selection, customer);
  const otherQuote = await ordering.quote(selection, otherCustomer);
  const checkout = { cart: selection, fingerprint: quote.fingerprint, phone: "+393331234567", method: "card" as const, idempotencyKey: "first" };
  const existing = await ordering.checkout(customer, checkout);
  expect(existing.order.status).toBe("pending_payment");
  const originalProfile = await ordering.catalog(shop.id, operator);
  const [results] = await Promise.all([
    Promise.all([change(root, { expectedRevision: "0", hidden: true }), change(root, { expectedRevision: "0", hidden: true })]),
    ordering.saveStore(operator, { ...originalProfile, contactEmail: "operazioni@example.test" })
  ]);
  expect(results.map(response => response.statusCode).sort()).toEqual([200, 409]);
  const hidden = await readVisibility();
  expect(hidden).toEqual({ revision: expect.any(String), hidden: true });
  expect(hidden?.revision).not.toBe("0");

  const stores = await app.inject({ url: `${base}/stores`, headers: headers(clientOrigin) });
  expect(stores.statusCode, stores.body).toBe(200);
  expect(stores.json<IndividualStore[]>().map(item => item.id)).toEqual(["store-b"]);
  for (const origin of [shopOrigin, clientOrigin]) {
    const catalog = await app.inject({ url: `${base}/stores/${shop.id}`, headers: headers(origin) });
    expect(catalog.statusCode, catalog.body).toBe(404);
    expect((await app.inject({ url: cover, headers: headers(origin) })).statusCode).toBe(404);
  }
  expect((await app.inject({ url: cover, headers: headers(adminOrigin, operator) })).statusCode).toBe(200);
  await expect(ordering.checkout(otherCustomer, { ...checkout, fingerprint: otherQuote.fingerprint, idempotencyKey: "new" }))
    .rejects.toMatchObject({ code: "ordering_suspended" });
  expect(await ordering.catalog(shop.id, operator)).toMatchObject({ contactEmail: "operazioni@example.test" });

  const history = (actor: IndividualActor) => app.inject({ url: `${base}/orders`, headers: headers(shopOrigin, actor) });
  expect((await history(customer)).json()).toEqual([expect.objectContaining({ id: existing.order.id })]);
  expect((await history(otherCustomer)).json()).toEqual([]);
  expect(payments.creates).toHaveLength(1);
  const [paymentId] = payments.intents.keys();
  if (!paymentId) throw new Error("Intento di pagamento assente.");
  payments.settle(paymentId, "paid");
  const recover = await app.inject({ method: "POST", url: `${base}/orders/${existing.order.id}/reconcile`, headers: headers(shopOrigin, customer) });
  expect(recover.statusCode, recover.body).toBe(200);
  expect((await history(customer)).json()).toEqual([expect.objectContaining({ id: existing.order.id, payment: "paid" })]);

  const shown = await change(root, { expectedRevision: hidden?.revision, hidden: false });
  expect(shown.statusCode, shown.body).toBe(200);
  expect((await app.inject({ url: `${base}/stores/${shop.id}`, headers: headers(shopOrigin) })).statusCode).toBe(200);
}, 20_000);

it("misura il consumo delle generazioni e chiude il mese alla mezzanotte di Roma", async () => {
  const { app, pool } = await setup();
  const url = `${platform}/ai-usage`;
  const usage = (actor?: IndividualActor) => app.inject({ url, headers: headers(adminOrigin, actor) });
  expect((await usage()).statusCode).toBe(401);
  expect((await usage(operator)).statusCode).toBe(403);

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-02-28T22:59:58.000Z"));
  const providerResponse = vi.fn<typeof fetch>();
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#123456" } }).png().toBuffer();
  const data = [{ b64_json: png.toString("base64") }];
  providerResponse.mockResolvedValueOnce(Response.json({
    usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 }, data
  }));
  providerResponse.mockResolvedValueOnce(Response.json({ data }));
  const save = vi.fn(async () => { throw new Error("Salvataggio immagine non riuscito."); });
  const generation = createImageGenerationService({
    pool, authorize: async () => undefined, admit: async () => undefined,
    loadContext: async () => ({ title: "Pizza", description: "", ingredients: [], details: [], palette: { primary: "#123456", secondary: "#ABCDEF" } }),
    images: {
      save,
      get: async () => null
    },
    provider: createOpenAIImageProvider("sk_test_fixture", providerResponse)
  });
  const generate = async (draftId: string) => {
    const requestId = randomUUID();
    await generation.start(root, shop.id, { draftId, productId: "pizza", requestId });
    await Promise.all([generation.run(requestId), generation.run(requestId)]);
    expect((await generation.get(root, shop.id, requestId)).status).not.toBe("succeeded");
  };

  await generate("draft");
  expect(providerResponse).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledOnce();
  const firstMonth = await usage(root);
  expect(firstMonth.statusCode, firstMonth.body).toBe(200);
  expect(firstMonth.json()).toMatchObject({
    month: "2030-02", trackingSince: expect.any(String),
    inputTokens: 10, outputTokens: 20, totalTokens: 30, unmeasuredRequests: 0
  });
  vi.setSystemTime(new Date("2030-02-28T23:00:01.000Z"));
  await generate("offer:promotion");
  expect((await usage(root)).json()).toMatchObject({
    month: "2030-03", inputTokens: 0, outputTokens: 0, totalTokens: 0, unmeasuredRequests: 1
  });
  expect(providerResponse).toHaveBeenCalledTimes(2);
}, 20_000);
