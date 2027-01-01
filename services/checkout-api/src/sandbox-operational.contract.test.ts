// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { migrateDatabase } from "./database-schema";
import { hasDeliveryPoint, createDefaultWeeklyOrderSchedule, type IndividualOrder, type IndividualStore } from "@pizzaos/domain";
import { Pool } from "pg";
import Stripe from "stripe";
import { createSandboxStripe } from "./sandbox-stripe";
import { expect, it, vi } from "vitest";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { createSandboxBootstrapInvite } from "./sandbox-invites";
import { buildOperationalSandbox } from "./sandbox-operational";

const db = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const config = { authSecret: randomUUID(), proxySecret: randomUUID(), superadminEmails: ["root@example.test"] };
const store: IndividualStore = {
  id: "copia", name: "Copia", latitude: 0, longitude: 0, acceptingOrders: false,
  deliveryBands: [{ upToKm: 5, minimumCents: 0, feeCents: 0 }], ingredients: [],
  products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }],
  slots: [], orderSchedule: { ...createDefaultWeeklyOrderSchedule(), services: {
    week: Array.from({ length: 7 }, () => ({ kitchen: [{ from: 600, until: 840 }], delivery: [{ from: 660, until: 840 }], pickup: [] })),
    exceptions: {}, ovens: [{ id: "oven", size: 5, cycle: 5 }], interval: 15, deliveryLead: 0, reserve: 0, age: 30,
  } },
};

const stripeEnv = {
  PIZZAOS_RELEASE_TARGET: "sandbox", PIZZAOS_SANDBOX_MODE: "operational", PIZZAOS_ENVIRONMENT: "test",
  PIZZAOS_SANDBOX_RECONCILE_AUTH: randomUUID(),
  PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID: "acct_platformSandbox",
  PIZZAOS_SANDBOX_STRIPE_SECRET_KEY: "sk_test_" + "a".repeat(32),
  PIZZAOS_SANDBOX_STRIPE_WEBHOOK_SECRET: "whsec_" + "b".repeat(32),
};

function testProvider(scenario: string) {
  const duplicate = scenario === "ambiguous", interruptRefund = scenario === "refund-interrupted";
  let wrongPlatform = true, status = "requires_payment_method", creates = 0, refunds = 0, accounts = 0;
  let losePaymentRead = false, refundKey = "", cancelled = 0;
  const refundRecovery = { lookupFails: interruptRefund, readFails: interruptRefund, lookupErrors: 0, readErrors: 0 };
  let metadata: Record<string, string> = {};
  const registrations: URLSearchParams[] = [];
  const account = { id: "acct_testStore", type: "none", country: "IT", metadata: { pizzaosSandbox: "" },
    controller: {
      fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe",
      stripe_dashboard: { type: "none" }, is_controller: true, type: "application",
    },
    charges_enabled: true, capabilities: { card_payments: "active" } };
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    const { origin, pathname } = new URL(url);
    const method = init.method;
    const headers = new Headers(init.headers);
    const params = new URLSearchParams(String(init.body));
    if (origin !== "https://api.stripe.com" ||
      headers.get("Authorization") !== "Bearer " + stripeEnv.PIZZAOS_SANDBOX_STRIPE_SECRET_KEY) throw new Error("Wrong target");
    const path = method + " " + pathname;
    if (path === "GET /v1/account") return Response.json({ id: wrongPlatform ? "acct_wrong" : stripeEnv.PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID });
    if (path === "POST /v1/accounts") {
      registrations.push(params);
      accounts++;
      if (accounts === 2) return Response.json({ ...account, id: "acct_second", metadata: { pizzaosSandbox: params.get("metadata[pizzaosSandbox]") } });
      account.metadata.pizzaosSandbox = params.get("metadata[pizzaosSandbox]") ?? "";
      throw new Error("Response lost after creation");
    }
    if (path === "GET /v1/accounts") return Response.json({
      object: "list", data: duplicate ? [account, { ...account, id: "acct_duplicate" }] : [account], has_more: false,
    });
    if (path === "GET /v1/accounts/" + account.id) return Response.json(account);
    if (headers.get("Stripe-Account") !== account.id) throw new Error("Wrong account");
    if (path === "POST /v1/payment_intents") {
      metadata = { individualOrderId: params.get("metadata[individualOrderId]") ?? "" };
      creates++;
      return Response.json({ id: "pi_test", status, metadata, client_secret: "pi_test_secret_mock" });
    }
    if (path === "GET /v1/payment_intents/pi_test") {
      if (losePaymentRead) { losePaymentRead = false; throw new Error("Read timeout"); }
      return Response.json({ id: "pi_test", status, metadata, client_secret: "pi_test_secret_mock" });
    }
    if (path === "POST /v1/payment_intents/pi_test/cancel") {
      cancelled++;
      status = "canceled";
      return Response.json({ id: "pi_test", status, metadata });
    }
    if (path === "GET /v1/refunds") {
      if (refundKey && refundRecovery.lookupFails) {
        refundRecovery.lookupErrors++;
        throw new Error("Refund lookup timeout");
      }
      return Response.json({ data: refundKey ? [
        { id: "re_test", status: interruptRefund ? "pending" : "succeeded", metadata: { pizzaosOperationKey: refundKey } },
      ] : [], has_more: false });
    }
    if (path === "GET /v1/refunds/re_test") {
      if (refundRecovery.readFails) {
        refundRecovery.readErrors++;
        throw new Error("Refund read timeout");
      }
      return Response.json({ id: "re_test", status: "succeeded" });
    }
    if (path === "POST /v1/refunds") {
      refunds++;
      refundKey = params.get("metadata[pizzaosOperationKey]") ?? "";
      throw new Error("Refund committed, response lost");
    }
    throw new Error("Unexpected request");
  });
  return { fetch, account, registrations, refundRecovery, cancelCount: () => cancelled, challenge: () => { status = "requires_action"; },
    wrong: () => { wrongPlatform = true; }, verify: () => { wrongPlatform = false; }, pay: () => { status = "succeeded"; losePaymentRead = true; },
    counts: () => ({ accounts, creates, refunds }) };
}

it.each(["cash", "card", "refund-interrupted", "abandoned", "mismatch", "addition", "existing", "wrong-controller", "ambiguous"])("riapre la copia, isola i ruoli e verifica il checkout (%s)", async scenario => {
  const cards = scenario !== "cash";
  const blocked = scenario === "mismatch" || scenario === "wrong-controller" || scenario === "ambiguous";
  const target = new URL(db);
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(target.hostname);
  expect(target.pathname).toBe("/pizzaos_individual_test");
  const schema = "sandbox_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString: db, options: "-c search_path=" + schema });
  const network = vi.fn(() => { throw new Error("Chiamata esterna"); });
  const provider = testProvider(scenario);
  vi.stubGlobal("fetch", cards ? provider.fetch : network);
  const app = await buildOperationalSandbox(pool, config, cards ? stripeEnv : {
    PIZZAOS_SANDBOX_RECONCILE_AUTH: stripeEnv.PIZZAOS_SANDBOX_RECONCILE_AUTH,
  });
  try {
    await pool.query("CREATE SCHEMA " + schema);
    await migrateDatabase(pool);
    await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [{
      stores: { copia: { ...store, products: scenario === "addition"
        ? [...store.products, { ...store.products[0]!, id: "free", priceCents: 0 }] : store.products, pendingCopySetup: true, siteVisibility: { hidden: true, revision: "0" } } },
      orders: {}, memberships: [], idempotency: {}, events: [], cursor: 0,
    }]);

    const { sourceHash } = await convertOrderingStorage(pool, { environment: "test", apply: false });
    await convertOrderingStorage(pool, { environment: "test", apply: true, expectedSourceHash: sourceHash });
    await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: sourceHash, writersStopped: true });
    const headers = (surface: string, cookie = "") => {
      const origin = "https://" + surface + ".sandbox.pizzaos.app";
      return { cookie, origin, "x-pizzaos-origin": origin, "x-pizzaos-proxy-secret": config.proxySecret };
    };
    type Session = ReturnType<typeof headers>;
    const call = async (session: Session, method: "GET" | "POST" | "PUT" | "PATCH", path: string, payload?: object, status = 200) => {
      const result = await app.inject({ method, url: "/v1/pilot/" + path, headers: session, payload });
      expect(result.statusCode, method + " " + path + " " + result.body.slice(0, 200)).toBe(status);
      return result;
    };
    const redeem = async (url: string) => {
      const surface = new URL(url).hostname.split(".")[0]!;
      const response = await app.inject({ method: "POST", url: "/api/pilot/auth/sandbox-redeem",
        headers: headers(surface), payload: { token: new URL(url).hash.slice(7), adult: true } });
      expect(response.statusCode).toBe(200);
      return headers(surface, String(response.headers["set-cookie"]).split(";")[0]);
    };
    const root = await redeem((await createSandboxBootstrapInvite(pool, config,
      { email: "root@example.test", name: "Root" }, randomUUID())).url);
    const invite = async (surface: string, email = surface + "@example.test") => {
      const result = await app.inject({ method: "POST", url: "/api/pilot/auth/sandbox-invite", headers: root,
        payload: { surface, email, name: surface, requestId: randomUUID() } });
      expect(result.statusCode).toBe(200);
      return redeem(result.json<{ url: string }>().url);
    };
    const customer = await invite("client"), operator = await invite("admin"), rider = await invite("rider");
    await call(headers("client"), "GET", "stores", undefined, 401);
    await call(rider, "GET", "stores", undefined, 403);
    await call(operator, "GET", "restaurant-onboarding/platform", undefined, 403);
    await call(root, "POST", "restaurant-onboarding/registration/checkout", {}, 403);
    expect((await call(root, "GET", "restaurant-onboarding/platform")).json()).toMatchObject({
      restaurants: [{ storeId: store.id, siteVisibility: { hidden: true } }], environment: "sandbox",
    });
    expect((await call(customer, "GET", "stores")).json()).toEqual([]);
    const path = "stores/copia";
    const version = (await call(root, "GET", path)).json<IndividualStore>().configurationRevision;
    const [match] = (await call(root, "POST", path + "/address-search", { query: "Via della Prova 1" })).json<{ confirmation: string }[]>();
    const profile = { ...store, ingredients: undefined, products: undefined, configurationRevision: version, acceptingOrders: true };
    await call(root, "PUT", path + "/profile", profile, 400);
    await call(root, "PUT", path + "/profile", { ...profile, addressConfirmation: match!.confirmation });
    expect((await call(customer, "GET", "stores")).json()).toEqual([]);
    await call(root, "PATCH", "restaurant-onboarding/" + path + "/site-visibility", { expectedRevision: "0", hidden: false });
    await call(root, "POST", path + "/invitations", { email: "admin@example.test" }, 204);
    expect((await call(customer, "GET", "groups/context?storeId=copia")).json()).toMatchObject({ activeId: null, groups: [] });
    expect((await call(operator, "GET", path + "/groups")).json()).toEqual([]);
    await call(customer, "GET", path + "/groups", undefined, 403);
    const { id: riderId } = (await call(operator, "POST", path + "/riders", { name: "Rider", email: "rider@example.test" })).json<{ id: string }>();
    const { actor } = (await call(customer, "GET", "session")).json<{ actor: { id: string } }>();
    await call(customer, "PUT", "customer-documents", { expectedCustomerId: actor.id, termsVersion: "1", privacyVersion: "1", termsAccepted: true, privacyRead: true });
    const { phone } = (await call(customer, "GET", "customer-contact")).json<{ phone: string }>();
    if (cards) {
      const connect = createSandboxStripe(pool, stripeEnv)!;
      const platform = stripeEnv.PIZZAOS_SANDBOX_STRIPE_ACCOUNT_ID;
      const marker = createHash("sha256").update(JSON.stringify(["sandbox-stripe-direct", platform, store.id])).digest("hex");
      await pool.query(`INSERT INTO ordering_entity_records(namespace,id,store_id,version,document)
        VALUES('sandbox-stripe-connect',$1,$1,1,$2)`, [store.id, { platform, account: "acct_old", status: "ready" }]);
      const existing = scenario === "existing" || scenario === "wrong-controller" || scenario === "ambiguous";
      if (existing) provider.account.metadata.pizzaosSandbox = marker;
      if (scenario === "wrong-controller") provider.account.controller.fees.payer = "application";
      await connect.ensure(store.id);
      expect(provider.counts().accounts).toBe(0);
      provider.verify();
      await connect.ensure(store.id);
      expect(provider.counts().accounts).toBe(existing ? 0 : 1);
      await expect(connect.payments.read("acct_old:pi_test")).rejects.toThrow();
      expect(provider.fetch.mock.calls.some(([, init]) => new Headers(init.headers).get("Stripe-Account") === "acct_old")).toBe(false);
      if (!existing) {
        const params = provider.registrations[0]!;
        expect(Object.fromEntries(params)).toMatchObject({
          country: "IT", "metadata[pizzaosSandbox]": marker,
          "controller[fees][payer]": "account", "controller[losses][payments]": "stripe",
          "controller[requirement_collection]": "stripe", "controller[stripe_dashboard][type]": "none",
          "business_profile[support_phone]": "+12025550123",
        });
        expect(params.has("type")).toBe(false);
        expect([...params.keys()].some(key => key.startsWith("tos_acceptance"))).toBe(false);
        // The first creation was committed at Stripe but its response was lost.
        expect(await connect.accounts(pool, [store.id], false)).toEqual(new Map());
      }
      await Promise.all([connect.ensure(), connect.ensure(store.id)]);
      await connect.ensure(store.id);
      expect(provider.counts().accounts).toBe(existing ? 0 : 1);
      if (scenario === "existing") {
        expect((await connect.accounts(pool, [store.id], false)).get(store.id)).toBe(provider.account.id);
        return;
      }
      if (scenario === "mismatch") provider.wrong();
      await expect(connect.payments.read("pi_unscoped")).rejects.toThrow();
      await expect(connect.payments.read("acct_other:pi_test")).rejects.toThrow();
    }
    const catalog = (await call(customer, "GET", path)).json<IndividualStore>();
    const available = cards && !blocked;
    expect(catalog.acceptingCards).toBe(available);
    expect((await call(root, "GET", "restaurant-onboarding/platform")).json()).toMatchObject({
      restaurants: [{ storeId: store.id, connectStatus: available ? "ready" : cards ? "verifying" : null }],
    });
    expect((await call(operator, "GET", "restaurant-onboarding/stores/copia")).json()).toMatchObject({
      connectStatus: available ? "ready" : cards ? "verifying" : null,
    });
    const [suggestion] = (await call(customer, "POST", path + "/delivery-address-search", { query: "Via della Prova 2" })).json<{ text: string; latitude: number; longitude: number; coordinatesAt: number }[]>();
    const { text, latitude, longitude, coordinatesAt } = suggestion!;
    expect(hasDeliveryPoint({ text, latitude: 0, longitude: 0 })).toBe(false);
    expect(hasDeliveryPoint({ text, latitude, longitude })).toBe(true);
    const cart = { storeId: store.id, mode: "delivery", slotId: catalog.slots.find(slot => slot.service === "delivery")!.id, notes: "",
      address: { text, latitude, longitude, coordinatesAt }, lines: [{ productId: scenario === "addition" ? "free" : "pizza", quantity: 1, notes: "", optionIds: [] }] };
    const { fingerprint } = (await call(customer, "POST", "quote", { cart })).json<{ fingerprint: string }>();
    const input = { cart, fingerprint, phone, method: "cash", idempotencyKey: randomUUID() };
    if (cards) {
      const card = { ...input, method: "card" };
      const tick = async (token = stripeEnv.PIZZAOS_SANDBOX_RECONCILE_AUTH, params = "", receiver = app) =>
        (await receiver.inject({ method: "POST", url: "/v1/internal/sandbox-reconcile" + params,
          headers: { authorization: "Bearer " + token } })).statusCode;
      expect(await tick(randomUUID())).toBe(403);
      expect(await tick(undefined, "?storeId=copia")).toBe(400);
      if (blocked) {
        await call(customer, "POST", "checkouts", card, 409);
        expect((await pool.query("SELECT id FROM ordering_entity_records WHERE namespace='ordering-orders'")).rowCount).toBe(0);
        expect(provider.counts().creates).toBe(0);
        expect((await call(customer, "POST", "checkouts", input)).json()).toMatchObject({ order: { method: "cash" } });
        return;
      }
      await call(customer, "POST", "checkouts", { ...card, wallet: "satispay" }, 409);
      await call(customer, "POST", "checkouts", { ...card, simulation: "paid" }, 409);
      const { order, clientSecret } = (await call(customer, "POST", "checkouts", card)).json<{ order: IndividualOrder; clientSecret: string }>();
      if (scenario === "addition") {
        expect(order).toMatchObject({ method: "card", payment: "paid", providerIntentId: null });
        expect(order.stripeAccount).toBeUndefined();
        await call(operator, "POST", "orders/" + order.id + "/actions", { action: "accept" });
        const cold = await buildOperationalSandbox(pool, config, stripeEnv);
        const additions = "orders/" + order.id + "/additions";
        const lines = [{ ...cart.lines[0]!, productId: "pizza" }];
        try {
          const quote = await cold.inject({ method: "POST", url: "/v1/pilot/" + additions + "/quote", headers: customer, payload: { lines } });
          expect(quote.statusCode, quote.body).toBe(200);
          const result = await call(customer, "POST", additions, {
            lines, fingerprint: quote.json<{ fingerprint: string }>().fingerprint, idempotencyKey: randomUUID(),
          });
          expect(result.json()).toMatchObject({ stripeAccount: provider.account.id, clientSecret: "pi_test_secret_mock" });
          provider.challenge();
          vi.setSystemTime(new Date(Date.now() + 15 * 60_000));
          expect(await tick()).toBe(204);
          expect(await tick()).toBe(204);
          expect(provider.cancelCount()).toBe(1);
        } finally { await cold.close(); }
        return;
      }
      expect(order).toMatchObject({ status: "pending_payment", method: "card" });
      expect(clientSecret).toBe("pi_test_secret_mock");
      expect((await call(customer, "POST", "checkouts", card)).json()).toMatchObject({ order: { id: order.id } });
      if (scenario === "abandoned") {
        provider.challenge();
        expect((await call(customer, "POST", "orders/" + order.id + "/reconcile", {})).json())
          .toMatchObject({ authenticationRequired: true, order: { id: order.id, status: "pending_payment" } });
        expect(await tick()).toBe(204);
        expect(provider.cancelCount()).toBe(0);
        vi.setSystemTime(new Date(Date.parse(order.reservationExpiresAt!) + 1000));
        expect(await tick()).toBe(204);
        expect(await tick()).toBe(204);
        expect(provider.cancelCount()).toBe(1);
        expect((await call(customer, "GET", "orders")).json()).toMatchObject([{ id: order.id, status: "cancelled", payment: "failed" }]);
        return;
      }
      const stripe = new Stripe(stripeEnv.PIZZAOS_SANDBOX_STRIPE_SECRET_KEY);
      const send = async (change: object, secret = stripeEnv.PIZZAOS_SANDBOX_STRIPE_WEBHOOK_SECRET, receiver = app) => {
        const payload = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded", account: provider.account.id,
          livemode: false, data: { object: { id: "pi_test", object: "payment_intent" } }, ...change });
        const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
        return receiver.inject({ method: "POST", url: "/v1/stripe/connect-webhook", payload,
          headers: { "content-type": "application/json", "stripe-signature": signature } });
      };
      provider.pay();
      expect((await send({}, "other")).statusCode).toBe(400);
      expect((await send({ livemode: true })).statusCode).toBe(400);
      expect((await send({ account: "acct_other" })).statusCode).toBe(400);
      await pool.query("INSERT INTO ordering_entity_records(namespace,id,version,document) VALUES('ordering-stores','second',1,'{}')");
      const connect = createSandboxStripe(pool, stripeEnv)!;
      await connect.ensure("second");
      const accounts = await connect.accounts(pool, [store.id, "second"], false);
      expect(accounts.get(store.id)).toBe(provider.account.id);
      expect(accounts.get("second")).toBe("acct_second");
      await expect(connect.payments.create({ orderId: order.id, totalCents: 800, key: "blocked", stripeAccount: "acct_second" })).rejects.toThrow();
      expect(provider.counts().creates).toBe(1);
      const history = async () => (await call(operator, "GET", "orders?storeId=copia")).json<IndividualOrder[]>();
      const pending = await history();
      expect(pending).toMatchObject([{ id: order.id, status: "pending_payment" }]);
      const callsBefore = provider.fetch.mock.calls.length;
      const foreign = { id: "evt_foreign", account: "acct_second", data: { object: {
        id: "pi_test", object: "payment_intent", metadata: { individualOrderId: order.id },
      } } };
      expect((await send(foreign)).statusCode).toBe(204);
      expect(await history()).toEqual(pending);
      expect(provider.fetch.mock.calls.slice(callsBefore).some(([, init]) =>
        new Headers(init.headers).get("Stripe-Account") === provider.account.id)).toBe(false);
      expect((await send({})).statusCode).toBe(503);
      expect((await pool.query("SELECT id FROM runtime_stripe_events WHERE id='evt_1'")).rowCount).toBe(0);
      const cold = await buildOperationalSandbox(pool, config, stripeEnv);
      try {
        const duplicates = await Promise.all([send({}), send({}, undefined, cold)]);
        expect(duplicates.map(response => response.statusCode)).toEqual([204, 204]);
      } finally { await cold.close(); }
      const paid = await history();
      expect(paid).toMatchObject([{ id: order.id, payment: "paid", status: "awaiting_acceptance" }]);
      expect(paid[0].revision).toBe(pending[0].revision + 1);
      const restarted = await buildOperationalSandbox(pool, config, stripeEnv);
      const callsAfterPayment = provider.fetch.mock.calls.length;
      try {
        expect((await send({}, undefined, restarted)).statusCode).toBe(204);
      } finally { await restarted.close(); }
      expect((await send({})).statusCode).toBe(204);
      expect(await history()).toEqual(paid);
      expect(provider.fetch.mock.calls.slice(callsAfterPayment).some(([url]) => url.includes("/payment_intents/"))).toBe(false);
      await call(operator, "POST", "orders/" + order.id + "/actions", { action: "cancel" });
      expect((await pool.query("SELECT document->'value'->>'payment' as payment FROM ordering_entity_records WHERE namespace='ordering-orders'")).rows[0].payment).toBe("refund_pending");
      expect(provider.counts().refunds).toBe(1);
      if (scenario === "refund-interrupted") {
        const peer = await buildOperationalSandbox(pool, config, stripeEnv);
        try {
          expect(await Promise.all([tick(), tick(undefined, "", peer)])).toEqual([204, 204]);
        } finally { await peer.close(); }
        expect(provider.refundRecovery.lookupErrors).toBeGreaterThan(0);
        expect(await history()).toMatchObject([{ id: order.id, status: "cancelled", payment: "refund_pending" }]);
        provider.refundRecovery.lookupFails = false;
        expect(await tick()).toBe(204);
        const refunded = { id: "evt_refund", type: "refund.updated",
          data: { object: { id: "re_test", object: "refund", payment_intent: "pi_test", status: "succeeded" } } };
        const errorsBeforeWebhook = provider.refundRecovery.readErrors;
        expect((await send(refunded)).statusCode).toBe(503);
        expect(provider.refundRecovery.readErrors).toBeGreaterThan(errorsBeforeWebhook);
        expect((await pool.query("SELECT id FROM runtime_stripe_events WHERE id='evt_refund'")).rowCount).toBe(0);
        expect(await history()).toMatchObject([{ id: order.id, status: "cancelled", payment: "refund_pending" }]);
        provider.refundRecovery.readFails = false;
        expect((await send(refunded)).statusCode).toBe(204);
        expect((await send(refunded)).statusCode).toBe(204);
        expect((await pool.query("SELECT id FROM runtime_stripe_events WHERE id='evt_refund'")).rowCount).toBe(1);
        const settled = await history();
        expect(settled).toMatchObject([{ id: order.id, status: "cancelled", payment: "refunded" }]);
        // A distinct, delayed payment success must not undo the later refund.
        expect((await send({ id: "evt_late_success" })).statusCode).toBe(204);
        expect(await history()).toEqual(settled);
      }
      expect(await tick()).toBe(204);
      expect(await tick()).toBe(204);
      expect((await call(customer, "GET", "orders")).json()).toMatchObject([{ id: order.id, payment: "refunded" }]);
      expect((await send({})).statusCode).toBe(204);
      expect(provider.counts()).toEqual({ accounts: 2, creates: 1, refunds: 1 });
      const refunds = provider.fetch.mock.calls.filter(([url, init]) => url.endsWith("/refunds") && init.method === "POST");
      expect(refunds).toHaveLength(1);
      expect(new Headers(refunds[0][1].headers).get("Stripe-Account")).toBe(provider.account.id);
      expect(new URLSearchParams(String(refunds[0][1].body)).get("payment_intent")).toBe("pi_test");
      expect((await pool.query("SELECT id FROM runtime_stripe_events WHERE id='evt_1'")).rowCount).toBe(1);
      const update = { id: "evt_account", type: "account.updated" };
      provider.account.charges_enabled = false;
      expect((await send(update)).statusCode).toBe(204);
      expect((await call(customer, "GET", path)).json<IndividualStore>().acceptingCards).toBe(false);
      provider.account.charges_enabled = true;
      provider.account.capabilities.card_payments = "pending";
      expect((await send({ ...update, id: "evt_capability_pending" })).statusCode).toBe(204);
      expect((await call(customer, "GET", path)).json<IndividualStore>().acceptingCards).toBe(false);
      provider.account.capabilities.card_payments = "active";
      expect((await send({ ...update, id: "evt_reactivated" })).statusCode).toBe(204);
      expect((await call(customer, "GET", path)).json<IndividualStore>().acceptingCards).toBe(true);
      return;
    }
    await call(customer, "POST", "checkouts", { ...input, method: "card" }, 409);
    await call(customer, "POST", "checkouts", { ...input, phone: "+12025550124" }, 400);
    const { order } = (await call(customer, "POST", "checkouts", input)).json<{ order: IndividualOrder }>();
    expect((await call(customer, "POST", "checkouts", input)).json()).toMatchObject({ order: { id: order.id } });
    const actions = "orders/" + order.id + "/actions";
    const sameAccount = await invite("admin", "client@example.test");
    expect((await call(sameAccount, "GET", "session")).json()).toMatchObject({ actor: { id: actor.id }, storeIds: [] });
    for (const personal of ["customer-contact", "food-preferences", "orders", "groups/context?storeId=copia", path + "/loyalty", path + "/offers/awards"]) {
      await call(sameAccount, "GET", personal, undefined, 403);
    }
    await call(sameAccount, "GET", "orders?storeId=copia", undefined, 403);
    await call(sameAccount, "PUT", "customer-contact", { phone }, 403);
    await call(sameAccount, "PATCH", "orders/" + order.id + "/notes", { notes: "Modifica" }, 403);
    await call(sameAccount, "POST", "orders/" + order.id + "/reconcile", {}, 403);
    await call(sameAccount, "POST", actions, { action: "cancel" }, 403);
    for (const action of ["accept", "prepare", "ready"]) await call(operator, "POST", actions, { action });
    const [ready] = (await call(operator, "GET", "orders?storeId=copia")).json<IndividualOrder[]>();
    await call(operator, "PUT", "orders/" + order.id + "/assignment", { riderId, expectedRevision: ready!.revision }, 204);
    const { version: expectedVersion } = (await call(rider, "GET", "rider/stores/copia/load")).json<{ version: string }>();
    await call(rider, "POST", "rider/stores/copia/depart", { expectedVersion, requestId: randomUUID(), orderIds: [order.id] }, 204);
    expect((await call(rider, "GET", "rider/deliveries")).json()).toMatchObject([{ orderId: order.id, status: "out_for_delivery" }]);
    const complete = "rider/deliveries/" + order.id + "/complete";
    await call(rider, "POST", complete, { collection: { method: "external", expectedRevision: ready!.revision + 1 } }, 409);
    await call(rider, "POST", complete, {}, 204);
    expect((await call(customer, "GET", "orders")).json()).toMatchObject([{ id: order.id, status: "completed", payment: "cash_paid", providerIntentId: null }]);
    expect((await app.inject({ method: "POST", url: "/v1/internal/sandbox-reconcile",
      headers: { authorization: "Bearer " + stripeEnv.PIZZAOS_SANDBOX_RECONCILE_AUTH } })).statusCode).toBe(204);
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await app.close();
    try { await pool.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE"); } finally { await pool.end(); }
  }
}, 30000);
