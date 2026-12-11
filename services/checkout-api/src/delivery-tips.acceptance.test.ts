// @vitest-environment node
// Acceptance assertions use the public delivery-tip contract.
import { randomUUID } from "node:crypto";
import type { IndividualActor, IndividualOrder, TipRecipient } from "@pizzaos/domain";
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from "fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { registerDeliveryTipRoutes } from "./delivery-tips/http";
import { createDeliveryTipService } from "./delivery-tips/service";
import { createDiagnostics } from "./diagnostics";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import type { OrderingState } from "./ordering-contract";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { phoneVerificationSchemaSql } from "./phone-verification";
import { cart, fixture, operator, outsider, rider, root, store as storeFixture } from "./promotions/promotions.test-fixture";

const database = process.env.PIZZAOS_TEST_DATABASE_URL;
if (database) {
  const { hostname, pathname } = new URL(database);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname) || pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test richiede il database locale pizzaos_individual_test.");
  }
}

const schema = `delivery_tips_${randomUUID().replaceAll("-", "")}`;
const stripeAccount = "acct_test_store_a";
const storeId = "store-a";
const historyStoreId = "store-history";
const historyAccount = "acct_test_store_history";
const accounts = new Map([[storeId, stripeAccount], [historyStoreId, historyAccount]]);
const historyIds = Array.from({ length: 51 }, (_, index) => `historical-delivery-${index}`);
const orderTip = (orderId: string) => `/v1/pilot/orders/${orderId}/tip`;
const ledger = "/v1/pilot/stores/store-a/tips";
const address = { text: "Via Roma 1", latitude: 45, longitude: 9 };

type TipStatus = "pending" | "action" | "processing" | "paid";
type Adjustment = null | "refunded" | "partial_refund" | "disputed" | "dispute_lost";
type Intent = {
  id: string;
  tipId: string;
  amountCents: number;
  currency: string;
  status: Exclude<TipStatus, "pending"> | "cancelled";
  adjustment: Adjustment;
  clientSecret?: string;
};
type Tip = {
  id: string;
  recipient: TipRecipient;
  amountCents: number;
  storeCents: number;
  riderCents: number;
  status: TipStatus;
  adjustment: Adjustment;
  paidAt: string | null;
};
type TipView = { recipients: TipRecipient[]; tip: Tip | null };
type TipPayment = { view: TipView; payment?: { clientSecret: string; stripeAccount: string } };
type AdminTip = Tip & { orderId: string; riderId: string | null; riderName: string | null; revision: number; settlement: null | { by: string; at: string } };
type Ledger = { enabled: boolean; tips: AdminTip[]; nextCursor: string | null };

class TestConnect {
  readonly intents = new Map<string, Intent>();
  private readonly intentAccounts = new Map<string, string>();
  loseNextCreateResponse = false;

  async ready(account: string) {
    return [...accounts.values()].includes(account);
  }

  async create({ account, tipId, amountCents }: { account: string; tipId: string; amountCents: number }) {
    expect(await this.ready(account)).toBe(true);
    const intent = this.intents.get(tipId) ?? {
      id: `pi_${tipId}`, tipId, amountCents, currency: "eur", status: "action",
      adjustment: null, clientSecret: `pi_${tipId}_secret_fixture`,
    };
    expect(intent.amountCents).toBe(amountCents);
    this.intents.set(tipId, intent);
    this.intentAccounts.set(intent.id, account);
    if (this.loseNextCreateResponse) {
      this.loseNextCreateResponse = false;
      throw new Error("Risposta Stripe persa dopo la creazione");
    }
    return { ...intent };
  }

  async read(account: string, id: string) {
    expect(account).toBe(this.intentAccounts.get(id));
    const intent = [...this.intents.values()].find(intent => intent.id === id);
    if (!intent) throw new Error(`Intento sconosciuto ${id}`);
    return { ...intent };
  }

  async cancel(account: string, id: string) {
    const intent = await this.read(account, id);
    if (intent.status !== "paid") intent.status = "cancelled";
    this.intents.set(intent.tipId, intent);
    return { ...intent };
  }

  update(tipId: string, changes: Partial<Pick<Intent, "status" | "adjustment">>) {
    const intent = this.intents.get(tipId);
    if (!intent) throw new Error(`Intento sconosciuto per mancia ${tipId}`);
    this.intents.set(tipId, { ...intent, ...changes });
    return intent.id;
  }
}

function historicalOrder(id: string, actor: IndividualActor): IndividualOrder {
  const submittedAt = "2024-04-04T18:00:00.000Z";
  return {
    id, storeId: historyStoreId, customerId: actor.id, status: "completed", payment: "cash_paid", method: "cash",
    cart: cart({ storeId: historyStoreId, mode: "delivery", address }),
    contact: { name: actor.name, email: actor.email, phone: "+393331234567" },
    quote: {
      fingerprint: id, subtotalCents: 2000, deliveryCents: 200, totalCents: 2200,
      slotId: "slot", slotStartsAt: "2024-04-04T18:30:00.000Z",
      lines: [{ productId: "a", name: "Pizza A", quantity: 1, unitCents: 2000, optionIds: [], notes: "" }],
    },
    notes: "", createdAt: submittedAt, submittedAt, acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: true,
    unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 1,
  };
}

function success<T>(response: LightMyRequestResponse): T {
  expect(response.statusCode, response.body).toBeGreaterThanOrEqual(200);
  expect(response.statusCode, response.body).toBeLessThan(300);
  expect(response.headers["cache-control"]).toContain("no-store");
  return response.json<T>();
}

function currentTip(view: TipView): Tip {
  if (!view.tip) throw new Error("La risposta non contiene una mancia");
  return view.tip;
}

describe.skipIf(!database)("Contratto HTTP delle mance su PostgreSQL", { timeout: 20_000 }, () => {
  const actors = new Map<string, IndividualActor>();
  const apps: FastifyInstance[] = [];
  const connect = new TestConnect();
  const pools: Pool[] = [];
  const tipServices: ReturnType<typeof createDeliveryTipService>[] = [];
  let admin: Pool;
  let commerce: Awaited<ReturnType<typeof fixture>>;
  let buyer: IndividualActor;
  let guest: IndividualActor;
  let deliveryRider: IndividualActor;
  let riderId: string;

  async function person(name: string, email = `${randomUUID()}@example.test`): Promise<IndividualActor> {
    const result = await pools[0].query<{ id: string }>("INSERT INTO users(name,email) VALUES ($1,$2) RETURNING id::text", [name, email]);
    const actor = { id: result.rows[0].id, name, email };
    await pools[0].query("INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status) VALUES ($1,$2,'legacy')", [actor.id, "+393331234567"]);
    actors.set(actor.id, actor);
    return actor;
  }

  beforeAll(async () => {
    admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2_000 });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pools.push(...[0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema},public`, connectionTimeoutMillis: 2_000 })));
    await pools[0].query(await databaseSchemaSql());
    await pools[0].query(phoneVerificationSchemaSql);
    buyer = await person("Cliente");
    guest = await person("Partecipante");
    deliveryRider = await person(rider.name, rider.email);
    const source: OrderingState = {
      stores: { [historyStoreId]: storeFixture(historyStoreId) },
      memberships: [{ storeId, email: operator.email }, { storeId: "store-b", email: outsider.email }, { storeId: historyStoreId, email: operator.email }],
      orders: Object.fromEntries(historyIds.map(id => [id, historicalOrder(id, buyer)])),
      idempotency: {}, events: [], cursor: 0,
    };
    await pools[0].query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(source)]);
    const conversion = await convertOrderingStorage(pools[0], { environment: "test", apply: false });
    await convertOrderingStorage(pools[0], { environment: "test", apply: true, expectedSourceHash: conversion.sourceHash });
    await activateOrderingEntityStorage(pools[0], { environment: "test", expectedSourceHash: conversion.sourceHash, writersStopped: true });

    for (const actor of [operator, outsider]) actors.set(actor.id, actor);
    commerce = await fixture(createOrderingRuntimeRepository(pools[0], { async admit(attemptId) { return { runId: attemptId }; } }));
    riderId = (await commerce.delivery.inviteRider(root, storeId, deliveryRider.email, deliveryRider.name)).id;

    for (const pool of pools) {
      const options = {
        async authenticate(request: { headers: Record<string, unknown> }) {
          return actors.get(String(request.headers["x-test-user"])) ?? null;
        },
      };
      const app = buildOrderingApp({ service: commerce.service, diagnostics: createDiagnostics({ level: "silent" }), ...options });
      const tips = createDeliveryTipService({
        pool, provider: connect, accounts,
        admission: { async admit() { return { runId: "test" }; } }, superadminEmails: [],
      });
      registerDeliveryTipRoutes(app, { tips, ...options });
      apps.push(app);
      tipServices.push(tips);
      await app.ready();
    }
  }, 20_000);

  afterAll(async () => {
    await Promise.all(apps.map(app => app.close()));
    await Promise.all(pools.map(pool => pool.end()));
    if (admin) {
      try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); }
    }
  });

  function get(url: string, actor: IndividualActor | null = buyer, replica = 0) {
    return request({ method: "GET", url }, actor, replica);
  }

  function post(url: string, payload: object, actor: IndividualActor | null = buyer, replica = 0) {
    return request({ method: "POST", url, payload }, actor, replica);
  }

  function request(options: InjectOptions, actor: IndividualActor | null, replica: number) {
    return apps[replica].inject({ ...options, headers: actor ? { "x-test-user": actor.id } : {} });
  }

  function start(orderId: string, amountCents: number, recipient: TipRecipient, replica = 0) {
    return post(orderTip(orderId), { amountCents, recipient }, buyer, replica);
  }

  async function makeDelivery(method: "cash" | "card" = "cash", store = storeId) {
    commerce.payments.createStatus = "paid";
    return (await commerce.submit(cart({ storeId: store, mode: "delivery", address }), method, buyer)).order;
  }

  async function completeWithRider(order: IndividualOrder, actor = deliveryRider, id = riderId) {
    for (const action of ["accept", "prepare", "ready"] as const) await commerce.service.action(root, order.id, { action });
    await commerce.delivery.assign(root, order.id, id);
    await commerce.delivery.dispatch(actor, order.id);
    await commerce.delivery.complete(actor, order.id);
    return order.id;
  }

  async function notifyProvider(tipId: string, changes: Parameters<TestConnect["update"]>[1], account = stripeAccount) {
    const intentId = connect.update(tipId, changes);
    await tipServices[1].providerEvent(account, intentId, tipId);
  }

  async function createPaidTip(orderId: string, amountCents = 301) {
    const { view } = success<TipPayment>(await start(orderId, amountCents, "both"));
    const { id } = currentTip(view);
    await notifyProvider(id, { status: "paid" });
    return id;
  }

  async function ledgerTip(tipId: string, filter = "") {
    const entry = success<Ledger>(await get(`${ledger}${filter}`, operator)).tips.find(tip => tip.id === tipId);
    if (!entry) throw new Error(`Mancia ${tipId} assente dal registro ${filter}`);
    return entry;
  }

  it("espone solo consegne completate della sede abilitata e limita i destinatari senza rider", async () => {
    const delivery = await makeDelivery();
    expect(success<TipView>(await get(orderTip(delivery.id)))).toEqual({ recipients: [], tip: null });
    const pickup = await commerce.complete((await commerce.submit(cart(), "cash", buyer)).order);
    expect(success<TipView>(await get(orderTip(pickup.id)))).toEqual({ recipients: [], tip: null });
    const disabled = await makeDelivery("cash", "store-b");
    for (const action of ["accept", "prepare", "ready", "dispatch", "complete"] as const) {
      await commerce.service.action(outsider, disabled.id, action === "dispatch" ? { action, riderId: null, expectedAssignment: null } : { action });
    }
    expect(success<TipView>(await get(orderTip(disabled.id)))).toEqual({ recipients: [], tip: null });

    await commerce.complete(delivery);
    expect(success<TipView>(await get(orderTip(delivery.id)))).toEqual({ recipients: ["store"], tip: null });
    expect((await start(delivery.id, 100, "rider")).statusCode).toBeGreaterThanOrEqual(400);
    expect(success<TipView>(await get(orderTip(delivery.id))).tip).toBeNull();

    const cardOrderId = await completeWithRider(await makeDelivery("card"));
    expect(new Set(success<TipView>(await get(orderTip(cardOrderId))).recipients)).toEqual(new Set(["store", "rider", "both"]));
    expect((await get(orderTip(cardOrderId), null)).statusCode).toBe(401);
    expect([403, 404]).toContain((await get(orderTip(cardOrderId), guest)).statusCode);
    expect([403, 404]).toContain((await post(orderTip(cardOrderId), { amountCents: 500, recipient: "store" }, guest)).statusCode);
    expect(success<TipView>(await get(orderTip(cardOrderId))).tip).toBeNull();
  });

  it("riserva la mancia di gruppo all'organizzatore anche quando un partecipante ha contribuito", async () => {
    commerce.payments.createStatus = "paid";
    const groups = createGroupOrderingService({ repository: commerce.repository, ordering: commerce.service, payments: commerce.payments, now: commerce.options.now });
    const hostAccess = { actor: buyer, capability: "delivery-tip-host" };
    const guestAccess = { actor: guest, capability: "delivery-tip-guest" };
    const group = await groups.create(hostAccess, { storeId, lines: cart().lines, idempotencyKey: "delivery-tip-create-group" });
    if (!group.inviteToken) throw new Error("Il gruppo non ha un invito");
    const joined = await groups.join(guestAccess, group.id, {
      inviteToken: group.inviteToken, idempotencyKey: "delivery-tip-join-group",
      lines: [{ productId: "b", quantity: 1, optionIds: [], notes: "" }],
    });
    const financed = await groups.payShare(guestAccess, group.id, { revision: joined.revision, idempotencyKey: "delivery-tip-finance-group" });
    expect(financed.payment).toMatchObject({ status: "paid", amountCents: 800 });
    const fulfillment = { mode: "delivery" as const, slotId: "slot", notes: "", address };
    const quote = await groups.quote(hostAccess, group.id, { revision: financed.group.revision, fulfillment });
    const { order } = await groups.checkout(hostAccess, group.id, {
      revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+393331234567", method: "cash",
      idempotencyKey: "delivery-tip-submit-group",
    });
    await completeWithRider(order);
    const url = orderTip(order.id);
    expect(success<TipView>(await get(url)).recipients).toContain("both");
    expect([403, 404]).toContain((await get(url, guest)).statusCode);
    expect([403, 404]).toContain((await post(url, { amountCents: 500, recipient: "both" }, guest)).statusCode);
    expect(success<TipView>(await get(url)).tip).toBeNull();
  });

  it("valida i centesimi e recupera la scelta canonica da richieste concorrenti e dopo incasso", async () => {
    const orderId = await completeWithRider(await makeDelivery());
    const url = orderTip(orderId);
    for (const amount of [99, 301.5, 2001]) expect((await start(orderId, amount, "both")).statusCode).toBe(400);
    expect(success<TipView>(await get(url)).tip).toBeNull();
    const before = (await commerce.service.orders(root, storeId)).find(order => order.id === orderId);
    const wallet = await commerce.promotions.wallet(buyer, storeId);

    const count = connect.intents.size;
    const concurrent = await Promise.all([start(orderId, 301, "both"), start(orderId, 200, "store", 1)]);
    const responses = concurrent.map(response => success<TipPayment>(response));
    const choice = currentTip(responses[0].view);
    expect(currentTip(responses[1].view)).toMatchObject({
      id: choice.id, recipient: choice.recipient, amountCents: choice.amountCents, storeCents: choice.storeCents, riderCents: choice.riderCents,
    });
    expect([
      { recipient: "both", amountCents: 301, storeCents: 150, riderCents: 151 },
      { recipient: "store", amountCents: 200, storeCents: 200, riderCents: 0 },
    ]).toContainEqual({ recipient: choice.recipient, amountCents: choice.amountCents, storeCents: choice.storeCents, riderCents: choice.riderCents });
    expect(connect.intents.size).toBe(count + 1);
    const recovered = success<TipPayment>(await post(`${url}/reconcile`, {}, buyer, 1));
    expect(recovered).toMatchObject({ view: { tip: { id: choice.id, status: "action" } }, payment: { stripeAccount, clientSecret: expect.any(String) } });
    if (!recovered.payment) throw new Error("La risposta non permette di completare il pagamento");
    expect((await get(url)).body).not.toContain(recovered.payment.clientSecret);

    connect.update(choice.id, { status: "processing" });
    const processing = success<TipPayment>(await post(`${url}/reconcile`, {}));
    expect(currentTip(processing.view)).toMatchObject({ id: choice.id, status: "processing" });
    expect(processing.payment ?? null).toBeNull();

    connect.update(choice.id, { status: "paid" });
    const paid = success<TipPayment>(await post(`${url}/reconcile`, {}));
    expect(currentTip(paid.view)).toMatchObject({ ...choice, status: "paid", paidAt: expect.any(String) });
    expect(success<TipPayment>(await start(orderId, 2000, "rider", 1)).view.tip).toEqual(paid.view.tip);
    expect(connect.intents.size).toBe(count + 1);
    expect((await commerce.service.orders(root, storeId)).find(order => order.id === orderId)).toEqual(before);
    expect(await commerce.promotions.wallet(buyer, storeId)).toEqual(wallet);
  });

  it("recupera l'operazione se Stripe ha creato l'intento ma la risposta è andata persa", async () => {
    const orderId = await completeWithRider(await makeDelivery("card"));
    const count = connect.intents.size;
    connect.loseNextCreateResponse = true;
    await start(orderId, 301, "both");
    const pending = currentTip(success<TipView>(await get(orderTip(orderId))));
    await tipServices[1].providerEvent(stripeAccount, "pi_unrelated", pending.id);
    expect(currentTip(success<TipView>(await get(orderTip(orderId)))).status).toBe("pending");
    const recovered = success<TipPayment>(await start(orderId, 200, "store", 1));
    const tip = currentTip(recovered.view);
    expect(tip).toMatchObject({ recipient: "both", amountCents: 301, storeCents: 150, riderCents: 151 });
    const read = success<TipPayment>(await post(`${orderTip(orderId)}/reconcile`, {}, buyer, 1));
    expect(read).toMatchObject({
      view: { tip: { id: tip.id, status: "action" } },
      payment: { clientSecret: expect.any(String), stripeAccount },
    });
    expect(connect.intents.size).toBe(count + 1);
  });

  it("permette una nuova scelta dopo annullamento e tutela il nuovo tentativo da comandi tardivi", async () => {
    const orderId = await completeWithRider(await makeDelivery());
    const url = orderTip(orderId);
    const first = currentTip(success<TipPayment>(await start(orderId, 301, "both")).view);
    success(await post(`${url}/cancel`, { tipId: first.id }));
    expect(success<TipView>(await get(url)).tip).toBeNull();
    const next = currentTip(success<TipPayment>(await start(orderId, 500, "rider", 1)).view);
    expect(next.id).not.toBe(first.id);
    expect(next).toMatchObject({ recipient: "rider", amountCents: 500, storeCents: 0, riderCents: 500 });
    await post(`${url}/cancel`, { tipId: first.id });
    expect(success<TipView>(await get(url, buyer, 1)).tip).toEqual(next);
    expect(connect.intents.get(next.id)?.status).not.toBe("cancelled");
    connect.update(next.id, { status: "paid" });
    const paid = success<TipPayment>(await post(`${url}/cancel`, { tipId: next.id }, buyer, 1));
    expect(currentTip(paid.view)).toMatchObject({ id: next.id, status: "paid", amountCents: 500 });
  });

  it("autorizza solo il gestore della sede e conserva la liquidazione dopo rimborso e disattivazione", async () => {
    const payoutRider = await person("Rider liquidazione");
    const payoutRiderId = (await commerce.delivery.inviteRider(root, storeId, payoutRider.email, payoutRider.name)).id;
    const orderId = await completeWithRider(await makeDelivery(), payoutRider, payoutRiderId);
    const tipId = await createPaidTip(orderId);
    const entry = await ledgerTip(tipId, `?riderId=${encodeURIComponent(payoutRiderId)}&status=due`);
    expect(entry).toMatchObject({ orderId, riderId: payoutRiderId, riderName: payoutRider.name, riderCents: 151, status: "paid", settlement: null });
    expect((await get(ledger, null)).statusCode).toBe(401);
    for (const actor of [buyer, outsider, payoutRider]) {
      expect([403, 404]).toContain((await get(ledger, actor)).statusCode);
      expect([403, 404]).toContain((await post(`${ledger}/${tipId}/settle`, { expectedRevision: entry.revision }, actor)).statusCode);
    }
    const otherStore = success<Ledger>(await get("/v1/pilot/stores/store-b/tips", outsider));
    expect(otherStore).toMatchObject({ enabled: false, tips: [], nextCursor: null });

    const settle = `${ledger}/${tipId}/settle`;
    expect((await post(settle, { expectedRevision: entry.revision + 1 }, operator)).statusCode).toBe(409);
    const payout = success<AdminTip>(await post(settle, { expectedRevision: entry.revision }, operator, 1));
    expect(payout.settlement).toMatchObject({ by: operator.id, at: expect.any(String) });
    expect((await ledgerTip(tipId, "?status=settled")).settlement).toEqual(payout.settlement);
    const repeat = success<AdminTip>(await post(settle, { expectedRevision: entry.revision }, operator));
    expect(repeat.settlement).toEqual(payout.settlement);
    await commerce.delivery.setRiderActive(root, storeId, payoutRiderId, false);
    await notifyProvider(tipId, { adjustment: "refunded" });
    expect(await ledgerTip(tipId)).toMatchObject({
      adjustment: "refunded", riderId: payoutRiderId, riderName: payoutRider.name, riderCents: 151, settlement: payout.settlement,
    });
    expect(success<AdminTip>(await post(settle, { expectedRevision: entry.revision }, operator)).settlement).toEqual(payout.settlement);
    const recovered = success<TipPayment>(await start(orderId, 500, "store", 1));
    expect(currentTip(recovered.view)).toMatchObject({ id: tipId, status: "paid", adjustment: "refunded", amountCents: 301 });
  });

  it.each(["partial_refund", "disputed"] as const)("sospende la liquidazione per %s e toglie dal dovuto il rimborso intero", async adjustment => {
    const orderId = await completeWithRider(await makeDelivery());
    const tipId = await createPaidTip(orderId);
    const previous = await ledgerTip(tipId, "?status=due");
    await notifyProvider(tipId, { adjustment });
    const review = await ledgerTip(tipId, "?status=review");
    expect(review).toMatchObject({ adjustment, settlement: null });
    const settle = `${ledger}/${tipId}/settle`;
    expect((await post(settle, { expectedRevision: previous.revision }, operator)).statusCode).toBe(409);
    expect((await post(settle, { expectedRevision: review.revision }, operator)).statusCode).toBeGreaterThanOrEqual(400);

    await notifyProvider(tipId, { adjustment: "refunded" });
    expect(await ledgerTip(tipId, "?status=refunded")).toMatchObject({ adjustment: "refunded", settlement: null });
    expect(success<Ledger>(await get(`${ledger}?status=due`, operator)).tips.every(entry => entry.id !== tipId)).toBe(true);
  });

  it("accetta mance sugli ordini storici e pagina il registro senza duplicare movimenti", async () => {
    expect(success<TipView>(await get(orderTip(historyIds[0])))).toEqual({ recipients: ["store"], tip: null });
    const paidTips = new Set<string>();
    for (let index = 0; index < historyIds.length; index += 8) {
      const batch = historyIds.slice(index, index + 8);
      await Promise.all(batch.map(async orderId => {
        const result = success<TipPayment>(await start(orderId, 100, "store"));
        expect(result.payment?.stripeAccount).toBe(historyAccount);
        const tipId = currentTip(result.view).id;
        await notifyProvider(tipId, { status: "paid" }, historyAccount);
        paidTips.add(tipId);
      }));
    }

    const historyLedger = `/v1/pilot/stores/${historyStoreId}/tips?status=store`;
    const first = success<Ledger>(await get(historyLedger, operator));
    expect(first.enabled).toBe(true);
    expect(first.nextCursor).toEqual(expect.any(String));
    expect(first.tips.length).toBeLessThanOrEqual(50);
    const listed = first.tips.map(entry => entry.id);
    const visited = new Set<string>();
    let cursor = first.nextCursor;
    while (cursor !== null) {
      expect(visited.has(cursor)).toBe(false);
      visited.add(cursor);
      const page = success<Ledger>(await get(`${historyLedger}&cursor=${encodeURIComponent(cursor)}`, operator, 1));
      expect(page.tips.length).toBeGreaterThan(0);
      expect(page.tips.length).toBeLessThanOrEqual(50);
      listed.push(...page.tips.map(entry => entry.id));
      expect(listed.length).toBeLessThanOrEqual(paidTips.size);
      cursor = page.nextCursor;
    }
    expect(listed).toHaveLength(paidTips.size);
    expect(new Set(listed)).toEqual(paidTips);
  });
});
