// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CartPriceRequest, CartPriceView, GroupPaymentResult, GroupQuote, GroupSnapshot, IndividualCart } from "@pizzaos/domain";
import { createDiagnostics } from "./diagnostics";
import { registerGroupOrderingRoutes } from "./group/group-http";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import { cart, customer, fixture, operator, otherCustomer } from "./promotions/promotions.test-fixture";

type Confirmation = Pick<CartPriceRequest, "revision" | "expectedUnitCents" | "lineIndex">;
type Line = IndividualCart["lines"][number];
const pizza: Line = { productId: "a", quantity: 2, optionIds: ["extra"], notes: "Ben cotta" };
const side: Line = { productId: "b", quantity: 1, optionIds: [], notes: "Tagliare" };
const minute = 60_000;
const origin = "https://client.example.test";
const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

async function setup() {
  const f = await fixture();
  const token = randomUUID();
  const authenticate = async (request: FastifyRequest) =>
    [customer, otherCustomer].find(actor => actor.id === request.headers["x-test-account"]) ?? null;
  const app = buildOrderingApp({
    service: f.service, authenticate, diagnostics: createDiagnostics({ level: "silent" }),
  });
  const groups = createGroupOrderingService({ ...f.options, ordering: f.service });
  registerGroupOrderingRoutes(app, { groups, authenticate });
  apps.push(app);
  const cookies = new Map<string, string>();
  const request = async (method: "GET" | "POST", url: string, payload?: object, actor = customer.id) => {
    const cookie = cookies.get(actor);
    const response = await app.inject({
      method, url, payload, headers: { origin, "x-pizzaos-origin": origin, "x-test-account": actor, ...(cookie ? { cookie } : {}) },
    });
    const setCookie = response.headers["set-cookie"];
    if (typeof setCookie === "string") cookies.set(actor, setCookie.split(";")[0]);
    return response;
  };
  const post = (url: string, payload: object, actor = customer.id) => request("POST", url, payload, actor);
  const prices = (action: CartPriceRequest["action"], lines: Line[] = [pizza], extra: Confirmation = {}) =>
    post("/v1/pilot/stores/store-a/cart-prices", { token, action, lines, ...extra });
  const view = async (...input: Parameters<typeof prices>) => {
    const response = await prices(...input);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).not.toContain(token);
    return response.json<CartPriceView>();
  };
  const start = () => view("start", [pizza], { expectedUnitCents: 2100, lineIndex: 0 });
  const updateProduct = async (base: number, supplement: number | null) => {
    const store = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...store, products: store.products.map(product => product.id !== "a" ? product : {
      ...product, priceCents: base,
      options: supplement === null ? [] : product.options.map(option => ({ ...option, priceCents: supplement })),
    }) });
  };
  const selected = (lines: Line[] = [pizza]) => ({ ...cart({ lines }), priceToken: token });
  const snapshot = async (path: string, actor = customer.id) => {
    const response = await request("GET", path, undefined, actor);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<GroupSnapshot>();
  };
  const createGroup = async () => {
    const response = await post("/v1/pilot/groups", {
      storeId: "store-a", lines: [pizza], priceToken: token, idempotencyKey: "create-group",
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).not.toContain(token);
    return response.json<GroupSnapshot>();
  };
  const join = async (group: GroupSnapshot, lines?: Line[], expectedPrices?: number[]) => {
    const response = await post(`/v1/pilot/groups/${group.id}/join`, {
      inviteToken: group.inviteToken, idempotencyKey: "join-group", lines, expectedPrices,
    }, otherCustomer.id);
    expect(response.statusCode, response.body).toBe(200);
    return response.json<GroupSnapshot>();
  };
  return { ...f, post, prices, view, start, updateProduct, selected, snapshot, createGroup, join };
}

describe("garanzia prezzi del carrello", () => {
  it("richiede revisione se il primo articolo è stato visto a un prezzo superato", async () => {
    const f = await setup();
    await f.updateProduct(2200, 100);
    const stale = await f.view("start", [pizza], { expectedUnitCents: 2100, lineIndex: 0 });
    expect(stale).toMatchObject({
      expiresAt: null, canExtend: false, reviewRequired: true,
      changes: [{ productId: "a", previousUnitCents: 2100, currentUnitCents: 2300 }],
    });
  });

  it("riprende la scadenza con lo stesso token e concede una sola proroga in concorrenza", async () => {
    const f = await setup();
    const started = await f.start();
    expect(started).toMatchObject({ expiresAt: "2030-01-01T12:15:00.000Z", canExtend: true, reviewRequired: false });
    f.advance(3 * minute);
    expect(await f.view("read")).toMatchObject({ revision: started.revision, expiresAt: started.expiresAt });
    await Promise.all([
      f.prices("extend", [pizza], { revision: started.revision }),
      f.prices("extend", [pizza], { revision: started.revision }),
    ]);
    expect(await f.view("read")).toMatchObject({ expiresAt: "2030-01-01T12:20:00.000Z", canExtend: false });
    f.advance(17 * minute);
    expect(await f.view("read")).toMatchObject({ canExtend: false, reviewRequired: true });
  });

  it("mantiene prezzi e supplementi quotati fino alla scadenza e richiede conferma del nuovo importo", async () => {
    const f = await setup();
    await f.start();
    const oldInput = await f.checkoutInput(f.selected(), "card");
    await f.updateProduct(2200, 150);
    expect(await f.service.quote(f.selected(), customer)).toMatchObject({ totalCents: 4200 });
    f.advance(15 * minute);
    await expect(f.service.checkout(customer, oldInput)).rejects.toMatchObject({ code: "price_changed" });
    expect(f.payments.creates).toHaveLength(0);
    const expired = await f.view("read");
    expect(expired).toMatchObject({
      reviewRequired: true,
      changes: [{ productId: "a", previousUnitCents: 2100, currentUnitCents: 2350 }],
    });
    await f.updateProduct(2400, 150);
    const staleRenewal = await f.prices("renew", [pizza], { revision: expired.revision });
    expect(staleRenewal.statusCode, staleRenewal.body).toBe(409);
    const refreshed = await f.view("read");
    expect(refreshed.changes).toMatchObject([{ productId: "a", previousUnitCents: 2100, currentUnitCents: 2550 }]);
    const renewed = await f.view("renew", [pizza], { revision: refreshed.revision });
    expect(renewed).toMatchObject({ expiresAt: "2030-01-01T12:30:00.000Z", canExtend: true, reviewRequired: false });
    expect(await f.service.quote(f.selected(), customer)).toMatchObject({
      totalCents: 5100,
      lines: [expect.objectContaining({ productId: "a", quantity: 2, notes: "Ben cotta", optionIds: ["extra"] })],
    });
  });

  it("una modifica del prezzo nel menu pubblicato preesistente non ridetermina la composizione della riga", async () => {
    const f = await setup();
    const locked = await f.start();
    const menu = f.service.menu!;
    const before = await menu.workspace(operator, "store-a");
    if (!before.published) throw new Error("Menu pubblicato assente nella fixture");
    await menu.updatePublished!(operator, "store-a", {
      menuId: before.published.id, changes: [{ path: ["products", "a", "priceCents"], expected: 2000, value: 2400 }],
    });
    expect(await f.view("read")).toMatchObject({ expiresAt: locked.expiresAt, reviewRequired: false, changes: [] });
    expect(await f.service.quote(f.selected(), customer)).toMatchObject({ totalCents: 4200 });
  });

  it("segnala solo la riga il cui supplemento è scomparso", async () => {
    const f = await setup();
    const started = await f.view("start", [side], { expectedUnitCents: 800, lineIndex: 0 });
    await f.view("start", [side, pizza], { revision: started.revision, expectedUnitCents: 2100, lineIndex: 1 });
    await f.updateProduct(2000, null);
    f.advance(15 * minute);
    const expired = await f.view("read", [side, pizza]);
    expect(expired.reviewRequired).toBe(true);
    expect(expired.changes).toEqual([
      expect.objectContaining({ productId: "a", lineIndex: 1, previousUnitCents: 2100, currentUnitCents: null, structural: true }),
    ]);
  });

  it("rivalida consegna e scorte durante la finestra dei prezzi", async () => {
    const f = await setup();
    await f.start();
    const delivery: IndividualCart = { ...f.selected(), mode: "delivery", address: { text: "Sede", latitude: 45, longitude: 9 } };
    const original = await f.checkoutInput(delivery, "card");
    const store = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...store, deliveryBands: [{ upToKm: 20, feeCents: 400, minimumCents: 0 }] });
    expect(await f.service.quote(delivery, customer)).toMatchObject({ subtotalCents: 4200, deliveryCents: 400, totalCents: 4600 });
    await expect(f.service.checkout(customer, original)).rejects.toMatchObject({ code: "price_changed" });
    expect(f.payments.creates).toHaveLength(0);
    const current = await f.service.catalog("store-a", operator);
    await f.service.saveStore(operator, { ...current, ingredients: current.ingredients.map(ingredient => ({ ...ingredient, stock: 1 })) });
    await expect(f.service.quote(delivery, customer)).rejects.toMatchObject({ code: "inventory_changed" });
  });

  it("recupera il pagamento già iniziato mantenendo l'importo originale oltre la scadenza", async () => {
    const f = await setup();
    await f.start();
    f.advance(14 * minute + 30_000);
    const input = await f.checkoutInput(f.selected(), "card");
    const first = await f.service.checkout(customer, input);
    await f.updateProduct(2400, 100);
    f.advance(31_000);
    const recovered = await f.service.checkout(customer, input);
    expect(recovered.order.id).toBe(first.order.id);
    expect(f.payments.creates).toMatchObject([{ totalCents: 4200 }]);
  });
});

describe("garanzia prezzi condivisa", () => {
  it("avvia la finestra al primo articolo confermato nel gruppo e rifiuta un prezzo superato all'ingresso", async () => {
    const f = await setup();
    const created = await f.post("/v1/pilot/groups", { storeId: "store-a", lines: [], idempotencyKey: "create-empty" });
    expect(created.statusCode, created.body).toBe(200);
    const group = created.json<GroupSnapshot>();
    expect(group.prices?.expiresAt ?? null).toBeNull();
    f.advance(2 * minute);
    await f.updateProduct(2200, 100);
    const groupPath = `/v1/pilot/groups/${group.id}`;
    const rejected = await f.post(`${groupPath}/join`, {
      inviteToken: group.inviteToken, idempotencyKey: "join-stale", lines: [pizza], expectedPrices: [2100],
    }, otherCustomer.id);
    expect(rejected.statusCode, rejected.body).toBe(409);
    expect(rejected.json()).toMatchObject({ code: "price_changed" });
    expect((await f.snapshot(groupPath)).participants.flatMap(participant => participant.lines)).toHaveLength(0);
    const joined = await f.join(group, [pizza], [2300]);
    expect(joined.prices).toMatchObject({ expiresAt: "2030-01-01T12:17:00.000Z", reviewRequired: false });
  });

  it("eredita la scadenza del creatore e permette a un partecipante di prorogarla per tutti", async () => {
    const f = await setup();
    const started = await f.start();
    f.advance(2 * minute);
    const group = await f.createGroup();
    expect(group.prices).toMatchObject({ expiresAt: started.expiresAt, canExtend: true });
    const groupPath = `/v1/pilot/groups/${group.id}`;
    const member = await f.join(group);
    const extended = await f.post(`${groupPath}/prices`, {
      action: "extend", revision: member.prices?.revision,
    }, otherCustomer.id);
    expect(extended.statusCode, extended.body).toBe(200);
    expect((await f.snapshot(groupPath)).prices).toMatchObject({
      expiresAt: "2030-01-01T12:20:00.000Z", canExtend: false,
    });
  });

  it("richiede il rinnovo prima di incassare e conserva gli anticipi già pagati", async () => {
    const f = await setup();
    await f.start();
    const group = await f.createGroup();
    const member = await f.join(group, [{ ...pizza, quantity: 1 }], [2100]);
    const groupPath = `/v1/pilot/groups/${group.id}`;
    f.payments.createStatus = "paid";
    const paid = await f.post(`${groupPath}/pay-share`, {
      revision: member.revision, idempotencyKey: "guest-prepaid",
    }, otherCustomer.id);
    expect(paid.statusCode, paid.body).toBe(200);
    expect(paid.json<GroupPaymentResult>().payment).toMatchObject({ status: "paid", amountCents: 2100 });
    await f.updateProduct(2400, 150);
    f.advance(15 * minute);
    const expired = await f.snapshot(groupPath, otherCustomer.id);
    expect(expired.prices).toMatchObject({ reviewRequired: true });
    const blocked = await f.post(`${groupPath}/pay-share`, { revision: expired.revision, idempotencyKey: "host-before-review" });
    expect(blocked.statusCode, blocked.body).toBe(409);
    expect(f.payments.creates).toMatchObject([{ totalCents: 2100 }]);
    const renewed = await f.post(`${groupPath}/prices`, {
      action: "renew", revision: expired.prices?.revision,
    }, otherCustomer.id);
    expect(renewed.statusCode, renewed.body).toBe(200);
    const confirmed = await f.snapshot(groupPath);
    expect(confirmed.payments).toEqual(expect.arrayContaining([expect.objectContaining({ status: "paid", amountCents: 2100 })]));
    const quote = await f.post(`${groupPath}/quote`, {
      revision: confirmed.revision, fulfillment: { mode: "pickup", slotId: "slot", notes: "" },
    });
    expect(quote.statusCode, quote.body).toBe(200);
    expect(quote.json<GroupQuote>()).toMatchObject({ prepaidCents: 2100, remainingCents: 5100 });
  });
});
