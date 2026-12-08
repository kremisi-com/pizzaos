// @vitest-environment node
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { Pool } from "pg";
import Stripe from "stripe";
import { afterAll, expect, it, vi } from "vitest";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { databaseSchemaSql } from "./database-schema/schema";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createOrderingService } from "./ordering-service";
import { recoverInvoiceIssueDates } from "./restaurant-onboarding/recover-invoice-issue-dates";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";
import type { OrderingPayments } from "./ordering-contract";

const database = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
  throw new Error("Test consentiti solo sul database locale pizzaos_individual_test.");
}
const admin = new Pool({ connectionString: database, connectionTimeoutMillis: 2500 });
const cleanup: (() => Promise<void>)[] = [];
afterAll(async () => {
  try { for (const close of cleanup.reverse()) await close(); }
  finally { await admin.end(); }
});

it("riprende il canone, crea una sola sede dal pagamento, collega Stripe e riconcilia rinnovi e accessi", async () => {
  const schema = `restaurant_lifecycle_${randomUUID().replaceAll("-", "")}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
  cleanup.push(async () => { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); });
  await pool.query(await databaseSchemaSql());
  await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [{ stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 }]);
  const preview = await convertOrderingStorage(pool, { apply: false, environment: "test" });
  await convertOrderingStorage(pool, { apply: true, environment: "test", expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: preview.sourceHash, writersStopped: true });

  const adminOrigin = "https://admin.example.test";
  const superadmin = { id: "super", email: "super@example.test", name: "Super admin" };
  const owner = { id: "owner", email: "owner@example.test", name: "Titolare" };
  const collaborator = { id: "collaborator", email: "collaborator@example.test", name: "Collaboratore" };
  const now = Math.floor(Date.now() / 1000);
  const subscription = {
    object: "subscription", id: "sub_fixture", status: "active", customer: "cus_fixture", metadata: { pizzaosRegistration: "" },
    latest_invoice: "in_first", current_period_end: now + 30 * 86400, cancel_at_period_end: false,
    items: { data: [{ price: { id: "price_grow" }, quantity: 1 }] }
  };
  const firstInvoice = {
    object: "invoice", id: "in_first", subscription: subscription.id, customer: subscription.customer, livemode: false,
    status: "paid", currency: "eur", billing_reason: "subscription_create",
    amount_paid: 9900, amount_remaining: 0, number: "FIRST", total: 9900, created: now - 86400,
    effective_at: now - 3600, status_transitions: { paid_at: now, finalized_at: now - 7200 },
    hosted_invoice_url: "https://invoice.stripe.com/first",
    subscription_details: { metadata: subscription.metadata }
  };
  const renewalInvoice = {
    ...firstInvoice, id: "in_renewal", status: "open", billing_reason: "subscription_cycle", amount_paid: 0, amount_remaining: 9900,
    number: "SECOND", effective_at: null, status_transitions: { paid_at: 0, finalized_at: now - 60 }
  };
  const draftInvoice = {
    ...renewalInvoice, id: "in_draft", status: "draft", number: null,
    status_transitions: { paid_at: null, finalized_at: null }
  };
  let checkoutCreates = 0;
  let customerCreates = 0;
  let completed = false;
  let allowCard = false;
  let loseRenewalResponse = false;
  let accountLinkCreates = 0;
  const account = () => ({
    object: "account", id: "acct_fixture", charges_enabled: allowCard, payouts_enabled: allowCard,
    capabilities: { card_payments: allowCard ? "active" : "pending" }, details_submitted: true,
    requirements: { currently_due: [], pending_verification: allowCard ? [] : ["company.tax_id"] }
  });
  const checkout = () => ({ object: "checkout.session", id: "cs_fixture", url: "https://checkout.stripe.com/fixture", status: completed ? "complete" : "open" });
  const fake = Fastify();
  fake.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, value, done) => done(null, new URLSearchParams(String(value))));
  fake.get("/v1/prices/price_grow", async () => ({ id: "price_grow", active: true, currency: "eur", unit_amount: 9900,
    type: "recurring", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } }));
  fake.post("/v1/customers", async () => { customerCreates++; return { id: "cus_fixture" }; });
  fake.get("/v1/checkout/sessions", async () => ({ data: checkoutCreates ? [checkout()] : [] }));
  fake.post("/v1/checkout/sessions", async request => {
    checkoutCreates++;
    expect(request.body).toBeInstanceOf(URLSearchParams);
    if (!(request.body instanceof URLSearchParams)) throw new Error("Checkout inatteso.");
    subscription.metadata.pizzaosRegistration = request.body.get("client_reference_id") ?? "";
    expect(request.body.get("subscription_data[metadata][pizzaosRegistration]")).toBe(subscription.metadata.pizzaosRegistration);
    return checkout();
  });
  fake.get("/v1/subscriptions/sub_fixture", async () => subscription);
  fake.post("/v1/subscriptions/sub_fixture", async (request, reply) => {
    if (!(request.body instanceof URLSearchParams)) throw new Error("Disdetta inattesa.");
    subscription.cancel_at_period_end = request.body.get("cancel_at_period_end") === "true";
    if (loseRenewalResponse) return reply.code(500).send({ error: { type: "api_error", message: "Risposta simulata persa" } });
    return subscription;
  });
  fake.get("/v1/invoices/in_first", async () => firstInvoice);
  fake.get("/v1/invoices/in_renewal", async () => renewalInvoice);
  fake.get("/v1/invoices/in_draft", async () => draftInvoice);
  fake.post("/v1/accounts", async () => account());
  fake.get("/v1/accounts/acct_fixture", async () => account());
  fake.post("/v1/account_links", async () => { accountLinkCreates++; return { url: "https://connect.stripe.com/setup/fixture" }; });
  fake.post("/v1/billing_portal/sessions", async () => ({ url: "https://billing.stripe.com/fixture" }));
  const stripeBase = new URL(await fake.listen({ host: "127.0.0.1", port: 0 }));
  cleanup.push(() => fake.close());
  const stripe = new Stripe("sk_test_fixture", { host: stripeBase.hostname, port: Number(stripeBase.port), protocol: "http", maxNetworkRetries: 0 });

  const repository = createOrderingRuntimeRepository(pool, { admit: async () => ({ runId: "run_fixture" }) });
  const unused = async (): Promise<never> => { throw new Error("Pagamento di ordine inatteso."); };
  const payments: OrderingPayments = { create: unused, read: unused, cancel: unused, refund: unused, readRefund: unused };
  const ordering = createOrderingService({ repository, payments, superadminEmails: [superadmin.email] });
  const onboarding = createRestaurantOnboarding({ pool, stripe, repository, ordering, superadminEmails: [superadmin.email],
    orderingDomain: "example.test", configuration: { adminOrigin, priceId: "price_grow", connectClientId: "ca_fixture",
      connectWebhookSecret: "whsec_fixture", portalConfigurationId: "bpc_fixture" } });
  const { port } = onboarding;
  function stripeEvent(type: string, object: object, created = now, connected = false) {
    const payload = JSON.stringify({ id: randomUUID(), object: "event", type, data: { object }, created, livemode: false,
      ...(connected ? { account: "acct_fixture" } : {}) });
    const secret = "whsec_fixture";
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
    return stripe.webhooks.constructEvent(payload, signature, secret);
  }

  const details = { firstName: "Ada", lastName: "Rossi", restaurantName: "La pizzeria", phone: "+39 02123456", address: "Via Roma 1, Milano" };
  const registrations = await Promise.all([port.saveRegistration(owner, details), port.saveRegistration(owner, details)]);
  expect(registrations[0]).toEqual(registrations[1]);
  await expect(port.saveRegistration(owner, { ...details, restaurantName: "Dati concorrenti" })).rejects.toMatchObject({ code: "revision_conflict" });
  const urls = await Promise.all([port.checkout(owner), port.checkout(owner)]);
  expect(urls).toEqual([{ url: "https://checkout.stripe.com/fixture" }, { url: "https://checkout.stripe.com/fixture" }]);
  expect([checkoutCreates, customerCreates]).toEqual([1, 1]);
  expect((await port.registration(owner)).registration).toMatchObject({ stage: "payment_pending", storeId: null });
  expect((await port.platform(superadmin, {})).restaurants).toEqual([
    expect.objectContaining({ storeId: null, publication: { status: "blocked", blockers: ["first_payment"] } })
  ]);
  expect((await ordering.session(owner)).storeIds).toEqual([]);
  completed = true;
  const firstPaid = stripeEvent("invoice.paid", firstInvoice);
  await Promise.all([onboarding.billingWebhook(firstPaid), onboarding.billingWebhook(firstPaid)]);
  const storeId = (await port.registration(owner)).registration?.storeId;
  expect(storeId).toBeTruthy();
  if (!storeId) throw new Error("Sede non creata.");
  expect((await ordering.session(owner)).storeIds).toEqual([storeId]);
  expect(await port.store(owner, storeId)).toMatchObject({ billingStatus: "active", connectStatus: "not_connected", invoices: [{ id: "in_first" }] });
  expect(await port.store(owner, storeId)).not.toHaveProperty("publication");
  expect(await port.store(superadmin, storeId)).toMatchObject({
    publication: { status: "blocked", blockers: ["stripe", "address", "menu"] },
    invoices: [{ id: "in_first", issuedAt: new Date((now - 3600) * 1000).toISOString() }]
  });
  await onboarding.billingWebhook(stripeEvent("invoice.updated", draftInvoice));
  expect(await port.store(superadmin, storeId)).toMatchObject({
    invoices: expect.arrayContaining([expect.objectContaining({ id: "in_draft", status: "draft", issuedAt: null })])
  });
  await expect(port.store(collaborator, storeId)).rejects.toMatchObject({ code: "forbidden" });
  await ordering.invite(superadmin, storeId, collaborator.email);
  expect(await port.store(collaborator, storeId)).toMatchObject({ canManage: false, invoices: [], email: null });
  await expect(port.portal(collaborator, storeId)).rejects.toMatchObject({ code: "forbidden" });
  await expect(port.portal(owner, storeId)).resolves.toEqual({ url: "https://billing.stripe.com/fixture" });
  await expect(port.publish(superadmin, storeId, "la-pizzeria")).rejects.toMatchObject({ code: "revision_conflict" });
  await expect(port.connect(collaborator, storeId, "new")).rejects.toMatchObject({ code: "forbidden" });

  await expect(port.connect(owner, storeId, "new")).resolves.toEqual({ url: "https://connect.stripe.com/setup/fixture" });
  await port.connect(owner, storeId, "new");
  expect(accountLinkCreates).toBe(2);
  const authorization = new URL((await port.connect(owner, storeId, "existing")).url);
  expect(authorization.searchParams.get("client_id")).toBe("ca_fixture");
  const state = authorization.searchParams.get("state");
  if (!state) throw new Error("OAuth non avviato.");
  const exchange = vi.spyOn(stripe.oauth, "token").mockResolvedValue({
    livemode: false, stripe_user_id: "acct_fixture", scope: "read_write"
  });
  await expect(onboarding.callback(collaborator, state, "ac_fixture")).rejects.toMatchObject({ code: "forbidden" });
  await expect(onboarding.callback(owner, state, "ac_fixture")).resolves.toBe(`/operazioni/integrazioni?sede=${storeId}`);
  await expect(onboarding.callback(owner, state, "ac_fixture")).rejects.toMatchObject({ code: "forbidden" });
  expect(exchange).toHaveBeenCalledTimes(1);
  expect((await port.store(owner, storeId)).connectStatus).toBe("verifying");
  allowCard = true;
  await onboarding.connectWebhook(stripeEvent("account.updated", account(), now, true));
  expect((await port.store(owner, storeId)).connectStatus).toBe("ready");
  allowCard = false;
  await onboarding.connectWebhook(stripeEvent("account.updated", account(), now, true));
  expect((await port.store(owner, storeId)).connectStatus).toBe("restricted");
  await expect(port.renewal(superadmin, storeId, { expected: true, enabled: false })).resolves.toMatchObject({ billingStatus: "ending", renews: false });
  await expect(port.renewal(superadmin, storeId, { expected: true, enabled: false })).rejects.toMatchObject({ code: "revision_conflict" });
  loseRenewalResponse = true;
  await expect(port.renewal(superadmin, storeId, { expected: false, enabled: true })).resolves.toMatchObject({ billingStatus: "active", renews: true });

  subscription.latest_invoice = renewalInvoice.id;
  subscription.status = "past_due";
  await onboarding.billingWebhook(stripeEvent("invoice.payment_failed", renewalInvoice, now - 60));
  await onboarding.billingWebhook(stripeEvent("invoice.payment_failed", renewalInvoice, now - 20));
  expect(await port.store(owner, storeId)).toMatchObject({ billingStatus: "grace", graceEndsAt: new Date((now - 60 + 7 * 86400) * 1000).toISOString() });
  expect(await port.store(superadmin, storeId)).toMatchObject({
    publication: { status: "blocked", blockers: ["billing", "stripe", "address", "menu"] },
    invoices: expect.arrayContaining([
      expect.objectContaining({ id: "in_renewal", issuedAt: new Date((now - 60) * 1000).toISOString() })
    ])
  });
  renewalInvoice.status = "paid";
  renewalInvoice.amount_paid = 9900;
  renewalInvoice.amount_remaining = 0;
  renewalInvoice.status_transitions.paid_at = now;
  subscription.status = "active";
  await onboarding.billingWebhook(stripeEvent("invoice.paid", renewalInvoice));
  await onboarding.billingWebhook(stripeEvent("invoice.payment_failed", renewalInvoice, now - 30));
  expect(await port.store(owner, storeId)).toMatchObject({ billingStatus: "active", graceEndsAt: null });
  expect(await port.platform(superadmin, {})).toMatchObject({ collectedCents: 19800, outstandingCents: 0 });

  await pool.query("UPDATE pizzaos_restaurant_invoices SET document = document - 'issuedAt' WHERE id IN ('in_first', 'in_renewal')");
  expect(await port.store(superadmin, storeId)).toMatchObject({
    invoices: expect.arrayContaining([expect.objectContaining({ id: "in_first", issuedAt: null })])
  });
  const concurrentDate = new Date((now - 50) * 1000).toISOString();
  const recover = vi.fn(async (id: string) => {
    const invoice = await stripe.invoices.retrieve(id);
    if (id === firstInvoice.id) {
      await pool.query("UPDATE pizzaos_restaurant_invoices SET document = document || $2::jsonb WHERE id = $1", [
        id, JSON.stringify({ number: "FIRST-UPDATED", totalCents: 10900 })
      ]);
    } else {
      await pool.query("UPDATE pizzaos_restaurant_invoices SET document = document || $2::jsonb WHERE id = $1", [
        id, JSON.stringify({ issuedAt: concurrentDate })
      ]);
    }
    return invoice;
  });
  await expect(recoverInvoiceIssueDates(pool, recover)).resolves.toMatchObject({ updated: 1, concurrent: 1, failed: 0 });
  expect(await port.store(superadmin, storeId)).toMatchObject({
    invoices: expect.arrayContaining([
      expect.objectContaining({ id: "in_first", issuedAt: new Date((now - 3600) * 1000).toISOString(), number: "FIRST-UPDATED", totalCents: 10900 }),
      expect.objectContaining({ id: "in_renewal", issuedAt: concurrentDate })
    ])
  });
  recover.mockClear();
  await expect(recoverInvoiceIssueDates(pool, recover)).resolves.toMatchObject({ updated: 0, concurrent: 0, failed: 0 });
  expect(recover).not.toHaveBeenCalled();
}, 20000);
