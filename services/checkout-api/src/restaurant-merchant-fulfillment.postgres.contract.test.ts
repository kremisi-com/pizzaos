import { phoneVerificationSchemaSql } from "./phone-verification";
// @vitest-environment node
import { withoutPayments } from "./payments-disabled";
import { buildOrderingApp } from "./http-app";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createDefaultWeeklyOrderSchedule, type IndividualActor, type IndividualCart, type IndividualCheckout, type IndividualStore } from "@pizzaos/domain";
import { Pool } from "pg";
import type Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activateOrderingEntityStorage, convertOrderingStorage, entityOrderingSchemaSql } from "./entity-ordering-repository";
import { entityRealtimeSchemaSql } from "./realtime/repository";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createOperationalEmailServices } from "./operational-emails";
import { createStripeOrderingPayments } from "./stripe-payments";
import type { GroupCanonicalContext, OrderingState } from "./ordering-contract";
import { createGroupOrderingService } from "./group/group-service";
import { registerRestaurantOnboardingRoutes } from "./restaurant-onboarding/http";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";
import { findOrderingSite } from "./ordering-sites";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Il test richiede il database locale pizzaos_individual_test.");
}
const now = new Date("2026-12-10T09:00:00.000Z");
const merchant = "acct_MerchantA";
const operator = { id: "operator", name: "Operatore", email: "operator@example.test" };
const legacyOwner = { id: "legacy-owner", name: "Titolare", email: "legacy-owner@example.test" };

// Keep Stripe's real-time idempotency window aligned with the ordering fixture clock.
beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(now.getTime()); });
afterEach(() => { vi.restoreAllMocks(); });

function customer(id: string): IndividualActor {
  return { id, name: `Cliente ${id}`, email: `${id}@example.test` };
}

function store(id: string): IndividualStore {
  return {
    id, name: `Sede ${id}`, acceptingOrders: true, latitude: 45, longitude: 9, timeZone: "Europe/Rome", deliveryBands: [],
    ingredients: [{ id: "dough", name: "Impasto", stock: 20 }],
    products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 1600, available: true, allergens: [], ingredients: { dough: 1 }, options: [] }],
    slots: [{ id: "slot", startsAt: "2026-12-10T12:00:00.000Z", capacity: 20 }]
  };
}

function cart(storeId: string): IndividualCart {
  return { storeId, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: "slot", notes: "" };
}

async function setup(published = true, adoption = false, cashAllowed?: boolean, calendar = false) {
  const schema = `merchant_fulfillment_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2000 });
  const pools = [0, 1].map(() => new Pool({ connectionString: database, options: `-c search_path=${schema}`, max: 4, connectionTimeoutMillis: 2000 }));
  const [writer, other] = pools;
  const close = async () => {
    await Promise.all(pools.map(pool => pool.end()));
    try { await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); } finally { await admin.end(); }
  };
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await writer.query(await readFile(new URL("./schema.sql", import.meta.url), "utf8"));
    const managed = store("managed");
    if (calendar) managed.orderSchedule = { ...createDefaultWeeklyOrderSchedule(), services: {
      week: Array.from({ length: 7 }, () => ({ kitchen: [{ from: 630, until: 720 }], pickup: [{ from: 660, until: 720 }], delivery: [] })),
      exceptions: {}, ovens: [{ id: "oven", size: 1, cycle: 15 }], interval: 15, deliveryLead: 0, age: 30, reserve: 0
    } };
    if (cashAllowed !== undefined) managed.cashAllowed = cashAllowed;
    if (!published) {
      managed.address = "Via Roma 12, Roma";
      managed.menu = { id: "menu-pizza", name: "Menu", sections: [{ id: "pizzas", name: "Pizze", productIds: ["pizza"] }] };
    }
    const legacy = store("legacy");
    if (!published) legacy.orderingSubdomain = "forno-occupato";
    if (adoption) {
      legacy.orderingSubdomain = "forno-esistente";
      legacy.address = "Via Roma 12, Roma";
      legacy.menu = { id: "menu-legacy", name: "Menu", sections: [{ id: "pizzas", name: "Pizze", productIds: ["pizza"] }] };
    }
    const snapshot: OrderingState = {
      stores: { managed, legacy }, orders: {}, memberships: adoption ? [{ storeId: legacy.id, email: legacyOwner.email }] : [{ storeId: managed.id, email: "owner@example.test" }],
      idempotency: {}, events: [], cursor: 0
    };
    await writer.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [JSON.stringify(snapshot)]);
    await writer.query(entityOrderingSchemaSql);
    await writer.query(entityRealtimeSchemaSql);
    await writer.query("INSERT INTO customer_ordering_contacts(customer_id,phone) SELECT unnest($1::text[]),'+390000000000' ON CONFLICT DO NOTHING", [["alice", "bob", "addition-buyer", "addition-retry", "balance-host", "balance-guest", "frozen-host", "frozen-guest", "committed-host", "committed-guest"]]);
    await writer.query("INSERT INTO customer_ordering_contacts(customer_id,phone) VALUES('buyer-adoption','+39061234567'),('buyer-adoption-restricted','+39061234567')");
    await writer.query(phoneVerificationSchemaSql);
    const preview = await convertOrderingStorage(writer, { apply: false, environment: "test" });
    await convertOrderingStorage(writer, { apply: true, environment: "test", expectedSourceHash: preview.sourceHash });
    await activateOrderingEntityStorage(writer, { environment: "test", expectedSourceHash: preview.sourceHash, writersStopped: true });
    // Publication checks use the wall clock, while existing orders use the mocked Date.now().
    const paidThrough = published
      ? "2026-12-17T09:00:00.000Z"
      : new Date(new Date().getTime() + 7 * 86_400_000).toISOString();
    await writer.query(`INSERT INTO pizzaos_restaurant_onboarding
      (id,owner_id,owner_email,details,store_id,provisioned,paid_initial,billing_allowed_until,connect_account_id,connect_ready,
       published_at,subscription_status,renews,period_ends_at,connect_status)
      VALUES ('reg','owner','owner@example.test',$4,'managed',true,true,$1,$2,true,$3,'active',true,$1,'ready')`,
    [paidThrough, merchant, published ? now : null, JSON.stringify({ firstName: "Mario", lastName: "Rossi", phone: "+39061234567", restaurantName: "Pizzeria", address: managed.address ?? "Via Roma 12, Roma" })]);

    let remoteStatus = "requires_action";
    const response = () => ({ id: "pi_OriginalMerchant", status: remoteStatus, client_secret: "buyer-action-secret" });
    const stripe = {
      paymentIntents: { create: vi.fn(async () => response()), retrieve: vi.fn(async () => response()) },
      refunds: { list: vi.fn(async () => ({ data: [], has_more: false })), create: vi.fn(async () => ({ id: "re_OriginalMerchant", status: "succeeded" })) }
    };
    const repository = (pool: Pool) => createOrderingRuntimeRepository(pool, { admit: async () => ({ runId: randomUUID() }) });
    const payments = createStripeOrderingPayments(stripe as unknown as Stripe);
    const runtime = (pool: Pool, storage = repository(pool), requireServiceCalendar = false) => {
      return createOperationalEmailServices({
        repository: storage, requireServiceCalendar, activateOrderCalendar: requireServiceCalendar,
        payments, now: () => now, superadminEmails: [operator.email],
        email: { environment: "test", mode: "test_open", from: "noreply@example.test", retryBaseMs: 1000, leaseMs: 1000, batchSize: 1,
          sender: { send: async () => {} } }
      }).service;
    };
    const groups = (pool: Pool) => createGroupOrderingService({ repository: repository(pool), ordering: runtime(pool), payments, now: () => now });
    return { writer, other, stripe, repository, runtime, groups, close, settle: () => { remoteStatus = "succeeded"; } };
  } catch (error) { await close(); throw error; }
}

async function accepted(pool: Pool) {
  await pool.query(`INSERT INTO pizzaos_agreement_editions(edition,digest,documents,announced_by)
    VALUES(1,'fixture','{}','owner')`);
  await pool.query(`INSERT INTO pizzaos_agreement_receipts(id,registration_id,edition,actor_id,email,full_name,restaurant,capacity,conditions_accepted,processing_accepted,privacy_read)
    VALUES('receipt','reg',1,'owner','owner@example.test','Mario Rossi','Pizzeria','owner',true,true,true)`);
  return { receiptId: "receipt", checkedRegister: true } as const;
}

describe("impegni della sede tra cambi di stato Stripe e del canone", { timeout: 45000 }, () => {
  it("verifica i documenti, conserva le conferme e segnala la scadenza senza oscurare la sede", async () => {
    const fixture = await setup(false);
    const owner = customer("owner");
    let content = "Originale";
    const documents = vi.spyOn(globalThis, "fetch").mockImplementation(async path => {
      expect(String(path)).toMatch(/^https:\/\/admin\.example\.test\/accordi\/(trattamento|condizioni|privacy)\.html$/);
      return new Response(`<html>${path} ${content}</html>`, { headers: { "content-type": "text/html" } });
    });
    try {
      const open = (pool: Pool) => createRestaurantOnboarding({
        pool, stripe: fixture.stripe as unknown as Stripe, repository: fixture.repository(pool), ordering: fixture.runtime(pool),
        superadminEmails: [operator.email], orderingDomain: "example.test", adminOrigin: "https://admin.example.test"
      }).port;
      const port = open(fixture.writer);
      const other = open(fixture.other);
      const page = await port.agreements(owner, "managed");
      expect(page.summary).toMatchObject({ canSign: true, receipt: null });
      expect(page.current.documents.condizioni.html).toContain("Originale");
      const input = { expected: page.expected, capacity: "representative", conditions: true, processing: true, privacyRead: true } as const;
      await expect(port.agreements(legacyOwner, "managed")).rejects.toMatchObject({ code: "forbidden" });
      await expect(port.agreementNotice(owner)).rejects.toMatchObject({ code: "forbidden" });
      for (const actor of [operator, legacyOwner, { ...owner, id: "another" }, { ...owner, email: operator.email }]) {
        await expect(port.acceptAgreements(actor, "managed", input)).rejects.toMatchObject({ code: "forbidden" });
      }
      content = "Cambiato";
      await expect(port.acceptAgreements(owner, "managed", input)).rejects.toMatchObject({ code: "revision_conflict" });
      expect((await fixture.writer.query("SELECT * FROM pizzaos_agreement_editions")).rowCount).toBe(0);
      content = "Originale";
      const [a, b] = await Promise.all([port.acceptAgreements(owner, "managed", input), other.acceptAgreements(owner, "managed", input)]);
      const proof = a.summary.receipt!;
      expect(proof).toMatchObject({ fullName: "Mario Rossi", restaurant: "Pizzeria", email: owner.email, capacity: "representative" });
      expect(b.summary.receipt).toEqual(proof);
      expect(b.history).toHaveLength(1);
      await expect(port.acceptAgreements(owner, "managed", { ...input, capacity: "owner" })).rejects.toMatchObject({ code: "revision_conflict" });
      const approval = { receiptId: proof.id, checkedRegister: true } as const;
      await fixture.writer.query("UPDATE pizzaos_restaurant_onboarding SET owner_id='other'");
      await expect(port.publish(operator, "managed", "forno", approval)).rejects.toMatchObject({ code: "revision_conflict" });
      await fixture.writer.query("UPDATE pizzaos_restaurant_onboarding SET owner_id='owner'");
      const published = await port.publish(operator, "managed", "forno", approval);
      expect(published.agreements?.receipt?.checkedAt).toBeTruthy();
      content = "Modifica";
      const preview = await port.agreementNotice(operator);
      content = "Altra modifica";
      await expect(port.agreementNotice(operator, preview)).rejects.toMatchObject({ code: "revision_conflict" });
      content = "Modifica";
      await port.agreementNotice(operator, preview);
      await other.agreementNotice(operator, preview);
      const updated = await port.agreements(owner, "managed");
      expect(updated.current.documents.condizioni.html).toContain("Modifica");
      expect(updated.history[0].edition.documents.condizioni.html).toContain("Originale");
      expect(updated.summary).toMatchObject({ receipt: null, reviewRequired: false });
      expect(Date.parse(updated.summary.effectiveAt!) - Date.parse(updated.summary.announcedAt!)).toBe(30 * 86400000);
      await expect(other.acceptAgreements(owner, "managed", input)).rejects.toMatchObject({ code: "revision_conflict" });
      content = "Successiva";
      await expect(port.agreementNotice(operator, await port.agreementNotice(operator))).rejects.toMatchObject({ code: "revision_conflict" });
      // Only the isolated fixture owner can simulate passage of time.
      await fixture.writer.query("UPDATE pizzaos_restaurant_onboarding SET published_at=clock_timestamp()-interval '740 hours'");
      await fixture.writer.query("UPDATE pizzaos_agreement_editions SET announced_at=clock_timestamp()-interval '721 hours' WHERE edition=2");
      expect((await port.platform(operator, {})).restaurants.find(row => row.storeId === "managed")).toMatchObject({
        publication: { status: "published" }, agreements: { reviewRequired: true, receipt: null }
      });
      expect(await findOrderingSite({ domain: "example.test", origins: [], repository: fixture.repository(fixture.other) }, "forno"))
        .toMatchObject({ storeId: "managed" });
      const late = await other.acceptAgreements(owner, "managed", { ...input, expected: updated.expected });
      expect(late.summary.reviewRequired).toBe(true);
      await port.agreementNotice(operator, await port.agreementNotice(operator));
      const third = await port.store(operator, "managed");
      expect(third.agreements).toMatchObject({ reviewRequired: true, receipt: null,
        missedDeadlines: [{ version: updated.current.version, acceptedAt: expect.any(String) }] });
      expect(Date.parse(late.summary.receipt!.acceptedAt)).toBeGreaterThan(Date.parse(late.summary.effectiveAt!));
      await fixture.writer.query("UPDATE pizzaos_restaurant_onboarding SET owner_id='another'");
      expect((await port.store(operator, "managed")).agreements?.missedDeadlines).toEqual(third.agreements?.missedDeadlines);
      await fixture.writer.query("UPDATE pizzaos_restaurant_onboarding SET published_at=clock_timestamp()-interval '700 hours'");
      expect((await port.store(operator, "managed")).agreements?.reviewRequired).toBe(false);
      await fixture.writer.query("UPDATE pizzaos_restaurant_onboarding SET published_at=NULL");
      expect((await port.store(operator, "managed")).agreements?.reviewRequired).toBe(false);
      expect(late.history).toHaveLength(2);
      expect(late.history[1].receipt.acceptedAt).toBe(proof.acceptedAt);
    } finally { documents.mockRestore(); await fixture.close(); }
  });

  it.each(["pagamento", "Connect"])("adotta la sede esistente con %s confermato per primo e mantiene gli ordini precedenti", async first => {
    const fixture = await setup(true, true);
    try {
      const domain = "pizzaos.example.test";
      const origin = `https://admin.${domain}`;
      const adoptedStore = "legacy";
      const signup = "reg_legacy";
      const checkoutUrl = "https://checkout.stripe.com/adopted";
      const adoptionAccount = "acct_Adoption";
      const customerId = "cus_adopted";
      const subscriptionId = "sub_adopted";
      const timestamp = Math.floor(Date.now() / 1000);
      const periodEnd = Math.max(timestamp, Math.floor(now.getTime() / 1000)) + 30 * 86400;
      const configuration = { adminOrigin: origin, priceId: "price_Grow", connectClientId: "ca_Connect",
        environment: "test" as const, connectWebhookSecret: "whsec_Connect" };
      const metadata = { pizzaosRegistration: signup };
      const subscription = {
        id: subscriptionId, object: "subscription", customer: customerId, status: "incomplete", current_period_end: periodEnd, cancel_at_period_end: false,
        metadata, items: { data: [{ quantity: 1, price: { id: configuration.priceId } }] }
      };
      const firstInvoice = {
        id: "in_adopted_first", object: "invoice", livemode: false, number: "1", status: "open", total: 9900,
        amount_paid: 0, amount_remaining: 9900, currency: "eur", billing_reason: "subscription_create",
        created: timestamp, effective_at: timestamp, subscription: subscriptionId, customer: customerId,
        subscription_details: { metadata }, status_transitions: { paid_at: null as number | null, finalized_at: timestamp }
      };
      const account = {
        id: adoptionAccount, object: "account", charges_enabled: false, payouts_enabled: false, details_submitted: true,
        capabilities: { card_payments: "pending" }, requirements: { currently_due: [], pending_verification: ["company.tax_id"] }
      };
      const session = { id: "cs_test_adopted", status: "open", url: checkoutUrl, livemode: false };
      const createSession = vi.fn(async () => session);
      const stripe = {
        prices: { retrieve: vi.fn(async () => ({ active: true, livemode: false, currency: "eur", unit_amount: 9900,
          type: "recurring", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } })) },
        customers: { create: vi.fn(async () => ({ id: customerId, livemode: false })) },
        checkout: { sessions: { list: vi.fn(async () => ({ data: createSession.mock.calls.length ? [session] : [] })), create: createSession } },
        invoices: { retrieve: vi.fn(async () => firstInvoice) },
        subscriptions: { retrieve: vi.fn(async () => ({ ...subscription, latest_invoice: firstInvoice.id })) },
        accounts: { updateCapability: vi.fn(), create: vi.fn(async () => account), retrieve: vi.fn(async () => account) },
        accountLinks: { create: vi.fn(async () => ({ url: "https://connect.stripe.com/setup/adopted" })) }
      } as unknown as Stripe;
      const event = (type: string, object: object, accountId?: string): Stripe.Event => ({
        id: randomUUID(), object: "event", type, data: { object }, created: timestamp, livemode: false,
        ...(accountId ? { account: accountId } : {})
      } as Stripe.Event);
      const service = fixture.runtime(fixture.writer);
      const onboarding = createRestaurantOnboarding({
        pool: fixture.writer, stripe, repository: fixture.repository(fixture.writer), ordering: service,
        superadminEmails: [operator.email], orderingDomain: domain, configuration
      });
      const publicSites = { domain, origins: [origin], repository: fixture.repository(fixture.other) };
      const buyer = customer("buyer-adoption");
      const value = cart(adoptedStore);
      const reserve = async (method: IndividualCheckout["method"], actor = buyer) => service.checkout(actor, {
        cart: value, method, fingerprint: (await service.quote(value, actor)).fingerprint, phone: "+39061234567", idempotencyKey: randomUUID()
      });
      const before = await reserve("cash");
      const originalStore = await service.catalog(adoptedStore, operator);

      await fixture.writer.query(`INSERT INTO pizzaos_restaurant_onboarding
        (id,owner_id,owner_email,details,store_id,provisioned,adopting_existing_store)
        SELECT $1,$2,$3,details,$4,true,true FROM pizzaos_restaurant_onboarding WHERE id='reg'`,
      [signup, legacyOwner.id, legacyOwner.email, adoptedStore]);

      const { port } = onboarding;
      expect((await port.registration(legacyOwner)).registration).toMatchObject({ stage: "plan", storeId: adoptedStore });
      expect(await port.store(operator, adoptedStore)).toMatchObject({
        publishedAt: null, subdomain: originalStore.orderingSubdomain, canPublish: false, publication: { status: "published", blockers: [] }
      });
      expect(await findOrderingSite(publicSites, "forno-esistente")).toMatchObject({ storeId: adoptedStore });
      await expect(port.existingGrowCheckout(legacyOwner, adoptedStore)).rejects.toMatchObject({ code: "forbidden" });
      expect(await port.existingGrowCheckout(operator, adoptedStore)).toEqual({ url: checkoutUrl });
      expect(await port.checkout(legacyOwner)).toEqual({ url: checkoutUrl });
      expect(createSession).toHaveBeenCalledTimes(1);
      expect((await port.registration(legacyOwner)).registration).toMatchObject({ stage: "payment_pending", storeId: adoptedStore });
      await onboarding.billingWebhook(event("invoice.payment_failed", firstInvoice));
      expect(await port.store(legacyOwner, adoptedStore)).toMatchObject({ billingStatus: "pending", publishedAt: null });
      await expect(reserve("cash")).resolves.toMatchObject({ order: { storeId: adoptedStore, payment: "cash_due" } });

      if (first === "Connect") {
        const url = new URL((await port.connect(legacyOwner, adoptedStore, "existing")).url);
        Object.assign(account, { type: "standard" });
        Object.assign(stripe, { oauth: { token: async () => ({ stripe_user_id: adoptionAccount, livemode: false, scope: "read_write" }) } });
        await onboarding.callback(legacyOwner, url.searchParams.get("state") ?? "", "ac_existing");
        expect(stripe.accounts.create).not.toHaveBeenCalled();
        expect(stripe.accounts.updateCapability).not.toHaveBeenCalled();
      } else {
        const attempts = await Promise.allSettled([port.connect(legacyOwner, adoptedStore, "new"), port.connect(legacyOwner, adoptedStore, "new")]);
        expect(attempts).toContainEqual({ status: "fulfilled", value: { url: "https://connect.stripe.com/setup/adopted" } });
        expect(stripe.accounts.create).toHaveBeenCalledTimes(1);
        expect(stripe.accounts.updateCapability).toHaveBeenCalledWith(adoptionAccount, "satispay_payments", { requested: true }, expect.anything());
      }
      const confirmPayment = async () => {
        subscription.status = "active";
        firstInvoice.status = "paid";
        firstInvoice.amount_paid = 9900;
        firstInvoice.amount_remaining = 0;
        firstInvoice.status_transitions.paid_at = timestamp;
        await onboarding.billingWebhook(event("invoice.paid", firstInvoice));
      };
      const confirmConnect = async () => {
        account.charges_enabled = true;
        account.payouts_enabled = true;
        account.capabilities.card_payments = "active";
        await onboarding.connectWebhook(event("account.updated", account, adoptionAccount));
      };
      const [firstConfirmation, secondConfirmation] = first === "pagamento" ? [confirmPayment, confirmConnect] : [confirmConnect, confirmPayment];
      await firstConfirmation();
      expect(await port.store(operator, adoptedStore)).toMatchObject({ publishedAt: null });
      expect(await findOrderingSite(publicSites, "forno-esistente")).toMatchObject({ storeId: adoptedStore });
      await expect(reserve("cash")).resolves.toMatchObject({ order: { storeId: adoptedStore } });
      await secondConfirmation();

      const activated = await port.store(operator, adoptedStore);
      expect(activated).toMatchObject({ storeId: adoptedStore, subdomain: originalStore.orderingSubdomain, billingStatus: "active",
        connectStatus: "ready", publishedAt: expect.any(String), invoices: [expect.objectContaining({ id: firstInvoice.id, status: "paid" })] });
      await Promise.all([confirmPayment(), confirmConnect()]);
      expect(await port.store(operator, adoptedStore)).toMatchObject({ publishedAt: activated.publishedAt });
      expect(await service.catalog(adoptedStore, operator)).toMatchObject({
        id: originalStore.id, name: originalStore.name, menu: originalStore.menu, orderingSubdomain: originalStore.orderingSubdomain
      });
      expect((await service.session(legacyOwner)).storeIds).toEqual([adoptedStore]);
      expect((await service.orders(buyer)).map(order => order.id)).toContain(before.order.id);
      expect((await port.platform(operator, {})).restaurants.map(row => row.storeId).sort()).toEqual([adoptedStore, "managed"]);
      await expect(reserve("card")).resolves.toMatchObject({ stripeAccount: adoptionAccount, order: { storeId: adoptedStore } });

      account.charges_enabled = false;
      account.capabilities.card_payments = "inactive";
      await onboarding.connectWebhook(event("account.updated", account, adoptionAccount));
      const newBuyer = customer("buyer-adoption-restricted");
      await expect(reserve("card", newBuyer)).rejects.toMatchObject({ code: "payment_method_unavailable" });
      await expect(reserve("cash", newBuyer)).resolves.toMatchObject({ order: { storeId: adoptedStore, payment: "cash_due" } });
      expect(await port.store(operator, adoptedStore)).toMatchObject({ publishedAt: activated.publishedAt, connectStatus: "restricted" });

      subscription.status = "canceled";
      await onboarding.billingWebhook(event("customer.subscription.deleted", subscription));
      await expect(reserve("cash", newBuyer)).rejects.toMatchObject({ code: "ordering_suspended" });
      expect(await findOrderingSite(publicSites, "forno-esistente")).toMatchObject({ storeId: adoptedStore });
      expect((await service.orders(buyer)).map(order => order.id)).toContain(before.order.id);
    } finally { await fixture.close(); }
  });

  it("rende visibile la pizzeria preparata solo dopo pubblicazione esplicita e atomica", async () => {
    const fixture = await setup(false, false, false);
    try {
      const domain = "pizzaos.example.test";
      const adminOrigin = `https://admin.${domain}`;
      const configuration = { adminOrigin, priceId: "price_Grow", connectClientId: "ca_Connect", connectWebhookSecret: "whsec_Connect" };
      const open = (pool: Pool, orderingDomain?: string) => createRestaurantOnboarding({
        pool, stripe: fixture.stripe as unknown as Stripe, repository: fixture.repository(pool), ordering: fixture.runtime(pool),
        superadminEmails: [operator.email], orderingDomain, configuration
      }).port;
      const platform = open(fixture.writer, domain);
      const secondPlatform = open(fixture.other, domain);
      const stale = { receiptId: "unverified", checkedRegister: true } as const;
      expect((await platform.store(operator, "managed")).publication).toEqual({ status: "blocked", blockers: ["agreements"] });
      await expect(platform.publish(operator, "managed", "forno", stale)).rejects.toMatchObject({ code: "revision_conflict" });
      const approval = await accepted(fixture.writer);
      await expect(platform.publish(operator, "managed", "forno", stale)).rejects.toMatchObject({ code: "revision_conflict" });
      const withoutDomain = open(fixture.other);
      const publicSites = { domain, origins: [adminOrigin], repository: fixture.repository(fixture.other) };
      const storeProfile = await fixture.runtime(fixture.writer).catalog("managed", operator);
      const profile = { ...storeProfile };
      for (const field of ["products", "ingredients", "menu", "cashAllowed", "siteVisibility", "operationalSettings", "plannedWindows"]) {
        Reflect.deleteProperty(profile, field);
      }
      const profilePort = fixture.runtime(fixture.writer).profile;
      if (!profilePort) throw new Error("Profilo non disponibile.");
      expect(await profilePort.save(operator, profile)).toMatchObject({ cashAllowed: false });
      await expect(fixture.runtime(fixture.writer).saveStore(operator, { ...storeProfile, orderingSubdomain: "forno-bypass" })).rejects.toBeInstanceOf(Error);
      expect(await findOrderingSite(publicSites, "forno-bypass")).toBeNull();
      expect((await platform.platform(operator, {})).restaurants).toEqual(expect.arrayContaining([
        expect.objectContaining({ storeId: "managed", canPublish: true, publication: { status: "ready", blockers: [] } }),
        expect.objectContaining({ storeId: "legacy", canPublish: false, publication: { status: "pilot", blockers: [] } })
      ]));
      expect(await withoutDomain.store(operator, "managed")).toMatchObject({
        canPublish: false, publication: { status: "blocked", blockers: ["ordering_domain"] }
      });
      await fixture.writer.query(`INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,paid_initial)
        SELECT 'reg_pending','owner_pending','pending@example.test',details,'pending',true FROM pizzaos_restaurant_onboarding WHERE id='reg'`);
      expect((await withoutDomain.platform(operator, {})).restaurants).toEqual(expect.arrayContaining([
        expect.objectContaining({
          storeId: null, registrationId: "reg_pending", canPublish: false,
          publication: { status: "blocked", blockers: ["store_not_provisioned", "ordering_domain"] }
        })
      ]));

      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false, connect_status='restricted' WHERE store_id='managed'");
      await expect(platform.publish(operator, "managed", "forno-scaduto", approval)).rejects.toMatchObject({ code: "revision_conflict" });
      expect(await findOrderingSite(publicSites, "forno-scaduto")).toBeNull();
      expect(await platform.store(operator, "managed")).toMatchObject({
        publishedAt: null, subdomain: null, canPublish: false, publication: { status: "blocked", blockers: ["stripe"] }
      });
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=true, connect_status='ready', renews=false WHERE store_id='managed'");
      expect(await platform.store(operator, "managed")).toMatchObject({
        billingStatus: "ending", canPublish: true, publication: { status: "ready", blockers: [] }
      });
      await expect(platform.publish(operator, "managed", "forno-occupato", approval)).rejects.toMatchObject({ code: "revision_conflict" });
      expect(await platform.store(operator, "managed")).toMatchObject({ publishedAt: null, subdomain: null, canPublish: true });

      const outcomes = await Promise.allSettled([
        platform.publish(operator, "managed", "forno-uno", approval),
        secondPlatform.publish(operator, "managed", "forno-due", approval)
      ]);
      const fulfilled = outcomes.filter(outcome => outcome.status === "fulfilled");
      expect(fulfilled).toHaveLength(1);
      expect(outcomes.filter(outcome => outcome.status === "rejected")).toHaveLength(1);
      const publication = fulfilled[0].value;
      expect((await fixture.writer.query("SELECT receipt_id,checked_by FROM pizzaos_agreement_checks")).rows)
        .toEqual([{ receipt_id: approval.receiptId, checked_by: operator.id }]);
      expect(publication).toMatchObject({
        storeId: "managed", publishedAt: expect.any(String), canPublish: false, publication: { status: "published", blockers: [] }
      });
      expect(await findOrderingSite(publicSites, publication.subdomain!)).toMatchObject({ storeId: "managed" });
      const service = fixture.runtime(fixture.writer);
      const current = await service.catalog("managed", operator);
      await service.saveStore(operator, { ...current, acceptingOrders: true, cashAllowed: true });
      const alice = customer("alice");
      const value = cart("managed");
      const quote = await service.quote(value, alice);
      expect(quote.cashAllowed).toBe(false);
      await expect(service.checkout(alice, { cart: value, fingerprint: quote.fingerprint, phone: "+390000000000",
        method: "cash", idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "online_payment_required" });
      const losingName = publication.subdomain === "forno-uno" ? "forno-due" : "forno-uno";
      expect(await findOrderingSite(publicSites, losingName)).toBeNull();
      expect(await secondPlatform.store(operator, "managed")).toMatchObject({ subdomain: publication.subdomain, publishedAt: publication.publishedAt });
    } finally { await fixture.close(); }
  });

  it.each(["complete", "cancel"])("rifiuta le carte prima del blocco del gruppo e riconcilia il saldo in contanti (%s)", async action => {
    const f = await setup(false);
    try {
      const repository = withoutPayments(f.repository(f.writer), true);
      const ordering = f.runtime(f.writer, repository);
      const port = createRestaurantOnboarding({ pool: f.writer, repository, ordering, stripe: undefined,
        releaseTarget: "production", superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test" }).port;
      await port.publish(operator, "managed", "forno", await accepted(f.writer));
      await port.cashOrders!(operator, "managed", { expectedRevision: "0", enabled: true });
      const groups = createGroupOrderingService({ repository, ordering,
        payments: createStripeOrderingPayments(f.stripe as unknown as Stripe), now: () => now });
      const host = { actor: customer("balance-host") };
      const guest = { actor: customer("balance-guest") };
      const lines = cart("managed").lines;
      const created = await groups.create(host, { storeId: "managed", lines, idempotencyKey: "create" });
      await groups.join(guest, created.id, { inviteToken: created.inviteToken!, lines, idempotencyKey: "join" });
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET billing_allowed_until=$1", [new Date(now.getTime() - 1)]);
      expect((await groups.read(host, created.id)).prices?.catalog?.acceptingOrders).toBe(false);
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET billing_allowed_until=period_ends_at");
      const current = await groups.read(host, created.id);
      expect(current.prices?.catalog?.acceptingOrders).toBe(true);
      await expect(groups.payShare(host, created.id, { revision: current.revision, idempotencyKey: "share" })).rejects.toMatchObject({ statusCode: 503 });
      const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
      const quote = await groups.quote(host, created.id, { revision: current.revision, fulfillment });
      const input = { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "+390000000000" };
      await expect(groups.checkout(host, created.id, { ...input, method: "card", idempotencyKey: "denied" }))
        .rejects.toMatchObject({ code: "payment_method_unavailable" });
      expect((await groups.read(host, created.id)).checkoutPending).toBeFalsy();
      const { order } = await groups.checkout(host, created.id, { ...input, method: "cash", idempotencyKey: "balance" });
      expect(order.payment).toBe("cash_due");
      await groups.reconcileJob("group-checkout", created.id);
      if (action === "cancel") {
        expect((await ordering.action(operator, order.id, { action: "cancel" })).status).toBe("cancelled");
      } else {
        for (const step of ["accept", "prepare", "ready", "complete"] as const) await ordering.action(operator, order.id, { action: step });
      }
      await groups.reconcileJob("group-settlement", created.id);
      if (action === "complete") {
        const refund = { idempotencyKey: "physical-return", cashReturned: true };
        await expect(groups.refund(operator, created.id, { ...refund, cashReturned: false })).rejects.toMatchObject({ code: "invalid_input" });
        const result = await groups.refund(operator, created.id, refund);
        expect(result.payments).toContainEqual(expect.objectContaining({ method: "cash", status: "refunded" }));
        expect((await groups.refund(operator, created.id, refund)).payments).toEqual(result.payments);
      }
      expect(f.stripe.paymentIntents.create).not.toHaveBeenCalled();
    } finally { await f.close(); }
  });

  it("non concede contanti a una sede che li esclude anche se Connect risulta pronto", async () => {
    const f = await setup(false, false, false);
    try {
      const repository = withoutPayments(f.repository(f.writer), true);
      const ordering = f.runtime(f.writer, repository);
      const port = createRestaurantOnboarding({ pool: f.writer, repository, ordering, stripe: undefined,
        releaseTarget: "production", superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test" }).port;
      await port.publish(operator, "managed", "forno", await accepted(f.writer));
      await expect(port.cashOrders!(operator, "managed", { expectedRevision: "0", enabled: true }))
        .rejects.toMatchObject({ code: "ordering_suspended" });
      expect((await port.store(operator, "managed")).cashOrders).toEqual({ enabled: false, revision: "0" });
      expect((await ordering.catalog("managed", customer("alice"))).acceptingOrders).toBe(false);
    } finally { await f.close(); }
  });

  it.each([false, true])("rispetta il calendario dei servizi in Produzione con contanti autorizzati (configurato %s)", async calendar => {
    const f = await setup(false, false, true, calendar);
    try {
      const repository = withoutPayments(f.repository(f.writer), true);
      const service = f.runtime(f.writer, repository, true);
      const port = createRestaurantOnboarding({ pool: f.writer, repository, ordering: service, stripe: undefined,
        releaseTarget: "production", superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test" }).port;
      await port.publish(operator, "managed", "forno", await accepted(f.writer));
      await port.cashOrders!(operator, "managed", { expectedRevision: "0", enabled: true });
      const alice = customer("alice");
      const catalog = await service.catalog("managed", alice);
      expect(catalog.acceptingOrders).toBe(calendar);
      if (!calendar) {
        expect(catalog.slots).toEqual([]);
        await expect(service.quote(cart("managed"), alice)).rejects.toMatchObject({ code: "slot_unavailable" });
        return;
      }
      const pickup = catalog.slots.find(slot => slot.service === "pickup");
      if (!pickup) throw new Error("Ritiro non disponibile");
      const value = { ...cart("managed"), slotId: pickup.id };
      const quote = await service.quote(value, alice);
      const result = await service.checkout(alice, { cart: value, method: "cash", fingerprint: quote.fingerprint,
        phone: "+390000000000", idempotencyKey: randomUUID() });
      expect(result.order.payment).toBe("cash_due");
      expect(f.stripe.paymentIntents.create).not.toHaveBeenCalled();
    } finally { await f.close(); }
  });

  it("rimborsa sul conto originario la quota già pagata anche dopo la sospensione di Connect", async () => {
    const f = await setup();
    try {
      const repository = createOrderingRuntimeRepository(f.writer, { admit: async () => ({ runId: randomUUID() }) }, [], false, undefined, true);
      const groups = createGroupOrderingService({ repository, ordering: f.runtime(f.writer, repository),
        payments: createStripeOrderingPayments(f.stripe as unknown as Stripe), now: () => now });
      const host = { actor: customer("balance-host") };
      const guest = { actor: customer("balance-guest") };
      const lines = cart("managed").lines;
      const created = await groups.create(host, { storeId: "managed", lines, idempotencyKey: "create" });
      await groups.join(guest, created.id, { inviteToken: created.inviteToken!, lines, idempotencyKey: "join" });
      const current = await groups.read(host, created.id);
      const pending = await groups.payShare(guest, created.id, { revision: current.revision, idempotencyKey: "share" });
      f.settle();
      const paid = await groups.reconcileShare(guest, created.id, pending.payment.id);
      expect(paid.payment.status).toBe("paid");
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false, connect_account_id=NULL, connect_status='not_connected'");
      await groups.refundShare(guest, created.id, { paymentId: paid.payment.id, idempotencyKey: "refund" });
      expect(f.stripe.refunds.create).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi_OriginalMerchant" }),
        expect.objectContaining({ stripeAccount: merchant }));
      expect((await groups.read(host, created.id)).payments).toContainEqual(expect.objectContaining({ id: paid.payment.id, status: "refunded" }));
    } finally { await f.close(); }
  });

  it("mantiene il permesso senza Connect dopo il passaggio a Stripe e protegge le comande in contanti", async () => {
    const f = await setup(false);
    try {
      const repository = createOrderingRuntimeRepository(f.writer, { admit: async () => ({ runId: randomUUID() }) }, [], false, undefined, true);
      const service = f.runtime(f.writer, repository);
      const port = createRestaurantOnboarding({ pool: f.writer, repository, ordering: service, stripe: f.stripe as unknown as Stripe,
        releaseTarget: "production", superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test" }).port;
      const before = withoutPayments(f.repository(f.other), true);
      const prior = createRestaurantOnboarding({ pool: f.other, repository: before, ordering: f.runtime(f.other, before), stripe: undefined,
        releaseTarget: "production", superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test" }).port;
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false, connect_account_id=NULL, connect_status='not_connected'");
      await prior.publish(operator, "managed", "forno", await accepted(f.writer));
      const initial = await prior.cashOrders!(operator, "managed", { expectedRevision: "0", enabled: true });
      const alice = customer("alice");
      expect(await service.catalog("managed", alice)).toMatchObject({ acceptingCards: false, acceptingOrders: true });
      expect((await port.store(operator, "managed")).cashOrders).toEqual(initial);
      const revoked = await port.cashOrders!(operator, "managed", { expectedRevision: initial.revision, enabled: false });
      await expect(service.quote(cart("managed"), alice)).rejects.toMatchObject({ code: "ordering_suspended" });
      const closed = await service.catalog("managed", operator);
      expect(closed.cashOnly).toBe(true);
      await expect(service.saveStore(operator, { ...closed, acceptingOrders: true })).rejects.toMatchObject({ statusCode: 503 });
      const grant = await port.cashOrders!(operator, "managed", { expectedRevision: revoked.revision, enabled: true });
      const preview = { cart: cart("managed"), surface: "orders" as const };
      const quote = await service.operatorQuote(operator, preview);
      const input = { ...preview, channel: "counter" as const, fingerprint: quote.fingerprint, idempotencyKey: randomUUID() };
      await expect(service.operatorOrder(operator, { ...input, collectedExternally: true })).rejects.toMatchObject({ code: "payment_method_unavailable" });
      const order = await service.operatorOrder(operator, input);
      expect(order.operator?.cashOnly).toBe(true);
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=true, connect_account_id=$1, connect_status='ready'", [merchant]);
      expect((await port.store(operator, "managed")).cashOrders).toBeUndefined();
      await expect(port.cashOrders!(operator, "managed", { expectedRevision: grant.revision, enabled: false })).rejects.toMatchObject({ code: "revision_conflict" });
      expect(await service.catalog("managed", alice)).toMatchObject({ acceptingCards: true, acceptingOrders: true });
      expect(await service.catalog("legacy", alice)).toMatchObject({ acceptingCards: false, acceptingOrders: false });
      await service.action(operator, order.id, { action: "prepare" });
      const ready = await service.action(operator, order.id, { action: "ready" });
      await expect(service.action(operator, order.id, { action: "complete", collection: { method: "external", expectedRevision: ready.revision } }))
        .rejects.toMatchObject({ code: "payment_method_unavailable" });
      await service.action(operator, order.id, { action: "complete", collection: { method: "cash", expectedRevision: ready.revision } });
      expect(f.stripe.paymentIntents.create).not.toHaveBeenCalled();
    } finally { await f.close(); }
  });

  it("autorizza solo la sede scelta in Produzione, conserva la pausa e chiude senza perdere ordini", async () => {
    const f = await setup(false);
    try {
      const open = (pool: Pool) => {
        const repository = withoutPayments(f.repository(pool), true);
        const service = f.runtime(pool, repository);
        const port = createRestaurantOnboarding({ pool, repository, ordering: service, stripe: undefined,
          releaseTarget: "production", superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test" }).port;
        if (!port.cashOrders) throw new Error("Comando assente");
        return { service, port, change: port.cashOrders };
      };
      const { service, port, change } = open(f.writer);
      const other = open(f.other);
      const alice = customer("alice");
      const enable = { expectedRevision: "0", enabled: true };
      const apply = () => change(operator, "managed", enable);
      await expect(apply()).rejects.toMatchObject({ code: "ordering_suspended" });
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false, connect_account_id=NULL, connect_status='not_connected'");
      await port.publish(operator, "managed", "forno", await accepted(f.writer));
      await expect(change(customer("owner"), "managed", enable)).rejects.toMatchObject({ code: "forbidden" });
      const closed = await service.catalog("managed", operator);
      await expect(service.saveStore(operator, { ...closed, acceptingOrders: true })).rejects.toMatchObject({ statusCode: 503 });
      await expect(service.quote(cart("managed"), alice)).rejects.toMatchObject({ code: "ordering_suspended" });
      const hidden = await port.siteVisibility(operator, "managed", { expectedRevision: "0", hidden: true });
      await expect(apply()).rejects.toMatchObject({ code: "ordering_suspended" });
      await port.siteVisibility(operator, "managed", { expectedRevision: hidden.revision, hidden: false });
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET billing_allowed_until=$1", [new Date(now.getTime() - 1)]);
      await expect(apply()).rejects.toMatchObject({ code: "ordering_suspended" });
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET billing_allowed_until=period_ends_at");
      const attempts = await Promise.allSettled([apply(), other.change(operator, "managed", enable)]);
      expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
      expect(attempts.find(result => result.status === "rejected")).toMatchObject({ reason: { code: "revision_conflict" } });
      const readGrant = async () => (await other.port.platform(operator, {})).restaurants.find(row => row.storeId === "managed")?.cashOrders;
      const grant = await readGrant();
      expect((await other.port.store(operator, "managed")).cashOrders).toEqual(grant);
      expect((await other.port.store(customer("owner"), "managed")).cashOrders).toBeUndefined();
      if (!grant?.enabled) throw new Error("Abilitazione non confermata");
      await expect(service.saveStore(operator, { ...closed, acceptingOrders: false })).rejects.toMatchObject({ code: "revision_conflict" });
      const current = await service.catalog("managed", customer("owner"));
      expect(current).not.toHaveProperty("cashAuthorization");
      const profile = async (store: IndividualStore, acceptingOrders: boolean) => {
        const input = { ...store, acceptingOrders };
        for (const key of ["products", "ingredients", "menu", "cashAllowed", "cashOnly"]) Reflect.deleteProperty(input, key);
        const app = buildOrderingApp({ service, authenticate: async () => customer("owner"), authorizeProxy: () => true,
          paymentsDisabled: true, allowAuthorizedCash: true });
        try {
          const response = await app.inject({ method: "PUT", url: "/v1/pilot/stores/managed/profile", payload: input,
            headers: { origin: "https://pizza.test", "x-pizzaos-origin": "https://pizza.test" } });
          expect(response.statusCode).toBe(200);
          return response.json<IndividualStore>();
        } finally { await app.close(); }
      };
      const paused = await profile(current, false);
      await expect(service.quote(cart("managed"), alice)).rejects.toMatchObject({ code: "slot_unavailable" });
      await profile(paused, true);
      expect(await readGrant()).toEqual(grant);
      expect(await other.service.catalog("legacy", alice)).toMatchObject({ acceptingCards: false, acceptingOrders: false });
      await f.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=true, connect_account_id=$1", [merchant]);
      expect(await other.service.catalog("managed", alice)).toMatchObject({ acceptingCards: false, acceptingOrders: true });
      const value = cart("managed");
      const input = { cart: value, fingerprint: (await service.quote(value, alice)).fingerprint, phone: "+390000000000" };
      for (const wallet of [undefined, "satispay"] as const) {
        await expect(service.checkout(alice, { ...input, method: "card", wallet, idempotencyKey: randomUUID() }))
          .rejects.toMatchObject({ code: "payment_method_unavailable" });
      }
      const cash = { ...input, method: "cash" as const, idempotencyKey: randomUUID() };
      const app = buildOrderingApp({ service, authenticate: async () => alice, authorizeProxy: () => true,
        paymentsDisabled: true, allowAuthorizedCash: true });
      try {
        const result = await app.inject({ method: "POST", url: "/v1/pilot/checkouts", payload: cash,
          headers: { origin: "https://pizza.test", "x-pizzaos-origin": "https://pizza.test" } });
        expect(result.json()).toMatchObject({ order: { payment: "cash_due" } });
      } finally { await app.close(); }
      const { order } = await other.service.checkout(alice, cash);
      const admin = buildOrderingApp({ service, authenticate: async () => operator, authorizeProxy: () => true,
        paymentsDisabled: true, allowAuthorizedCash: true });
      const origin = "https://admin.pizzaos.app";
      registerRestaurantOnboardingRoutes(admin, { onboarding: port, authenticate: async () => operator, adminOrigin: origin });
      const patch = (payload: Record<string, unknown>, host = origin) => admin.inject({ method: "PATCH",
        url: "/v1/pilot/restaurant-onboarding/stores/managed/cash-orders", payload, headers: { origin: host, "x-pizzaos-origin": host } });
      try {
        const disable = { enabled: false, expectedRevision: grant.revision };
        expect((await patch(disable, "https://rider.pizzaos.app")).statusCode).toBe(403);
        for (const payload of [{ enabled: false }, { ...disable, enabled: null }, { ...disable, hidden: true }]) {
          expect((await patch(payload)).statusCode).toBe(400);
        }
        expect((await patch(disable)).statusCode).toBe(200);
        expect((await readGrant())?.enabled).toBe(false);
        expect((await patch(disable)).statusCode).toBe(409);
      } finally { await admin.close(); }
      await expect(apply()).rejects.toMatchObject({ code: "revision_conflict" });
      await expect(service.checkout(alice, { ...cash, idempotencyKey: randomUUID() })).rejects.toMatchObject({ code: "ordering_suspended" });
      expect((await service.checkout(alice, cash)).order.id).toBe(order.id);
      for (const action of ["accept", "prepare", "ready", "complete"] as const) await service.action(operator, order.id, { action });
      expect((await service.checkout(alice, cash)).order.payment).toBe("cash_paid");
      expect(f.stripe.paymentIntents.create).not.toHaveBeenCalled();
    } finally { await f.close(); }
  });

  it("pubblica senza Connect, lascia sospesi gli ordini e ammette solo contanti dopo apertura", async () => {
    const fixture = await setup(false);
    try {
      const service = fixture.runtime(fixture.writer);
      const platform = createRestaurantOnboarding({
        pool: fixture.writer, stripe: fixture.stripe as unknown as Stripe, repository: fixture.repository(fixture.writer),
        ordering: service, superadminEmails: [operator.email], orderingDomain: "pizzaos.example.test"
      }).port;
      const alice = customer("alice");
      const approval = await accepted(fixture.writer);
      const publish = () => platform.publish(operator, "managed", "forno", approval);
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false, connect_account_id=NULL, connect_status='not_connected'");
      expect(await platform.store(operator, "managed")).toMatchObject({ canPublish: true });
      await expect(platform.publish(alice, "managed", "forno", approval)).rejects.toMatchObject({ code: "forbidden" });
      for (const end of [null, new Date(now.getTime() - 1)]) {
        await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET period_ends_at=$1", [end]);
        expect(await platform.store(operator, "managed")).toMatchObject({
          canPublish: false, publication: { status: "blocked", blockers: ["billing"] }
        });
        await expect(publish()).rejects.toMatchObject({ code: "revision_conflict" });
      }
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET period_ends_at=billing_allowed_until, billing_allowed_until=now()");
      await expect(publish()).rejects.toMatchObject({ code: "revision_conflict" });
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET billing_allowed_until=period_ends_at");
      await publish();
      expect(await service.catalog("managed", alice)).toMatchObject({ acceptingOrders: false, acceptingCards: false });
      const profile = await service.catalog("managed", operator);
      await service.saveStore(operator, { ...profile, acceptingOrders: true });
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET period_ends_at=$1, billing_allowed_until=$2",
        [new Date(now.getTime() - 1), new Date(now.getTime() + 7 * 86400000)]);
      await publish();
      expect(await service.catalog("managed", alice)).toMatchObject({ acceptingOrders: true, acceptingCards: false });
      const value = cart("managed");
      const input = { cart: value, fingerprint: (await service.quote(value, alice)).fingerprint, phone: "+390000000000" };
      for (const wallet of [undefined, "satispay"] as const) {
        await expect(service.checkout(alice, { ...input, method: "card", wallet, idempotencyKey: randomUUID() }))
          .rejects.toMatchObject({ code: "payment_method_unavailable" });
      }
      expect(fixture.stripe.paymentIntents.create).not.toHaveBeenCalled();
      expect((await service.checkout(alice, { ...input, method: "cash", idempotencyKey: randomUUID() })).order.payment).toBe("cash_due");
    } finally { await fixture.close(); }
  });

  it("lega la scelta Satispay alla prenotazione individuale sul conto della sede", async () => {
    const fixture = await setup();
    try {
      const service = fixture.runtime(fixture.writer);
      const alice = customer("alice");
      const value = cart("managed");
      const input: IndividualCheckout = { cart: value, method: "card", wallet: "satispay", fingerprint: (await service.quote(value, alice)).fingerprint, phone: "+390000000000", idempotencyKey: randomUUID() };
      const app = buildOrderingApp({ service, authenticate: async () => alice });
      const response = await app.inject({ method: "POST", url: "/v1/pilot/checkouts", payload: input,
        headers: { origin: "https://pizza.test", "x-pizzaos-origin": "https://pizza.test" } });
      await app.close();
      expect(response.statusCode).toBe(200);
      const result = response.json<Awaited<ReturnType<typeof service.checkout>>>();
      expect(result).toMatchObject({ order: { wallet: "satispay" }, stripeAccount: merchant });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({ payment_method_types: ["satispay"] }), expect.objectContaining({ stripeAccount: merchant }));
      const restarted = fixture.runtime(fixture.other);
      await expect(restarted.checkout(alice, { ...input, wallet: undefined })).rejects.toMatchObject({ code: "idempotency_conflict" });
      fixture.settle();
      expect((await restarted.reconcile(alice, result.order.id)).order).toMatchObject({ wallet: "satispay", payment: "paid" });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    } finally { await fixture.close(); }
  });

  it("mantiene gli ordini ammessi e blocca una nuova richiesta con preventivo già ottenuto", async () => {
    const fixture = await setup();
    try {
      const service = fixture.runtime(fixture.writer);
      const restarted = fixture.runtime(fixture.other);
      const alice = customer("alice");
      const bob = customer("bob");
      const value = cart("managed");
      const checkout = async (actor: IndividualActor, method: IndividualCheckout["method"], currentCart = value): Promise<IndividualCheckout> => {
        return { cart: currentCart, method, fingerprint: (await service.quote(currentCart, actor)).fingerprint, phone: "+390000000000", idempotencyKey: randomUUID() };
      };

      const admitted = await service.checkout(alice, await checkout(alice, "card"));
      expect(admitted).toMatchObject({ order: { status: "pending_payment" }, clientSecret: "buyer-action-secret", stripeAccount: merchant });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ stripeAccount: merchant }));

      const cardBeforeRestriction = await checkout(bob, "card");
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id='managed'");
      await expect(restarted.checkout(bob, cardBeforeRestriction)).rejects.toMatchObject({ code: "payment_method_unavailable" });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      expect(await restarted.orders(bob)).toEqual([]);
      const cash = await service.checkout(bob, await checkout(bob, "cash"));
      expect(cash.order).toMatchObject({ status: "awaiting_acceptance", payment: "cash_due" });

      const cashBeforeExpiry = await checkout(bob, "cash");
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET billing_allowed_until=$1 WHERE store_id='managed'", ["2026-12-10T08:59:59.999Z"]);
      await expect(restarted.checkout(bob, cashBeforeExpiry)).rejects.toMatchObject({ code: "ordering_suspended" });
      await expect(restarted.quote(value, bob)).rejects.toMatchObject({ code: "ordering_suspended" });
      expect((await restarted.orders(bob)).map(order => order.id)).toEqual([cash.order.id]);
      await expect(restarted.action(operator, cash.order.id, { action: "accept" })).resolves.toMatchObject({ status: "accepted" });

      fixture.settle();
      expect(await restarted.reconcile(alice, admitted.order.id)).toMatchObject({ order: { payment: "paid", status: "awaiting_acceptance" } });
      expect(fixture.stripe.paymentIntents.retrieve.mock.calls).toContainEqual(["pi_OriginalMerchant", expect.objectContaining({ stripeAccount: merchant })]);
      const legacy = cart("legacy");
      expect((await restarted.checkout(bob, await checkout(bob, "cash", legacy))).order).toMatchObject({ storeId: "legacy", payment: "cash_due" });
    } finally { await fixture.close(); }
  });

  it.each([undefined, "satispay"] as const)("riconcilia la quota sul conto originale e rifiuta nuovi addebiti dopo la restrizione (%s)", async wallet => {
    const fixture = await setup();
    try {
      const groups = fixture.groups(fixture.writer);
      const restarted = fixture.groups(fixture.other);
      const alice = { actor: customer("alice") };
      const bob = { actor: customer("bob") };
      const lines = cart("managed").lines;
      const firstGroup = await groups.create(alice, { storeId: "managed", lines, idempotencyKey: "alice-create" });
      const secondGroup = await groups.create(bob, { storeId: "managed", lines, idempotencyKey: "bob-create" });
      const pending = await groups.payShare(alice, firstGroup.id, { revision: firstGroup.revision, idempotencyKey: "alice-pay", wallet });
      expect(pending).toMatchObject({ clientSecret: "buyer-action-secret", stripeAccount: merchant });
      expect(pending.payment.wallet).toBe(wallet);
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledWith(expect.objectContaining({ payment_method_types: [wallet ?? "card"] }), expect.anything());
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ stripeAccount: merchant }));

      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_ready=false WHERE store_id='managed'");
      await expect(restarted.payShare(bob, secondGroup.id, { revision: secondGroup.revision, idempotencyKey: "bob-pay" })).rejects.toMatchObject({ code: "payment_method_unavailable" });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      fixture.settle();
      expect(await restarted.reconcileShare(alice, firstGroup.id, pending.payment.id)).toMatchObject({ payment: { id: pending.payment.id, status: "paid" } });
      expect(fixture.stripe.paymentIntents.retrieve.mock.calls).toContainEqual(["pi_OriginalMerchant", expect.objectContaining({ stripeAccount: merchant })]);
    } finally { await fixture.close(); }
  });
  it.each(["managed", "legacy"])("rifiuta un’aggiunta carta della sede %s su un nuovo conto dopo il preventivo senza riservarla o addebitarla", async storeId => {
    const fixture = await setup();
    try {
      const service = fixture.runtime(fixture.writer);
      const buyer = customer("addition-buyer");
      const value = cart(storeId);
      const initial = await service.checkout(buyer, { cart: value, method: "card", fingerprint: (await service.quote(value, buyer)).fingerprint,
        phone: "+390000000000", idempotencyKey: "initial" });
      fixture.settle();
      const paid = await service.reconcile(buyer, initial.order.id);
      expect(paid.order.payment).toBe("paid");
      expect(paid.order.stripeAccount).toBe(storeId === "managed" ? merchant : undefined);
      const quote = await service.additionQuote(buyer, paid.order.id, value.lines);
      if (storeId === "managed") await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id='acct_MerchantB' WHERE store_id='managed'");
      else await fixture.other.query(`INSERT INTO pizzaos_restaurant_onboarding
        (id,owner_id,owner_email,details,store_id,provisioned,paid_initial,billing_allowed_until,connect_account_id,connect_ready,published_at)
        SELECT 'legacy-reg','legacy-owner','legacy@example.test',details,'legacy',true,true,billing_allowed_until,'acct_MerchantB',true,published_at
        FROM pizzaos_restaurant_onboarding WHERE store_id='managed'`);
      await expect(fixture.runtime(fixture.other).additions(buyer, paid.order.id,
        { lines: value.lines, fingerprint: quote.fingerprint, idempotencyKey: "addition" })).rejects.toMatchObject({ code: "invalid_transition" });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      expect((await service.orders(buyer))[0].additions ?? []).toEqual([]);
    } finally { await fixture.close(); }
  });

  it("rifiuta un saldo carta sul nuovo conto quando una quota è già pagata e conserva il saldo contanti", async () => {
    const fixture = await setup();
    try {
      const groups = fixture.groups(fixture.writer);
      const host = { actor: customer("balance-host") };
      const guest = { actor: customer("balance-guest") };
      const lines = cart("managed").lines;
      const created = await groups.create(host, { storeId: "managed", lines, idempotencyKey: "create" });
      await groups.join(guest, created.id, { inviteToken: created.inviteToken!, lines, idempotencyKey: "join" });
      const current = await groups.read(host, created.id);
      const pending = await groups.payShare(host, created.id, { revision: current.revision, idempotencyKey: "share" });
      fixture.settle();
      const paid = await groups.reconcileShare(host, created.id, pending.payment.id);
      expect(paid.payment.status).toBe("paid");
      const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
      const quote = await groups.quote(host, created.id, { revision: paid.group.revision, fulfillment });
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id='acct_MerchantB' WHERE store_id='managed'");
      const restarted = fixture.groups(fixture.other);
      await expect(restarted.checkout(host, created.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint,
        fulfillment, phone: "+390000000000", method: "card", idempotencyKey: "balance" })).rejects.toMatchObject({ code: "invalid_transition" });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
      const retained = await restarted.read(host, created.id);
      expect(retained.payments).toContainEqual(expect.objectContaining({ id: pending.payment.id, status: "paid" }));
      const cashQuote = await restarted.quote(host, created.id, { revision: retained.revision, fulfillment });
      const result = await restarted.checkout(host, created.id, { revision: cashQuote.revision, fingerprint: cashQuote.quote.fingerprint,
        fulfillment, phone: "+390000000000", method: "cash", idempotencyKey: "cash-balance" });
      expect(result.order).toMatchObject({ payment: "cash_due", settlement: { prepaidCents: 1600, remainingCents: 1600 } });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    } finally { await fixture.close(); }
  });

  it.each([false, true])("recupera un checkout congelato senza sostituire il conto delle quote precedenti (formato precedente: %s)", async previousFormat => {
    const fixture = await setup();
    try {
      const ordering = fixture.runtime(fixture.writer);
      if (!ordering.group) throw new Error("Contratto gruppo mancante.");
      const groups = createGroupOrderingService({ repository: fixture.repository(fixture.writer), ordering,
        payments: createStripeOrderingPayments(fixture.stripe as unknown as Stripe), now: () => now });
      const host = { actor: customer("frozen-host") };
      const guest = { actor: customer("frozen-guest") };
      const lines = cart("managed").lines;
      const created = await groups.create(host, { storeId: "managed", lines, idempotencyKey: "create" });
      await groups.join(guest, created.id, { inviteToken: created.inviteToken!, lines, idempotencyKey: "join" });
      const current = await groups.read(host, created.id);
      const pending = await groups.payShare(host, created.id, { revision: current.revision, idempotencyKey: "share" });
      fixture.settle();
      const paid = await groups.reconcileShare(host, created.id, pending.payment.id);
      const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
      const quote = await groups.quote(host, created.id, { revision: paid.group.revision, fulfillment });
      vi.spyOn(ordering.group, "checkout").mockRejectedValueOnce(new Error("Risposta incerta prima della riserva"));
      await expect(groups.checkout(host, created.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint,
        fulfillment, phone: "+390000000000", method: "card", idempotencyKey: "balance" })).rejects.toThrow("Risposta incerta");
      expect((await groups.read(host, created.id)).checkoutPending).toBe(true);
      if (previousFormat) await fixture.repository(fixture.writer).transact(state => {
        const record = (state as OrderingState & { groups: Record<string, { frozen?: { pricing: GroupCanonicalContext } }> }).groups[created.id];
        if (!record.frozen) throw new Error("Checkout congelato mancante.");
        delete record.frozen.pricing.prepaidStripeAccounts;
      }, { kind: "group", operation: "checkout", groupId: created.id });
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id='acct_MerchantB' WHERE store_id='managed'");
      await expect(fixture.groups(fixture.other).recover(host, created.id)).rejects.toMatchObject({ code: "invalid_transition" });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    } finally { await fixture.close(); }
  });

  it("recupera l’aggiunta già ammessa sul conto originale dopo il cambio del conto canonico", async () => {
    const fixture = await setup();
    try {
      const service = fixture.runtime(fixture.writer);
      const buyer = customer("addition-retry");
      const value = cart("managed");
      const initial = await service.checkout(buyer, { cart: value, method: "card", fingerprint: (await service.quote(value, buyer)).fingerprint,
        phone: "+390000000000", idempotencyKey: "initial" });
      fixture.settle();
      await service.reconcile(buyer, initial.order.id);
      const quote = await service.additionQuote(buyer, initial.order.id, value.lines);
      const input = { lines: value.lines, fingerprint: quote.fingerprint, idempotencyKey: "addition" };
      const pendingIntent = { id: "pi_Addition", status: "requires_action", client_secret: "addition-secret" };
      fixture.stripe.paymentIntents.create.mockResolvedValueOnce(pendingIntent);
      const pending = await service.additions(buyer, initial.order.id, input);
      expect(pending).toMatchObject({ stripeAccount: merchant, clientSecret: "addition-secret" });
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id='acct_MerchantB' WHERE store_id='managed'");
      fixture.stripe.paymentIntents.retrieve.mockResolvedValueOnce(pendingIntent);
      const recovered = await fixture.runtime(fixture.other).additions(buyer, initial.order.id, input);
      expect(recovered).toMatchObject({ stripeAccount: merchant, clientSecret: "addition-secret" });
      expect(recovered.order.additions).toEqual(pending.order.additions);
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(2);
      expect(fixture.stripe.paymentIntents.retrieve.mock.lastCall).toEqual(["pi_Addition", expect.objectContaining({ stripeAccount: merchant })]);
    } finally { await fixture.close(); }
  });

  it("recupera il saldo già committato prima della risposta persa sul conto originario", async () => {
    const fixture = await setup();
    try {
      const ordering = fixture.runtime(fixture.writer);
      if (!ordering.group) throw new Error("Contratto gruppo mancante.");
      const groups = createGroupOrderingService({ repository: fixture.repository(fixture.writer), ordering,
        payments: createStripeOrderingPayments(fixture.stripe as unknown as Stripe), now: () => now });
      const host = { actor: customer("committed-host") };
      const guest = { actor: customer("committed-guest") };
      const lines = cart("managed").lines;
      const created = await groups.create(host, { storeId: "managed", lines, idempotencyKey: "create" });
      await groups.join(guest, created.id, { inviteToken: created.inviteToken!, lines, idempotencyKey: "join" });
      const current = await groups.read(host, created.id);
      const pending = await groups.payShare(host, created.id, { revision: current.revision, idempotencyKey: "share" });
      fixture.settle();
      const paid = await groups.reconcileShare(host, created.id, pending.payment.id);
      const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
      const quote = await groups.quote(host, created.id, { revision: paid.group.revision, fulfillment });
      const checkout = ordering.group.checkout.bind(ordering.group);
      let committedOrderId: string | undefined;
      vi.spyOn(ordering.group, "checkout").mockImplementationOnce(async (...args) => {
        const committed = await checkout(...args);
        committedOrderId = committed.order.id;
        throw new Error("Risposta persa dopo il commit");
      });
      fixture.stripe.paymentIntents.create.mockResolvedValueOnce({ id: "pi_GroupBalance", status: "succeeded", client_secret: "unused" });
      await expect(groups.checkout(host, created.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint,
        fulfillment, phone: "+390000000000", method: "card", idempotencyKey: "balance" })).rejects.toThrow("Risposta persa");
      expect(committedOrderId).toBeDefined();
      await fixture.other.query("UPDATE pizzaos_restaurant_onboarding SET connect_account_id='acct_MerchantB' WHERE store_id='managed'");
      const recovered = await fixture.groups(fixture.other).recover(host, created.id);
      expect(recovered.order).toMatchObject({ id: committedOrderId, stripeAccount: merchant, providerIntentId: `${merchant}:pi_GroupBalance`,
        payment: "paid", settlement: { prepaidCents: 1600, remainingCents: 1600 } });
      expect(fixture.stripe.paymentIntents.create).toHaveBeenCalledTimes(2);
      expect(fixture.stripe.paymentIntents.create).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ stripeAccount: merchant }));
    } finally { await fixture.close(); }
  });

});
