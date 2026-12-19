// @vitest-environment node
import Stripe from "stripe";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";
import { z } from "zod";
// Independent acceptance tests for the commercial-demo requirements and tool contract.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { IndividualIngredient, MenuDraft } from "@pizzaos/domain";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { createDeliveryService, isRiderProgressAllowed } from "./delivery/delivery-service";
import { loadRestaurantOrderAccess, simulateCards } from "./restaurant-order-access";
import { createDiagnostics } from "./diagnostics";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { buildOrderingApp } from "./http-app";
import { createImageGenerationService, type ImageGenerationProvider } from "./image-generation";
import { loadMenuImageContext } from "./image-generation-context";
import { imageGenerationSchemaSql } from "./image-generation/schema";
import { registerPizzaOsMcp } from "./mcp/http";
import { createPostgresMenuImages } from "./menu-images";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingService } from "./ordering-service";
import { commercialDemoStores } from "./commercial-demo";
import { createGroupOrderingService } from "./group/group-service";
import { cart as individualCart, customer, otherCustomer, memoryRepository, operator, outsider, root, store, TestPayments } from "./promotions/promotions.test-fixture";
import { createStorePromotionsService } from "./store-promotions";

type ToolResult = Awaited<ReturnType<Client["callTool"]>>;
const palette = { primary: "#B74424", secondary: "#0A384F" };
const issuer = "https://admin.example.test";
const orderingDomain = "pizzaos.example.test";
const subdomain = "pizzeria-di-prova";
const publicOrigin = `https://${subdomain}.${orderingDomain}`;
const location = { address: "Via Roma 10, Roma", latitude: 41.9, longitude: 12.6 };
const ingredients: IndividualIngredient[] = [
  { id: "mozzarella", name: "Mozzarella", stock: null },
  { id: "datterini", name: "Datterini gialli", stock: null },
];
const draft: MenuDraft = {
  id: "menu-import",
  name: "Menu pubblicato",
  sections: [{ id: "pizze", name: "Pizze", productIds: ["margherita", "rossa"] }],
  products: [
    { id: "margherita", name: "Margherita", description: "Pomodoro e mozzarella", priceCents: 850, available: true, allergens: ["Latte"],
      ingredients: { mozzarella: 120, datterini: null }, options: [{ id: "extra", name: "Aggiunta pesto", priceCents: 200, ingredients: {} }] },
    { id: "rossa", name: "Rossa Classica", description: "", priceCents: 700, available: true, allergens: [], ingredients: { datterini: null }, options: [] },
  ],
};

function data(result: ToolResult): unknown {
  if ("structuredContent" in result && result.structuredContent !== undefined) return result.structuredContent;
  if (Array.isArray(result.content)) {
    const block: unknown = result.content[0];
    if (block && typeof block === "object" && "text" in block && typeof block.text === "string") {
      try { return JSON.parse(block.text) as unknown; } catch { return block.text; }
    }
  }
  return undefined;
}

function success(result: ToolResult): Record<string, unknown> {
  const value = data(result);
  expect(result.isError, JSON.stringify(value)).not.toBe(true);
  expect(value).toEqual(expect.any(Object));
  return value as Record<string, unknown>;
}

function error(result: ToolResult, code?: string) {
  expect(result.isError).toBe(true);
  expect(data(result)).toMatchObject({ code: code ?? expect.any(String), message: expect.any(String) });
}

const dispose: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of dispose.splice(0).reverse()) await close();
});

async function setup(repository: OrderingRepository = memoryRepository(), seed = true,
  media?: { pool: Pool; provider: ImageGenerationProvider }, sandbox = false) {
  const images = media ? createPostgresMenuImages(media.pool) : undefined;
  const payments = new TestPayments();
  const options = {
    repository, payments, superadminEmails: [root.email], storeImages: images,
    ...(sandbox ? { environment: "test" as const, now: () => new Date("2030-01-01T10:00:00.000Z"), authorizeRiderProgress: isRiderProgressAllowed } : {}),
    storeGeocoding: { signingSecret: "mcp-fixture-signing-secret", search: async () => [location] },
  };
  const service = createOrderingService(options);
  const inventory = service.inventory;
  if (!inventory) throw new Error("Magazzino di prova non disponibile.");
  const offers = createStorePromotionsService(options);
  const admissions: string[] = [];
  const generation = media && images ? createImageGenerationService({
    pool: media.pool,
    images,
    provider: media.provider,
    authorize: async (actor, storeId) => { await service.menu.imageAccess(actor, storeId); },
    loadContext: (actor, storeId, draftId, productId) => loadMenuImageContext(service, actor, storeId, draftId, productId),
    admit: async id => { admissions.push(id); },
  }) : undefined;
  if (seed) {
    await service.saveStore(root, { ...store("store-a"), acceptingOrders: false, clientPalette: palette, orderingSubdomain: subdomain });
    await service.saveStore(root, { ...store("store-b"), acceptingOrders: false, clientPalette: palette });
    await service.invite(root, "store-a", operator.email);
    await service.invite(root, "store-b", outsider.email);
  }
  const storeA = await service.catalog("store-a", root);
  const logs: string[] = [];
  const app = buildOrderingApp({
    service, authenticate: async () => null,
    diagnostics: createDiagnostics({ stream: { write: line => logs.push(line) } }),
  });
  const resource = "http://127.0.0.1/mcp";
  const actors = new Map([["operator-token", operator], ["outsider-token", outsider], ["root-token", root], ["customer-token", customer]]);
  const publicReads: string[] = [];
  const storefrontFetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    expect(request.method).toBe("GET");
    expect(request.headers.has("authorization")).toBe(false);
    expect(request.headers.has("cookie")).toBe(false);
    expect(url.origin).toBe(publicOrigin);
    publicReads.push(url.pathname);
    if (url.pathname === "/") {
      return new Response("<!doctype html><title>Pizzeria di prova</title>", { headers: { "content-type": "text/html" } });
    }
    if (url.pathname === "/api/pilot/v1/pilot/ordering-site") return Response.json({ storeId: storeA.id });
    if (url.pathname === `/api/pilot/v1/pilot/stores/${storeA.id}`) return Response.json(await service.catalog(storeA.id));
    if (url.pathname === `/api/pilot/v1/pilot/stores/${storeA.id}/offers`) return Response.json(await offers.list(storeA.id));
    return new Response(null, { status: 404 });
  };
  const rider = { id: "sandbox-rider", email: "rider@example.test", name: "Rider di prova" };
  const sandboxOrders = sandbox ? {
    customer: async () => customer, rider: async () => rider, phone: "+393331234567",
    delivery: createDeliveryService({ ...options, progress: service.riderProgress }),
    async confirmPayment(order: import("@pizzaos/domain").IndividualOrder) {
      if (!order.providerIntentId) throw new Error("Intento Stripe assente nella fixture.");
      payments.settle(order.providerIntentId, "paid");
    }
  } : undefined;
  registerPizzaOsMcp(app, { resource, issuer, verify: async token => actors.get(token) ?? null,
    service, offers, images, generation, orderingDomain, fetch: storefrontFetch, sandboxOrders });
  await app.ready();
  dispose.push(() => app.close());

  // The actual SDK speaks Streamable HTTP. Fastify injection preserves the
  // wire status, headers and body while keeping CI independent of local ports.
  const send: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const requestHeaders: Record<string, string> = {};
    request.headers.forEach((value, name) => { requestHeaders[name] = value; });
    const response = await app.inject({
      method: request.method as "GET" | "POST" | "DELETE",
      url: new URL(request.url).pathname,
      headers: requestHeaders,
      ...(request.body ? { payload: await request.text() } : {}),
    });
    const headers = new Headers();
    for (const [name, value] of Object.entries(response.headers)) if (typeof value === "string") headers.set(name, value);
    return new Response(response.statusCode === 204 ? null : response.body || null, { status: response.statusCode, headers });
  };
  async function connect(token = "operator-token", lostTool?: string) {
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const body = request.body ? await request.clone().text() : "";
      const response = await send(request);
      if (lostTool && body.includes('"method":"tools/call"') && body.includes(`"name":"${lostTool}"`)) {
        await response.arrayBuffer();
        throw new TypeError("Connessione interrotta dopo la scrittura");
      }
      return response;
    };
    const client = new Client({ name: "pizzaos-contract-test", version: "1.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(resource), {
      requestInit: { headers: { authorization: `Bearer ${token}` } }, fetch,
    }));
    dispose.push(() => client.close());
    return client;
  }
  const workspace = await service.menu.workspace(operator, storeA.id);
  const input = {
    storeId: storeA.id,
    requestId: "import-pizza",
    configurationRevision: storeA.configurationRevision!,
    revision: workspace.revision,
    ingredients,
    draft,
  };
  return { app, connect, service, inventory, repository, storeA, input, actors, publicReads, generation, admissions, logs, rider };
}

const call = (client: Client, name: string, args: Record<string, unknown>) => client.callTool({ name, arguments: args });

async function preview(client: Client, input: Awaited<ReturnType<typeof setup>>["input"]) {
  const result = success(await call(client, "menu_import_preview", input));
  expect(result.fingerprint).toEqual(expect.any(String));
  expect(result.ingredients).toEqual(expect.arrayContaining(ingredients.map(item => expect.objectContaining(item))));
  expect(result.draft).toMatchObject({
    id: input.draft.id,
    sections: input.draft.sections,
    products: input.draft.products.map(product => ({
      id: product.id, name: product.name, priceCents: product.priceCents, ingredients: product.ingredients,
      options: product.options.map(option => ({ id: option.id, priceCents: option.priceCents })),
    })),
  });
  return { ...input, fingerprint: result.fingerprint };
}

describe("MCP Magazzino", () => {
  it("importa una consegna e un conteggio tra sessioni senza duplicati o replay", async () => {
    const f = await setup();
    const a = await f.connect();
    const other = await f.connect();
    const storeId = "store-a";
    const input = { storeId, requestId: "delivery-a", mode: "delivery", lines: [
      { ingredientId: "dough", quantity: 0.125, unit: "pz" },
      { name: "Farina nuova", quantity: 1.25, unit: "kg" }
    ] };
    const plan = success(await call(a, "inventory_import_preview", input));
    const apply = { ...input, fingerprint: plan.fingerprint, confirm: true };
    const read = async () => success(await call(other, "inventory_read", { storeId })).ingredients;
    expect(await read()).not.toContainEqual(expect.objectContaining({ name: "Farina nuova" }));
    error(await call(other, "inventory_import_apply", { ...apply, storeId: "store-b" }), "forbidden");
    const result = success(await call(a, "inventory_import_apply", apply));
    expect(success(await call(other, "inventory_import_status", { storeId, requestId: input.requestId })).receipt).toEqual(result);
    expect(success(await call(other, "inventory_import_apply", apply))).toEqual(result);
    expect(await read()).toContainEqual(expect.objectContaining({ id: "dough", stock: 1000.125 }));
    const rows = z.array(z.object({ ingredientId: z.string() })).parse(result.rows);
    const count = { storeId, requestId: "count-a", mode: "count", lines: [{ ingredientId: rows[1]!.ingredientId, quantity: 750, unit: "g" }] };
    const preview = success(await call(other, "inventory_import_preview", count));
    const stale = success(await call(other, "inventory_import_preview", { ...count, requestId: "stale" }));
    success(await call(a, "inventory_import_apply", { ...count, fingerprint: preview.fingerprint, confirm: true }));
    error(await call(other, "inventory_import_apply", { ...count, requestId: "stale", fingerprint: stale.fingerprint, confirm: true }), "revision_conflict");
    expect(await read()).toContainEqual(expect.objectContaining({ name: "Farina nuova", stock: 0.75 }));
    error(await call(a, "inventory_import_preview", { ...input, lines: [{ name: " farina NUOVA ", quantity: 1, unit: "kg" }] }), "invalid_input");
  });

  const updateStock = {
    storeId: "store-a", ingredientId: "dough", expected: 1000, value: 100,
  };

  it("espone e salva una scorta numerica con ordini aperti, per la sola sede autorizzata", async () => {
    const f = await setup();
    await f.service.saveStore(root, { ...f.storeA, acceptingOrders: true });
    const client = await f.connect();
    expect((await client.listTools()).tools).toContainEqual(expect.objectContaining({
      name: "inventory_set_stock", annotations: expect.objectContaining({ readOnlyHint: false }),
    }));
    expect(success(await call(client, "capabilities", { storeId: "store-a" })).tools).toContainEqual({
      name: "inventory_set_stock", permission: "operator", available: true,
    });
    error(await call(client, "inventory_set_stock", { ...updateStock, storeId: "store-b" }), "forbidden");
    const result = await call(client, "inventory_set_stock", updateStock);
    const saved = success(result);
    expect(saved).toEqual({ storeId: "store-a", ingredientId: "dough", stock: 100, requestId: expect.any(String) });
    expect(f.logs.map(line => JSON.parse(line) as unknown)).toContainEqual(expect.objectContaining({
      operation: "inventory_set_stock", code: "committed", requestId: saved.requestId,
      actorId: operator.id, storeId: "store-a", ingredientId: "dough",
    }));
    expect(success(await call(client, "store_read", { storeId: "store-a" })).ingredients)
      .toContainEqual(expect.objectContaining({ id: "dough", stock: 100 }));
    expect((await f.service.catalog("store-b", root)).ingredients[0].stock).toBe(1000);
  });

  it("conserva campi indipendenti e segnala conflitti senza rebase silenzioso", async () => {
    const f = await setup();
    const client = await f.connect();
    await f.inventory.save(operator, "store-a", {
      updates: [{ ingredientId: "dough", changes: { name: { expected: "Impasto", value: "Impasto speciale" } } }],
      creations: [],
    });
    const results = await Promise.all([
      call(client, "inventory_set_stock", updateStock),
      call(client, "inventory_set_stock", { ...updateStock, value: 200 }),
    ]);
    const applied = results.find(item => !item.isError);
    const rejected = results.find(item => item.isError);
    expect(applied).toBeDefined();
    expect(rejected).toBeDefined();
    error(rejected!, "revision_conflict");
    const inventory = (await f.service.catalog("store-a", root)).ingredients;
    expect(inventory[0]).toMatchObject({ name: "Impasto speciale", stock: success(applied!).stock });
  });

  it("rispetta riserve di gruppo e rifiuta input estranei alla scorta", async () => {
    const f = await setup();
    const client = await f.connect();
    await f.repository.transact(state => {
      state.groupReservations = { group: { storeId: "store-a", recipe: { dough: 1 } } };
    });
    const blocked = await call(client, "inventory_set_stock", { ...updateStock, value: 0 });
    error(blocked, "inventory_changed");
    expect(data(blocked)).toMatchObject({ requestId: expect.any(String) });
    expect(f.logs.map(line => JSON.parse(line) as unknown)).toContainEqual(expect.objectContaining({
      operation: "inventory_set_stock", code: "inventory_changed", actorId: operator.id,
    }));
    error(await call(client, "inventory_set_stock", { ...updateStock, ingredientId: "assente" }), "not_found");
    for (const invalid of [{ value: -1 }, { value: 1.5555 }, { value: "100" }, { value: null }, { value: 100000001 }, { name: "Altro" }]) {
      const rejected = await call(client, "inventory_set_stock", { ...updateStock, ...invalid });
      expect(rejected.isError).toBe(true);
      expect(data(rejected)).toMatch(/-32602: Input validation error/);
    }
    expect((await f.service.catalog("store-a", operator)).ingredients[0].stock).toBe(1000);
  });

  it("rilegge dopo risposta persa e distingue zero da null", async () => {
    const f = await setup();
    await f.inventory.save(operator, "store-a", {
      updates: [{ ingredientId: "dough", changes: { stock: { expected: 1000, value: null } } }],
      creations: [],
    });
    const interrupted = await f.connect("operator-token", "inventory_set_stock");
    const input = { ...updateStock, expected: null, value: 0 };
    await expect(call(interrupted, "inventory_set_stock", input)).rejects.toThrow();
    const client = await f.connect();
    expect(success(await call(client, "store_read", { storeId: "store-a" })).ingredients)
      .toContainEqual(expect.objectContaining({ id: "dough", stock: 0 }));
    error(await call(client, "inventory_set_stock", input), "revision_conflict");
  });
});

async function postgresRepositories() {
  const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
  const target = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test MCP richiede il database PostgreSQL locale pizzaos_individual_test.");
  }
  const namespace = `mcp_contract_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2_000 });
  const pools = Array.from({ length: 2 }, () => new Pool({
    connectionString: database, options: `-c search_path=${namespace}`, connectionTimeoutMillis: 2_000, max: 4,
  }));
  dispose.push(async () => {
    try {
      await Promise.all(pools.map(pool => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`);
    } finally { await admin.end(); }
  });
  const [first, second] = pools;
  await admin.query(`CREATE SCHEMA "${namespace}"`);
  await first.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
  const state: OrderingState = { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
  await first.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)", [JSON.stringify(state)]);
  await first.query(entityOrderingSchemaSql);
  const source = await convertOrderingStorage(first, { apply: false, environment: "test" });
  await convertOrderingStorage(first, { apply: true, environment: "test", expectedSourceHash: source.sourceHash });
  await activateOrderingEntityStorage(first, { environment: "test", expectedSourceHash: source.sourceHash, writersStopped: true });
  return { repositories: [createEntityOrderingRepository(first), createEntityOrderingRepository(second)] as const, pool: first };
}

describe("contratto commerciale PizzaOS tramite client MCP", () => {
  it("non ricrea il saldo simulato dopo rimborso a residuo zero", async () => {
    const { pool } = await postgresRepositories();
    const ids = new Set(["store-a"]);
    const repository = createEntityOrderingRepository(pool, {
      enrichContext: (connection, state, context, write) => loadRestaurantOrderAccess(connection, state, context, write, ids)
    });
    const payments = new TestPayments();
    payments.failCreate = payments.failCancel = payments.failRead = true;
    const now = () => new Date("2030-01-01T10:00:00Z");
    const ordering = createOrderingService({ repository, payments, superadminEmails: [root.email], now });
    const groups = createGroupOrderingService({ repository, ordering, payments, now });
    await ordering.saveStore(root, store("store-a"));
    const host = { actor: customer, capability: "host-browser" };
    const created = await groups.create(host, { storeId: "store-a", lines: individualCart().lines, idempotencyKey: "create" });
    const paid = await groups.payShare(host, created.id, { revision: created.revision, idempotencyKey: "share", simulation: "paid", expectedCents: 2000 });
    const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
    const quote = await groups.quote(host, created.id, { revision: paid.group.revision, fulfillment });
    expect(quote.remainingCents).toBe(0);
    const result = await groups.checkout(host, created.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+393331234567", method: "card", idempotencyKey: "zero" });
    expect(result.order.simulatedCard).toBe(true);
    await groups.refund(root, created.id, { paymentId: paid.payment.id, idempotencyKey: "refund" });
    await groups.recover(host, created.id);
    const [order] = await groups.operations(root, "store-a");
    expect(order.payments).toHaveLength(1);
    expect(order.payments[0].status).toBe("refunded");
    expect(payments.creates).toEqual([]);
  });

  it("simula quota, saldo, ripristino degli anticipi e rimborso senza provider", async () => {
    const { pool } = await postgresRepositories();
    const ids = new Set(["store-a"]);
    const repository = createEntityOrderingRepository(pool, {
      enrichContext: (connection, state, context, write) => loadRestaurantOrderAccess(connection, state, context, write, ids)
    });
    const payments = new TestPayments();
    payments.failCreate = payments.failCancel = payments.failRead = true;
    const now = () => new Date("2030-01-01T10:00:00Z");
    const ordering = createOrderingService({ repository, payments, superadminEmails: [root.email], now });
    const groups = createGroupOrderingService({ repository, ordering, payments, now });
    await ordering.saveStore(root, store("store-a"));
    const host = { actor: customer, capability: "host-browser" };
    const guest = { actor: otherCustomer, capability: "guest-browser" };
    const { lines } = individualCart();
    const created = await groups.create(host, { storeId: "store-a", lines, idempotencyKey: "create" });
    const id = created.id;
    const joined = await groups.join(guest, id, { inviteToken: created.inviteToken!, lines: [{ ...lines[0], productId: "b" }], idempotencyKey: "join" });
    expect(joined.prices?.catalog?.simulatedCard).toBe(true);
    const request = { revision: joined.revision, idempotencyKey: "share", simulation: "paid" as const, expectedCents: 800 };
    await expect(groups.payShare(guest, id, { ...request, expectedCents: 799 })).rejects.toMatchObject({ statusCode: 409 });
    const failed = await groups.payShare(guest, id, { ...request, simulation: "declined", idempotencyKey: "decline" });
    expect(failed.payment.status).toBe("failed");
    request.revision = failed.group.revision;
    const paid = await groups.payShare(guest, id, request);
    expect(paid.payment).toMatchObject({ simulatedCard: true, status: "paid", amountCents: 800 });
    expect((await groups.payShare(guest, id, request)).payment.id).toBe(paid.payment.id);
    await expect(groups.payShare(guest, id, { ...request, simulation: "declined" })).rejects.toMatchObject({ code: "idempotency_conflict" });
    const fulfillment = { mode: "delivery" as const, slotId: "slot", notes: "", address: { text: "Via Roma 10", latitude: 45, longitude: 9 } };
    async function checkout(simulation: "paid" | "declined") {
      const current = await groups.read(host, id);
      const quote = await groups.quote(host, id, { revision: current.revision, fulfillment });
      expect(quote.prepaidCents).toBe(800);
      const input = { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+393331234567", method: "card" as const, simulation, idempotencyKey: simulation };
      const receipt = await groups.checkout(host, id, input);
      if (simulation === "declined") {
        expect((await groups.checkout(host, id, input)).order.id).toBe(receipt.order.id);
        await expect(groups.checkout(host, id, { ...input, simulation: "paid" })).rejects.toMatchObject({ code: "idempotency_conflict" });
      }
      return receipt;
    }
    // Hold A before reserve. A second request observes the mode change and reopens the group.
    const original = ordering.group!.checkout;
    let resume!: () => void;
    let entered!: () => void;
    const gate = new Promise<void>(resolve => { resume = resolve; });
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    ordering.group!.checkout = async (...args) => {
      ordering.group!.checkout = original;
      entered();
      await gate;
      return original(...args);
    };
    const delayed = checkout("paid");
    await waiting;
    ids.clear();
    await expect(groups.recover(host, id)).rejects.toMatchObject({ statusCode: 409 });
    ids.add("store-a");
    resume();
    await expect(delayed).rejects.toMatchObject({ code: "invalid_transition" });
    expect((await checkout("declined")).order.payment).toBe("failed");
    const result = await checkout("paid");
    expect(result.order).toMatchObject({ simulatedCard: true, payment: "paid", settlement: { prepaidCents: 800, paidCents: result.order.quote.totalCents } });
    const partial = await groups.refund(root, id, { paymentId: paid.payment.id, idempotencyKey: "partial" });
    expect(partial.payments.find(p => p.id === paid.payment.id)?.status).toBe("refunded");
    const full = await groups.refund(root, id, { idempotencyKey: "full" });
    expect((await ordering.orders(customer)).find(order => order.id === result.order.id)?.payment).toBe("refunded");
    expect(full.payments.every(p => p.status === "refunded" || p.status === "failed")).toBe(true);
    expect(payments.creates).toEqual([]);
  });

  it("isola le carte simulate, riconcilia gli esiti e completa la consegna senza Stripe", async () => {
    const { pool } = await postgresRepositories();
    const env = { PIZZAOS_RELEASE_TARGET: "sandbox", PIZZAOS_ENVIRONMENT: "test", PIZZAOS_COMMERCIAL_DEMO_STORE_IDS: "store-a" };
    for (const override of [{ PIZZAOS_ENVIRONMENT: "production" }, { PIZZAOS_RELEASE_TARGET: "pilot" },
      { PIZZAOS_RELEASE_TARGET: undefined }, { PIZZAOS_COMMERCIAL_DEMO_STORE_IDS: "" }]) {
      expect((await commercialDemoStores({ ...env, ...override }, pool)).size).toBe(0);
    }
    const ids = await commercialDemoStores(env, pool);
    const registration = { connect_account_id: null, connect_status: "not_connected", oauth_state: null, connect_ready: false };
    expect(simulateCards(ids, "store-a", registration)).toBe(true);
    expect(simulateCards(ids, "store-a", { ...registration, oauth_state: "create:pending" })).toBe(false);
    expect(simulateCards(ids, "store-a", { ...registration, connect_account_id: "acct_test" })).toBe(false);
    const repository = createEntityOrderingRepository(pool, {
      enrichContext: (connection, state, context, write) => loadRestaurantOrderAccess(connection, state, context, write, ids)
    });
    const payments = new TestPayments();
    payments.failCreate = payments.failCancel = payments.failRead = true;
    const service = createOrderingService({ repository, payments, superadminEmails: [root.email], now: () => new Date("2030-01-01T10:00:00Z") });
    for (const id of ["store-a", "store-b"]) await service.saveStore(root, store(id));
    expect(await service.catalog("store-a")).toMatchObject({ simulatedCard: true, acceptingCards: false });
    expect((await service.catalog("store-b")).simulatedCard).toBeUndefined();
    const cart = individualCart({ mode: "delivery", address: { text: "Via Roma 10", latitude: 45, longitude: 9 } });
    const quote = await service.quote(cart, customer);
    const input = { cart, fingerprint: quote.fingerprint, phone: "+393331234567", method: "card" as const, idempotencyKey: randomUUID() };
    await expect(service.checkout(customer, input)).rejects.toMatchObject({ code: "payment_method_unavailable" });
    const app = buildOrderingApp({ service, authenticate: async () => customer });
    dispose.push(() => app.close());
    const submit = (body: object) => app.inject({ method: "POST", url: "/v1/pilot/checkouts", payload: body });
    expect((await submit({ ...input, simulation: "paid", cardNumber: "forbidden" })).statusCode).toBe(400);
    expect((await submit({ ...input, simulation: null })).statusCode).toBe(400);
    const response = await submit({ ...input, simulation: "declined" });
    expect(response.statusCode).toBe(200);
    const rejected = response.json<import("@pizzaos/domain").IndividualCheckoutResult>();
    expect(rejected.clientSecret).toBeUndefined();
    expect(rejected.order).toMatchObject({ status: "cancelled", payment: "failed", reservationReleased: true });
    await service.reconcile(customer, rejected.order.id);
    await expect(service.checkout(customer, { ...input, simulation: "paid" })).rejects.toMatchObject({ code: "idempotency_conflict" });
    const paid = { ...input, simulation: "paid" as const, idempotencyKey: randomUUID() };
    const [first, retry] = await Promise.all([service.checkout(customer, paid), service.checkout(customer, paid)]);
    expect(first.order.id).toBe(retry.order.id);
    const { order } = first;
    expect(order).toMatchObject({ simulatedCard: true, payment: "paid", status: "awaiting_acceptance", providerIntentId: null });
    expect((await service.checkout(customer, paid)).order.id).toBe(order.id);
    for (const action of ["accept", "prepare", "ready", "dispatch", "complete"] as const) {
      await service.action(root, order.id, action === "dispatch" ? { action, riderId: null, expectedAssignment: null } : { action });
    }
    expect((await service.reconcile(customer, order.id)).order.status).toBe("completed");
    const another = await service.checkout(customer, { ...paid, idempotencyKey: randomUUID() });
    await service.invite(root, "store-a", operator.email);
    await pool.query(`INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,provisioned,adopting_existing_store)
      VALUES('demo-owner',$1,$2,'{}','store-a',true,true)`, [operator.id, operator.email]);
    const { port } = createRestaurantOnboarding({ pool, repository, ordering: service, demoStores: ids,
      superadminEmails: [root.email], stripe: new Stripe("sk_test_fixture"), configuration: {
        environment: "test", adminOrigin: "https://admin.example.test", priceId: "price_fixture",
        connectClientId: "ca_fixture", connectWebhookSecret: "whsec_fixture"
      } });
    expect(await port.store(operator, "store-a")).toMatchObject({ simulatedCard: true, canManage: true, connectStatus: "not_connected" });
    await expect(port.connect(outsider, "store-a", "existing")).rejects.toMatchObject({ code: "forbidden" });
    expect((await port.connect(operator, "store-a", "existing")).url).toContain("connect.stripe.com");
    expect((await service.catalog("store-a")).simulatedCard).toBeUndefined();
    await expect(service.checkout(customer, { ...input, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "payment_method_unavailable" });
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id='acct_test',connect_ready=true,connect_status='ready',oauth_state=NULL WHERE store_id='store-a'");
    expect(await service.catalog("store-a")).toMatchObject({ checkoutCard: "acct_test", acceptingCards: true });
    await expect(service.checkout(customer, { ...paid, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "payment_method_unavailable" });
    await service.action(customer, another.order.id, { action: "cancel" });
    expect((await service.reconcile(customer, another.order.id)).order).toMatchObject({ payment: "refunded", refundId: null });
    expect(payments.creates).toEqual([]);
  }, 30_000);

  it("apre il pilota e completa una consegna di test con lo storage PostgreSQL", async () => {
    const { pool } = await postgresRepositories();
    const repository = createEntityOrderingRepository(pool, { enrichContext: loadRestaurantOrderAccess });
    const f = await setup(repository, true, undefined, true);
    const client = await f.connect();
    const imported = success(await call(client, "menu_import_apply", await preview(client, f.input)));
    const storeId = f.storeA.id;
    success(await call(client, "menu_publish", { storeId, revision: imported.revision, draftId: draft.id, confirm: true }));
    const saved = await f.service.catalog(storeId, root);
    const target = { storeId, menuId: draft.id, promotionIds: [] };
    success(await call(client, "storefront_verify", target));
    success(await call(client, "store_sandbox_activate", { ...target, configurationRevision: saved.configurationRevision, confirm: true }));
    expect(success(await call(client, "storefront_sandbox_verify", target))).toMatchObject({
      acceptingOrders: true, slots: [expect.objectContaining({ id: "slot" })]
    });
    const { riderId } = success(await call(client, "sandbox_rider_enable", {
      storeId, email: f.rider.email, name: f.rider.name, confirm: true
    }));
    const cart = { mode: "delivery", slotId: "slot", notes: "", address: { text: "Indirizzo di prova", latitude: 45, longitude: 9 },
      lines: [{ productId: "margherita", quantity: 1, notes: "", optionIds: [] }] };
    const quote = success(await call(client, "sandbox_order_quote", { storeId, cart }));
    const key = { storeId, requestId: randomUUID() };
    success(await call(client, "sandbox_order_checkout", { ...key, cart, fingerprint: quote.fingerprint, method: "card", confirm: true }));
    expect(success(await call(client, "sandbox_order_pay", { ...key, confirm: true }))).toMatchObject({
      order: { payment: "paid", stripeEvidence: "test_payment_reconciled" }
    });
    for (const action of ["accept", "prepare", "ready", "dispatch", "complete"]) {
      const current = success(await call(client, "sandbox_order_read", key)).order;
      expect(current).toMatchObject({ revision: expect.any(Number) });
      const { revision } = current as { revision: number };
      success(await call(client, "sandbox_order_advance", {
        ...key, action, revision, ...(action === "dispatch" ? { riderId, expectedAssignment: null } : {})
      }));
    }
    expect(success(await call(client, "sandbox_order_read", key))).toMatchObject({
      order: { status: "completed", customerStatus: "completed", payment: "paid", assignment: { riderId } }
    });
  }, 20_000);

  it("conferma l’indirizzo e configura la palette prima del catalogo, separando email pubblica e accesso", async () => {
    const f = await setup();
    const client = await f.connect("root-token");
    const ordinary = await f.connect();
    const candidateStore = { storeId: "new-store", name: "Pizzeria di prova", palette };
    error(await call(ordinary, "store_create", candidateStore));
    const lookup = success(await call(client, "store_address_search", { storeId: candidateStore.storeId, query: "Via Roma 10" }));
    expect(lookup.candidates).toMatchObject([{ address: location.address, confirmation: expect.any(String) }]);
    const addressConfirmation = (lookup.candidates as { confirmation: string }[])[0].confirmation;
    error(await call(client, "store_create", { ...candidateStore, addressConfirmation: addressConfirmation.slice(1) }), "invalid_input");
    const created = success(await call(client, "store_create", { ...candidateStore, addressConfirmation }));
    expect(created).toMatchObject({
      id: candidateStore.storeId, name: candidateStore.name, acceptingOrders: false, clientPalette: palette, products: [], ...location,
    });
    expect(success(await call(client, "store_search", { query: candidateStore.name }))).toMatchObject({
      stores: [expect.objectContaining({ id: candidateStore.storeId, name: candidateStore.name })],
    });
    expect(success(await call(ordinary, "store_search", { query: candidateStore.name }))).toMatchObject({ stores: [] });

    const panelProfile = await f.service.catalog(candidateStore.storeId, root);
    const withTimeZone = await f.service.saveStore(root, { ...panelProfile, timeZone: "Europe/Paris" });
    const contacts = { contactEmail: customer.email, contactPhone: "+390612345678" };
    const contactSaved = success(await call(client, "store_profile_save", {
      storeId: candidateStore.storeId, configurationRevision: withTimeZone.configurationRevision, changes: contacts,
    }));
    expect(contactSaved).toMatchObject({ ...contacts, timeZone: withTimeZone.timeZone });
    const profileChange = {
      storeId: candidateStore.storeId, configurationRevision: contactSaved.configurationRevision, changes: { orderingSubdomain: "pizzeria-di-prova-2" },
    };
    expect((await call(client, "store_profile_save", profileChange)).isError).toBe(true);
    const saved = success(await call(client, "store_profile_save", { ...profileChange, confirmSubdomain: true }));
    expect(saved).toMatchObject({ ...contacts, timeZone: withTimeZone.timeZone, acceptingOrders: false, orderingSubdomain: profileChange.changes.orderingSubdomain });
    expect((await f.service.session(customer)).storeIds).toEqual([]);
    expect((await call(client, "store_operator_grant", { storeId: candidateStore.storeId, email: customer.email, confirm: false })).isError).toBe(true);
    success(await call(client, "store_operator_grant", { storeId: candidateStore.storeId, email: customer.email, confirm: true }));
    expect((await f.service.session(customer)).storeIds).toContain(candidateStore.storeId);
  });

  it("richiede autenticazione, separa sedi e ruoli e nega l’accesso dopo revoca", async () => {
    const f = await setup();
    const unauthorized = await f.app.inject({ method: "POST", url: "/mcp", headers: { "content-type": "application/json" }, payload: {} });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.headers["www-authenticate"]).toMatch(/Bearer.*resource_metadata/i);
    const client = await f.connect();
    expect((await client.listTools()).tools.map(tool => tool.name)).toEqual(expect.arrayContaining(["capabilities", "menu_read", "menu_import_apply"]));
    error(await call(client, "store_operator_grant", { storeId: f.storeA.id, email: customer.email, confirm: true }));
    expect((await f.service.session(customer)).storeIds).toEqual([]);
    const outsiderClient = await f.connect("outsider-token");
    const toApply = await preview(client, f.input);
    error(await call(outsiderClient, "menu_import_apply", toApply), "forbidden");
    expect((await f.service.menu.workspace(operator, f.storeA.id)).drafts).toEqual([]);
    await f.service.invite(root, f.storeA.id, customer.email);
    await f.service.invite(root, "store-b", customer.email);
    const customerClient = await f.connect("customer-token");
    const allowed = await customerClient.listTools();
    expect(allowed.tools.map(tool => tool.name)).toContain("menu_read");
    success(await call(customerClient, "menu_read", { storeId: f.storeA.id }));
    await f.repository.transact(state => {
      state.memberships = state.memberships.filter(item => item.email !== customer.email || item.storeId !== f.storeA.id);
    });
    error(await call(customerClient, "menu_read", { storeId: f.storeA.id }), "forbidden");
    success(await call(customerClient, "menu_read", { storeId: "store-b" }));
    f.actors.delete("customer-token");
    await expect(call(customerClient, "menu_read", { storeId: f.storeA.id })).rejects.toThrow();
  });

  it("recupera un commit con risposta persa, senza duplicare ingredienti o bozza", async () => {
    const f = await setup();
    const client = await f.connect("operator-token", "menu_import_apply");
    const toApply = await preview(client, f.input);
    expect((await f.service.menu.workspace(operator, f.storeA.id)).drafts).toEqual([]);
    expect((await f.service.catalog(f.storeA.id, operator)).ingredients.map(item => item.id)).not.toContain("mozzarella");
    await expect(call(client, "menu_import_apply", toApply)).rejects.toThrow("Connessione interrotta");

    const resumed = await f.connect();
    const receipt = success(await call(resumed, "menu_import_status", { storeId: f.storeA.id, requestId: f.input.requestId })).receipt as Record<string, unknown>;
    expect(receipt).toMatchObject({ draftId: draft.id, revision: f.input.revision + 1, configurationRevision: expect.any(String) });
    expect(success(await call(resumed, "menu_import_apply", toApply))).toMatchObject(receipt);

    const reordered = toApply.draft.products.map(product => ({ ...product, ingredients: Object.fromEntries(Object.entries(product.ingredients).reverse()) }));
    expect(success(await call(resumed, "menu_import_apply", { ...toApply, draft: { ...draft, products: reordered } }))).toMatchObject(receipt);
    const different = { ...draft, products: draft.products.map(product => ({ ...product, priceCents: product.priceCents + 100 })) };
    error(await call(resumed, "menu_import_apply", { ...toApply, draft: different }), "idempotency_conflict");

    const canonical = await f.service.menu.workspace(operator, f.storeA.id);
    expect(canonical.drafts.map(item => item.id)).toEqual([draft.id]);
    expect(canonical.drafts[0]?.products.map(item => item.id)).toEqual(["margherita", "rossa"]);
    expect((await f.service.catalog(f.storeA.id, operator)).ingredients.filter(item => item.id === "mozzarella")).toHaveLength(1);
    expect(canonical.published.id).not.toBe(draft.id);
  });

  it("riconcilia la stessa scrittura attraverso due istanze con transazioni PostgreSQL", async () => {
    const { repositories: [left, right] } = await postgresRepositories();
    const primary = await setup(left);
    const restarted = await setup(right, false);
    const losingClient = await primary.connect("operator-token", "menu_import_apply");
    const otherClient = await restarted.connect();
    const toApply = await preview(losingClient, primary.input);
    const [lost, confirmed] = await Promise.allSettled([
      call(losingClient, "menu_import_apply", toApply), call(otherClient, "menu_import_apply", toApply),
    ]);
    expect(lost).toMatchObject({ status: "rejected" });
    expect(confirmed.status).toBe("fulfilled");
    if (confirmed.status !== "fulfilled") throw confirmed.reason;
    const receipt = success(confirmed.value);
    expect(receipt).toMatchObject({ draftId: draft.id, revision: primary.input.revision + 1 });
    expect(success(await call(otherClient, "menu_import_status", { storeId: primary.storeA.id, requestId: primary.input.requestId }))).toMatchObject({ receipt });
    expect((await restarted.service.menu.workspace(operator, primary.storeA.id)).drafts.map(item => item.id)).toEqual([draft.id]);
    expect((await restarted.service.catalog(primary.storeA.id, operator)).ingredients.filter(item => item.id === "mozzarella")).toHaveLength(1);
  }, 30_000);

  it("riusa l’originale e recupera una generazione senza doppio invio o applicazione automatica", async () => {
    const { repositories: [repository], pool } = await postgresRepositories();
    await pool.query(imageGenerationSchemaSql);
    const bytes = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#B74424" } }).png().toBuffer();
    const generated: string[] = [];
    const f = await setup(repository, true, { pool, provider: {
      async generate({ prompt }) {
        generated.push(prompt);
        return { type: "image/png", bytes };
      },
    } });
    const client = await f.connect();
    const startClient = await f.connect("operator-token", "image_generation_start");
    const toApply = await preview(client, f.input);
    success(await call(client, "menu_import_apply", toApply));
    const storeId = f.storeA.id;
    const original = { storeId, contentType: "image/png", base64: bytes.toString("base64"), authorized: true };
    const uploaded = success(await call(client, "image_upload", original));
    expect(uploaded.imageId).toEqual(expect.any(String));
    expect(success(await call(client, "image_upload", original))).toMatchObject({ imageId: uploaded.imageId });
    const canonical = () => f.service.menu.workspace(operator, storeId);
    success(await call(client, "menu_photo_apply", {
      storeId, draftId: draft.id, productId: "margherita", revision: (await canonical()).revision, imageId: uploaded.imageId,
    }));
    const start = { storeId, draftId: draft.id, productId: "rossa", requestId: randomUUID() };
    await expect(call(startClient, "image_generation_start", start)).rejects.toThrow("Connessione interrotta");
    const generation = success(await call(client, "image_generation_read", { storeId, requestId: start.requestId }));
    expect(generation).toMatchObject({ id: start.requestId, productId: "rossa", status: "queued" });
    expect(success(await call(client, "image_generation_start", start))).toMatchObject(generation);
    expect(f.admissions).toEqual([start.requestId]);

    await f.generation!.run(start.requestId);
    await f.generation!.run(start.requestId);
    expect(generated).toHaveLength(1);
    expect(generated[0]).toContain("Rossa Classica");
    const latest = success(await call(client, "image_generation_latest", { storeId, draftId: draft.id, productId: "rossa" }));
    expect(latest).toMatchObject({ generation: { id: start.requestId, status: "succeeded", imageId: expect.any(String) } });
    expect((await canonical()).drafts[0]?.products.find(product => product.id === "rossa")?.imageId).toBeUndefined();
    const imageId = (latest.generation as { imageId: string }).imageId;
    const image = await call(client, "image_read", { storeId, imageId });
    expect(success(image)).toMatchObject({ imageId });
    expect(image.content).toEqual(expect.arrayContaining([expect.objectContaining({ type: "image", mimeType: "image/webp", data: expect.any(String) })]));
    success(await call(client, "menu_photo_apply", { storeId, draftId: draft.id, productId: "rossa", revision: (await canonical()).revision, imageId }));
    expect((await canonical()).drafts[0]?.products).toMatchObject([
      { id: "margherita", imageId: uploaded.imageId }, { id: "rossa", imageId },
    ]);

    success(await call(client, "menu_publish", { storeId, revision: (await canonical()).revision, draftId: draft.id, confirm: true }));
    const publishedStart = { storeId, draftId: `published:${draft.id}`, productId: "rossa", requestId: randomUUID() };
    expect(success(await call(client, "image_generation_start", publishedStart))).toMatchObject({
      id: publishedStart.requestId, draftId: publishedStart.draftId, status: "queued"
    });
    await f.generation!.run(publishedStart.requestId);
    expect(success(await call(client, "image_generation_latest", { storeId, draftId: publishedStart.draftId, productId: "rossa" }))).toMatchObject({
      generation: { id: publishedStart.requestId, status: "succeeded", imageId: expect.any(String) }
    });
    expect((await canonical()).published.products.find(product => product.id === "rossa")?.imageId).toBe(imageId);
  }, 30_000);

  it("rifiuta un’anteprima superata da una modifica del pannello senza aggiungere prodotti o scorte", async () => {
    const f = await setup();
    const client = await f.connect();
    const toApply = await preview(client, f.input);
    const panelDraft = { ...draft, id: "panel-draft", name: "Bozza del pannello", products: [], sections: [] };
    await f.service.menu.saveDraft(operator, f.storeA.id, f.input.revision, panelDraft);
    error(await call(client, "menu_import_apply", toApply), "revision_conflict");
    expect((await f.service.menu.workspace(operator, f.storeA.id)).drafts.map(item => item.id)).toEqual([panelDraft.id]);
    expect((await f.service.catalog(f.storeA.id, operator)).ingredients.map(item => item.id)).not.toContain("mozzarella");
  });

  it("mantiene categorie, prezzo, impasto, formato e supplemento nella proiezione pubblicata", async () => {
    const f = await setup();
    const client = await f.connect();
    const component = (id: string, name: string, priceCents = 0) => ({ id, name, description: "", priceCents, available: true, ingredients: {} });
    const pizza: MenuDraft = {
      id: draft.id, name: draft.name, products: [], sections: [{ id: "pizze", name: "Pizze", productIds: ["margherita"] }],
      pizzaCatalog: {
        inventoryMode: "dough-format", bases: [],
        defaults: { doughId: "classico", baseId: "", formatId: "tonda" },
        doughs: [
          { ...component("classico", "Classico"), inventoryIngredientId: "panetto" },
          { ...component("integrale", "Integrale", 150), inventoryIngredientId: "crusca" },
        ],
        formats: [
          { ...component("tonda", "Tonda"), doughQuantity: 1 },
          { ...component("maxi", "Maxi", 400), doughQuantity: 2 },
        ],
        toppings: [{ ...component("pomodoro", "Datterini gialli"), category: "Ingredienti", ingredients: { datterini: 1 } }],
        tastes: [{
          id: "margherita", name: "Margherita", description: "", priceCents: 850, available: true, standardDoughId: "classico",
          standardBaseId: "", standardFormatId: "tonda", doughIds: ["classico", "integrale"], baseIds: [], formatIds: ["tonda", "maxi"],
          toppingIds: [], includedToppingIds: ["pomodoro"],
        }],
        formulas: [],
      },
    };
    const request = { ...f.input, ingredients: [...ingredients, { id: "panetto", name: "Panetto", stock: null }, { id: "crusca", name: "Crusca", stock: null }], draft: pizza };
    const analysis = success(await call(client, "menu_import_preview", request));
    const variants = {
      doughs: expect.arrayContaining([expect.objectContaining({ id: "integrale", priceCents: 150 })]),
      formats: expect.arrayContaining([expect.objectContaining({ id: "maxi", doughQuantity: 2, priceCents: 400 })]),
    };
    expect(analysis.draft).toMatchObject({ sections: pizza.sections, pizzaCatalog: variants });
    const applied = success(await call(client, "menu_import_apply", { ...request, fingerprint: analysis.fingerprint }));
    const workspace = success(await call(client, "menu_read", { storeId: f.storeA.id }));
    expect(workspace.drafts).toMatchObject([{ id: pizza.id, pizzaCatalog: variants }]);
    const selection = { storeId: f.storeA.id, revision: applied.revision, draftId: draft.id };
    const impact = success(await call(client, "menu_publication_preview", selection));
    success(await call(client, "menu_publish", { ...selection, promotionRevision: impact.promotionRevision, confirm: true }));
    const published = await f.service.catalog(f.storeA.id);
    expect(published.menu?.sections).toEqual(pizza.sections);
    expect(published.products).toMatchObject([{ name: "Margherita", priceCents: 850, options: expect.arrayContaining([
      expect.objectContaining({ id: "dough:integrale", priceCents: 150 }),
      expect.objectContaining({ id: "format:maxi", priceCents: 400 }),
    ]) }]);
  });

  it("rifiuta l’import se il pannello riapre gli ordini tra anteprima e commit", async () => {
    const f = await setup();
    const client = await f.connect();
    const toApply = await preview(client, f.input);
    await f.service.saveStore(root, { ...f.storeA, acceptingOrders: true });
    error(await call(client, "menu_import_apply", toApply));
    const canonical = await f.service.catalog(f.storeA.id, operator);
    expect(canonical.acceptingOrders).toBe(true);
    expect(canonical.ingredients.map(item => item.id)).not.toContain("mozzarella");
    expect((await f.service.menu.workspace(operator, f.storeA.id)).drafts).toEqual([]);
  });

  it("salva e rilegge una modifica del menu attivo tramite MCP con ordini aperti", async () => {
    const { repositories: [repository] } = await postgresRepositories();
    const f = await setup(repository);
    const client = await f.connect();
    const imported = success(await call(client, "menu_import_apply", await preview(client, f.input)));
    const storeId = f.storeA.id;
    success(await call(client, "menu_publish", { storeId, revision: imported.revision, draftId: draft.id, confirm: true }));
    const savedStore = await f.service.catalog(storeId, root);
    await f.service.saveStore(root, { ...savedStore, acceptingOrders: true });

    const capabilities = success(await call(client, "capabilities", { storeId }));
    expect(capabilities.tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "menu_update_published", available: true }),
      expect.objectContaining({ name: "menu_publish", available: false }),
    ]));
    const workspace = await f.service.menu.workspace(operator, storeId);
    const current = workspace.published.products.find(product => product.id === "margherita");
    if (!current) throw new Error("Prodotto assente nella fixture");
    const input = {
      storeId, menuId: workspace.published.id, changes: [
        { path: ["products", "margherita", "priceCents"], expected: current.priceCents, value: 1000 },
        { path: ["products", "margherita", "description"], expected: current.description, value: "Pomodoro e mozzarella" },
      ]
    };
    const patched = success(await call(client, "menu_update_published", input));
    expect(patched).toMatchObject({ published: { id: workspace.published.id }, drafts: workspace.drafts });
    expect(success(await call(client, "menu_read", { storeId }))).toEqual(patched);
    expect((await f.service.catalog(storeId)).products).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "margherita", priceCents: 1000, description: "Pomodoro e mozzarella" })
    ]));
    error(await call(client, "menu_update_published", input), "revision_conflict");
  }, 30_000);

  it("richiede conferma per menu e banner e verifica il link attraverso letture anonime", async () => {
    const f = await setup();
    const client = await f.connect();
    const toApply = await preview(client, f.input);
    const imported = success(await call(client, "menu_import_apply", toApply));
    const selection = { storeId: f.storeA.id, revision: imported.revision, draftId: draft.id };
    const impact = success(await call(client, "menu_publication_preview", selection));
    expect(impact.promotionRevision).toEqual(expect.any(String));
    expect((await call(client, "menu_publish", { ...selection, promotionRevision: impact.promotionRevision, confirm: false })).isError).toBe(true);
    expect((await f.service.catalog(f.storeA.id)).menu?.id).not.toBe(draft.id);
    success(await call(client, "menu_publish", { ...selection, promotionRevision: impact.promotionRevision, confirm: true }));

    const created = success(await call(client, "promotion_create", { storeId: f.storeA.id, requestId: "banner-demo" }));
    const old = created.draft as Record<string, unknown>;
    const changes = {
      title: { expected: old.title, value: "Il bosco conviene" },
      caption: { expected: old.caption, value: "Pizza in offerta per la tua serata" },
      description: { expected: old.description, value: "Una pizza da configurare con le tue scelte." },
      productId: { expected: old.productId, value: "margherita" },
      offer: { expected: old.offer, value: { kind: "price", value: 600 } },
      inHome: { expected: old.inHome, value: true },
    };
    const saved = success(await call(client, "promotion_save", { storeId: f.storeA.id, promotionId: created.id, changes }));
    const target = { storeId: f.storeA.id, menuId: draft.id, promotionIds: [created.id] };
    error(await call(client, "storefront_verify", target));
    const promotion = { storeId: f.storeA.id, promotionId: created.id, revision: saved.revision };
    expect((await call(client, "promotion_publish", { ...promotion, confirm: false })).isError).toBe(true);
    success(await call(client, "promotion_publish", { ...promotion, confirm: true }));
    expect(success(await call(client, "storefront_verify", target))).toMatchObject({ url: expect.stringContaining(publicOrigin) });
    expect(f.publicReads).toEqual(expect.arrayContaining([
      "/", "/api/pilot/v1/pilot/ordering-site", `/api/pilot/v1/pilot/stores/${f.storeA.id}`, `/api/pilot/v1/pilot/stores/${f.storeA.id}/offers`,
    ]));
    expect(await f.service.catalog(f.storeA.id)).toMatchObject({ id: f.storeA.id, acceptingOrders: false, menu: { id: draft.id } });
  });
});
