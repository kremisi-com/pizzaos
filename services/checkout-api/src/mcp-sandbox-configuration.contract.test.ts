// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { IndividualActor } from "@pizzaos/domain";
import { afterEach, describe, expect, it } from "vitest";
import { makePizzaOsMcpServer } from "./mcp/http";
import { createOrderingService } from "./ordering-service";
import { createStorePromotionsService } from "./store-promotions";
import { memoryRepository, operator, outsider, root, store, TestPayments } from "./promotions/promotions.test-fixture";

const storeId = "store-a";
const menuId = "menu-sandbox";
const menuTarget = { storeId, menuId, promotionIds: ["banner-sandbox"] };
const domain = "pizzaos.example.test";
const subdomain = "sede-sandbox";
const origin = `https://${subdomain}.${domain}`;
const band = { upToKm: 3, feeCents: 250, minimumCents: 1500 };
const window = { startMinute: 720, endMinute: 780, capacity: 4 };
const days = Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1, windows: [window] }));
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

async function setup(environment: "test" | "production" = "test") {
  const options = {
    repository: memoryRepository(), payments: new TestPayments(), superadminEmails: [root.email],
    now: () => new Date("2030-01-01T10:00:00.000Z"), activateOrderCalendar: true, environment,
  };
  const service = createOrderingService(options);
  const offers = createStorePromotionsService({ ...options, id: () => "banner-sandbox" });
  const source = store(storeId);
  await service.saveStore(root, { ...source, acceptingOrders: false, orderingSubdomain: subdomain });
  await service.saveStore(root, { ...store("store-b"), acceptingOrders: false });
  const workspace = await service.menu.workspace(operator, storeId);
  const draft = await service.menu.saveDraft(operator, storeId, workspace.revision, {
    id: menuId, name: "Menu collaudo", products: source.products,
    sections: [{ id: "pizze", name: "Pizze", productIds: source.products.map(product => product.id) }],
  });
  await service.menu.publish(operator, storeId, draft.revision, menuId);
  const banner = await offers.create(operator, storeId, { requestId: "banner" });
  const featured = await offers.save(operator, storeId, banner.id, { changes: {
    title: { expected: "", value: "Offerta prova" },
    inHome: { expected: false, value: true },
    productId: { expected: "", value: source.products[0].id },
    offer: { expected: { kind: "price", value: 0 }, value: { kind: "price", value: 500 } }
  } });
  await offers.publish(operator, storeId, banner.id, { revision: featured.revision });

  const publicReads: string[] = [];
  const publicState = {
    resolvedStoreId: storeId,
    inHome: true,
    omitAvailability: false,
    includeFullSlot: false,
    afterCatalogRead: undefined as (() => Promise<void>) | undefined,
  };
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    expect(url.origin).toBe(origin);
    expect(request.method).toBe("GET");
    expect(request.headers.has("authorization")).toBe(false);
    expect(request.headers.has("cookie")).toBe(false);
    publicReads.push(url.pathname);
    const pilot = "/api/pilot/v1/pilot";
    if (url.pathname === "/") {
      return new Response("<!doctype html><title>Sede sandbox</title>", { headers: { "content-type": "text/html" } });
    }
    if (url.pathname === `${pilot}/ordering-site`) return Response.json({ storeId: publicState.resolvedStoreId });
    if (url.pathname === `${pilot}/stores/${storeId}/offers`) {
      return Response.json([{ id: "banner-sandbox", inHome: publicState.inHome }]);
    }
    if (url.pathname === `${pilot}/stores/${storeId}`) {
      const current = await service.catalog(storeId);
      await publicState.afterCatalogRead?.();
      if (publicState.omitAvailability) return Response.json({ ...current, slots: [] });
      if (publicState.includeFullSlot) {
        return Response.json({ ...current, slots: [...current.slots, { ...current.slots[0], id: "fascia-esaurita", capacity: 0 }] });
      }
      return Response.json(current);
    }
    return new Response(null, { status: 404 });
  };

  async function connect(actor: IndividualActor = operator) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "collaudo-mcp-configurazione", version: "1.0.0" });
    const server = makePizzaOsMcpServer({
      resource: "https://api.example.test/mcp", issuer: "https://admin.example.test",
      verify: async () => null, service, orderingDomain: domain, fetch,
    }, actor);
    cleanups.push(() => server.close(), () => client.close());
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return client;
  }
  const client = await connect();
  const read = () => service.catalog(storeId, operator);
  const activate = async (configurationRevision?: string, caller = client) => call(caller, "store_sandbox_activate", {
    ...menuTarget, configurationRevision: configurationRevision ?? (await read()).configurationRevision, confirm: true,
  });
  return { client, connect, service, offers, read, activate, publicReads, publicState };
}

function call(client: Client, name: string, args: Record<string, unknown>) {
  return client.callTool({ name, arguments: args });
}

type ToolResult = Awaited<ReturnType<typeof call>>;
function success(result: ToolResult) {
  expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
  return result.structuredContent;
}

function failure(result: ToolResult, code?: string) {
  expect(result.isError).toBe(true);
  if (code === "invalid_input") {
    expect(result.content).toContainEqual({ type: "text", text: expect.stringMatching(/"code":"invalid_input"|MCP error -32602/) });
  } else if (code) {
    expect(result.content).toContainEqual({ type: "text", text: expect.stringContaining(`"code":"${code}"`) });
  }
}

describe("configurazione MCP di una sede pilota", () => {
  it("rifiuta l’apertura se un banner viene sospeso dopo la lettura anonima", async () => {
    const f = await setup();
    f.publicState.afterCatalogRead = async () => {
      const { items: [banner] } = await f.offers.adminList(operator, storeId);
      await f.offers.suspend(operator, storeId, banner.id, { revision: banner.revision });
    };
    failure(await f.activate(), "revision_conflict");
    expect(await f.read()).toMatchObject({ acceptingOrders: false });
  });
  it("salva calendario e zone insieme, conserva i campi omessi e rifiuta input incompatibili", async () => {
    const f = await setup();
    const before = await f.read();
    const orderSchedule = { revision: before.orderSchedule!.revision, days };
    const payload = { storeId, configurationRevision: before.configurationRevision, changes: { deliveryBands: [band], orderSchedule } };
    expect(success(await call(f.client, "store_profile_save", payload))).toMatchObject({
      acceptingOrders: false, deliveryBands: [band], orderSchedule: { revision: orderSchedule.revision + 1, days },
    });
    failure(await call(f.client, "store_profile_save", payload), "revision_conflict");

    const updated = await f.read();
    const save = (changes: Record<string, unknown>) => call(f.client, "store_profile_save", {
      storeId, configurationRevision: updated.configurationRevision, changes,
    });
    failure(await save({ orderSchedule: { revision: orderSchedule.revision, days: days.map(day => ({ ...day, windows: [] })) } }), "revision_conflict");
    failure(await save({ orderSchedule: { revision: updated.orderSchedule!.revision, days: days.slice(1) } }), "invalid_input");
    failure(await save({ orderSchedule: { revision: updated.orderSchedule!.revision, days: days.map(day => ({ ...day, windows: [window, window] })) } }), "invalid_input");
    failure(await save({ deliveryBands: null }), "invalid_input");
    expect(success(await save({ deliveryBands: [] }))).toMatchObject({ deliveryBands: [], orderSchedule: updated.orderSchedule });
  });

  it("verifica catalogo sospeso, apre una sola volta e controlla le fasce pubbliche", async () => {
    const f = await setup();
    const suspended = await f.read();
    expect(success(await call(f.client, "storefront_verify", menuTarget))).toMatchObject({ ...menuTarget, url: origin, acceptingOrders: false });
    failure(await call(f.client, "storefront_sandbox_verify", menuTarget), "service_unavailable");

    f.publicReads.length = 0;
    expect(success(await f.activate())).toMatchObject({ acceptingOrders: true });
    expect(f.publicReads).toEqual(expect.arrayContaining(["/", "/api/pilot/v1/pilot/ordering-site", `/api/pilot/v1/pilot/stores/${storeId}`]));
    const active = await f.read();
    await f.activate(suspended.configurationRevision);
    expect(await f.read()).toMatchObject({ acceptingOrders: true, configurationRevision: active.configurationRevision });
    failure(await call(f.client, "storefront_verify", menuTarget), "service_unavailable");

    f.publicState.includeFullSlot = true;
    const verified = success(await call(f.client, "storefront_sandbox_verify", menuTarget));
    expect(verified).toMatchObject({
      ...menuTarget, url: origin, acceptingOrders: true,
      slots: expect.arrayContaining([expect.objectContaining({ id: expect.any(String), startsAt: expect.any(String), capacity: expect.any(Number) })]),
    });
    expect(verified).toHaveProperty("acceptingCards");
    expect(verified).not.toMatchObject({ slots: expect.arrayContaining([expect.objectContaining({ id: "fascia-esaurita" })]) });
    f.publicState.omitAvailability = true;
    failure(await call(f.client, "storefront_sandbox_verify", menuTarget), "service_unavailable");
  });

  it("mantiene la sede sospesa se il sito è errato, l’operatore è esterno o mancano fasce", async () => {
    const f = await setup();
    failure(await f.activate(undefined, await f.connect(outsider)), "forbidden");
    expect(f.publicReads).toEqual([]);
    f.publicState.inHome = false;
    failure(await f.activate(), "service_unavailable");
    f.publicState.inHome = true;
    f.publicState.resolvedStoreId = "store-b";
    failure(await f.activate(), "service_unavailable");
    f.publicState.resolvedStoreId = storeId;

    const before = await f.read();
    success(await call(f.client, "store_profile_save", {
      storeId, configurationRevision: before.configurationRevision,
      changes: { orderSchedule: { revision: before.orderSchedule!.revision, days: days.map(day => ({ ...day, windows: [] })) } },
    }));
    failure(await f.activate(), "slot_unavailable");
    expect(await f.read()).toMatchObject({ acceptingOrders: false });
  });

  it("ricontrolla la configurazione dopo la lettura anonima e rifiuta una revisione tardiva", async () => {
    const f = await setup();
    const before = await f.read();
    f.publicState.afterCatalogRead = async () => {
      const result = await call(f.client, "store_profile_save", {
        storeId, configurationRevision: before.configurationRevision, changes: { deliveryBands: [band] },
      });
      success(result);
    };
    failure(await f.activate(before.configurationRevision), "revision_conflict");
    expect(await f.read()).toMatchObject({ acceptingOrders: false, deliveryBands: [band] });
  });

  it("rifiuta una pubblicazione cambiata dopo la lettura del catalogo anonimo", async () => {
    const f = await setup();
    const before = await f.read();
    f.publicState.afterCatalogRead = async () => {
      const current = await f.service.menu.workspace(operator, storeId);
      const replacement = { ...current.published, id: "menu-sostitutivo" };
      const saved = await f.service.menu.saveDraft(operator, storeId, current.revision, replacement);
      await f.service.menu.publish(operator, storeId, saved.revision, replacement.id);
    };
    failure(await f.activate(before.configurationRevision), "revision_conflict");
    expect(await f.read()).toMatchObject({ acceptingOrders: false, menu: { id: "menu-sostitutivo" } });
  });

  it("non apre una sede quando il servizio è in produzione", async () => {
    const f = await setup("production");
    failure(await f.activate());
    expect(await f.read()).toMatchObject({ acceptingOrders: false });
  });
});
