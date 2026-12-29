// @vitest-environment node
import type { RestaurantBillingProfile } from "@pizzaos/domain";
import { randomUUID } from "node:crypto";
import Fastify, { type FastifyRequest } from "fastify";
import { Pool } from "pg";
import Stripe from "stripe";
import { afterAll, expect, it, vi } from "vitest";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import { databaseSchemaSql } from "./database-schema/schema";
import { buildOrderingApp } from "./http-app";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createOrderingService } from "./ordering-service";
import { recoverInvoiceIssueDates } from "./restaurant-onboarding/recover-invoice-issue-dates";
import { registerRestaurantOnboardingRoutes } from "./restaurant-onboarding/http";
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
  const foreignOwner = { id: "foreign", email: "foreign@example.test", name: "Altro titolare" };
  const now = Math.floor(Date.now() / 1000);
  const subscription = {
    object: "subscription", id: "sub_fixture", status: "active", customer: "cus_fixture", livemode: false, metadata: { pizzaosRegistration: "" },
    latest_invoice: "in_first", current_period_end: now + 30 * 86400, cancel_at_period_end: false, default_payment_method: null as string | null,
    items: { data: [{ price: { id: "price_grow" }, quantity: 1 }] }
  };
  const firstInvoice = {
    object: "invoice", id: "in_first", subscription: subscription.id, customer: subscription.customer, livemode: false,
    status: "paid", currency: "eur", billing_reason: "subscription_create",
    amount_paid: 9900, amount_remaining: 0, number: "FIRST", total: 9900, created: now - 86400,
    effective_at: now - 3600, status_transitions: { paid_at: now, finalized_at: now - 7200 },
    hosted_invoice_url: "https://invoice.stripe.com/first",
    invoice_pdf: "https://pay.stripe.com/invoice/test/first/pdf",
    due_date: null,
    customer_name: "Pizzeria all’emissione", customer_email: "original@example.test",
    payment_intent: null as string | null,
    subscription_details: { metadata: subscription.metadata }
  };
  const renewalInvoice = {
    ...firstInvoice, id: "in_renewal", status: "open", billing_reason: "subscription_cycle", amount_paid: 0, amount_remaining: 9900,
    number: "SECOND", effective_at: null, status_transitions: { paid_at: 0, finalized_at: now - 60 },
    invoice_pdf: "https://pay.stripe.com/invoice/test/second/pdf",
    payment_intent: "pi_renewal"
  };
  const draftInvoice = {
    ...renewalInvoice, id: "in_draft", status: "draft", number: null,
    status_transitions: { paid_at: null, finalized_at: null }, invoice_pdf: null
  };
  const expiredInvoice = { ...renewalInvoice, id: "in_expired", number: "EXPIRED", payment_intent: null,
    status_transitions: { paid_at: 0, finalized_at: now - 60 } };
  const foreignInvoice = { ...firstInvoice, id: "in_foreign", customer: "cus_foreign" };
  const savedCard = { id: "pm_saved", type: "card", livemode: false, customer: "cus_fixture", card: { brand: "visa", last4: "4242", exp_month: 8, exp_year: 2030 } };
  const newCard = { id: "pm_new", type: "card", livemode: false, customer: "cus_fixture", card: { brand: "mastercard", last4: "4444", exp_month: 9, exp_year: 2031 } };
  const customer = {
    object: "customer", id: "cus_fixture", livemode: false, name: "Pizzeria iniziale", email: "original@example.test",
    address: { line1: "Via Roma 1", line2: "Scala A", city: "Milano", state: "MI", postal_code: "20121", country: "IT" },
    invoice_settings: { default_payment_method: savedCard.id }
  };
  const taxIds = [{ id: "txi_old", type: "eu_vat", value: "IT11111111111" }, { id: "txi_other", type: "us_ein", value: "12-3456789" }];
  const taxIdIdempotency = new Map<string, { id: string; type: string; value: string }>();
  const setupIntent = { id: "seti_billing", object: "setup_intent", customer: customer.id, livemode: false, usage: "off_session",
    client_secret: "seti_billing_secret_fixture", payment_method: newCard.id, status: "requires_action", metadata: {} };
  const paymentIntent = { id: renewalInvoice.payment_intent, object: "payment_intent", customer: customer.id, invoice: renewalInvoice.id,
    client_secret: "pi_renewal_secret_fixture", payment_method: null as string | null, amount: 9900, currency: "eur",
    status: "requires_payment_method", livemode: false, confirmation_method: "automatic", payment_method_types: ["card"] };
  let loseProfileResponse = false;
  let loseVatResponse = false;
  let profileUpdates = 0;
  let subscriptionUpdates = 0;
  let checkoutCreates = 0;
  let customerCreates = 0;
  let completed = false;
  let allowCard = false;
  let loseRenewalResponse = false;
  let accountLinkCreates = 0;
  const account = () => ({
    object: "account", type: "standard", id: "acct_fixture", charges_enabled: allowCard, payouts_enabled: allowCard,
    capabilities: { card_payments: allowCard ? "active" : "pending" }, details_submitted: true,
    requirements: { currently_due: [], pending_verification: allowCard ? [] : ["company.tax_id"] }
  });
  const checkout = () => ({ object: "checkout.session", id: "cs_fixture", livemode: false, url: "https://checkout.stripe.com/fixture", status: completed ? "complete" : "open" });
  let trialCheckoutId = "";
  let trialCents = 4900;
  let trialSessions = 0;
  const trialInvoice = () => ({ ...firstInvoice, id: "in_trial", total: trialCents, amount_paid: trialCents,
    customer: "cus_trial", subscription: "sub_trial",
    subscription_details: { metadata: { pizzaosRegistration: trialCheckoutId } } });
  const trialSession = () => ({ ...checkout(), status: "open", id: "cs_trial", url: "https://checkout.stripe.com/trial" });
  const fake = Fastify();
  fake.get("/v1/subscriptions/sub_trial", async () => ({
    ...subscription, id: "sub_trial", customer: "cus_trial", metadata: { pizzaosRegistration: trialCheckoutId },
    current_period_end: now + 30 * 86400, status: "active", cancel_at_period_end: false, latest_invoice: "in_trial",
    items: { data: [{ quantity: 1, price: { id: "price_trial", currency: "eur", unit_amount: trialCents,
      recurring: { interval: "month", interval_count: 1 } } }] }
  }));
  fake.get("/v1/invoices/in_trial", async () => trialInvoice());
  fake.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, value, done) => done(null, new URLSearchParams(String(value))));
  fake.get("/v1/prices/price_grow", async () => trialCheckoutId ? { active: false } : ({ id: "price_grow", livemode: false, active: true, currency: "eur", unit_amount: 9900,
    type: "recurring", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" } }));
  fake.post("/v1/customers", async () => { customerCreates++; return { id: trialCheckoutId ? "cus_trial" : "cus_fixture", livemode: false }; });
  fake.get("/v1/customers/cus_fixture", async () => customer);
  fake.post("/v1/customers/cus_fixture", async (request, reply) => {
    if (!(request.body instanceof URLSearchParams)) throw new Error("Aggiornamento cliente inatteso.");
    const form = request.body;
    for (const key of ["name", "email"] as const) {
      if (form.has(key)) customer[key] = form.get(key) ?? "";
    }
    for (const key of ["line1", "line2", "city", "state", "postal_code", "country"] as const) {
      if (form.has(`address[${key}]`)) customer.address[key] = form.get(`address[${key}]`) ?? "";
    }
    const defaultCard = form.get("invoice_settings[default_payment_method]");
    if (defaultCard) customer.invoice_settings.default_payment_method = defaultCard;
    profileUpdates++;
    if (loseProfileResponse) {
      loseProfileResponse = false;
      return reply.code(500).send({ error: { type: "api_error", message: "Risposta simulata persa" } });
    }
    return customer;
  });
  fake.get("/v1/customers/cus_fixture/tax_ids", async () => ({ object: "list", data: taxIds, has_more: false }));
  fake.post("/v1/customers/cus_fixture/tax_ids", async (request, reply) => {
    if (!(request.body instanceof URLSearchParams)) throw new Error("Identificativo fiscale inatteso.");
    const key = request.headers["idempotency-key"];
    const replay = typeof key === "string" ? taxIdIdempotency.get(key) : undefined;
    if (replay) return replay;
    const taxId = { id: `txi_${randomUUID()}`, type: request.body.get("type") ?? "", value: request.body.get("value") ?? "" };
    taxIds.push(taxId);
    if (typeof key === "string") taxIdIdempotency.set(key, taxId);
    if (loseVatResponse) {
      loseVatResponse = false;
      return reply.code(500).send({ error: { type: "api_error", message: "Risposta simulata persa" } });
    }
    return taxId;
  });
  fake.delete<{ Params: { id: string } }>("/v1/customers/cus_fixture/tax_ids/:id", async request => {
    const index = taxIds.findIndex(taxId => taxId.id === request.params.id);
    if (index >= 0) taxIds.splice(index, 1);
    return { id: request.params.id, deleted: true };
  });
  fake.post("/v1/setup_intents", async request => {
    if (!(request.body instanceof URLSearchParams)) throw new Error("Verifica carta inattesa.");
    setupIntent.metadata = Object.fromEntries([...request.body].flatMap(([key, value]) => {
      const field = /^metadata\[([^\]]+)\]$/.exec(key)?.[1];
      return field ? [[field, value]] : [];
    }));
    return setupIntent;
  });
  fake.get("/v1/setup_intents/seti_billing", async () => setupIntent);
  fake.get("/v1/payment_methods/pm_saved", async () => savedCard);
  fake.get("/v1/payment_methods/pm_new", async () => newCard);
  fake.get("/v1/payment_intents/pi_renewal", async () => paymentIntent);
  fake.get("/v1/checkout/sessions", async () => ({ data: trialCheckoutId
    ? trialSessions ? [trialSession()] : [] : checkoutCreates ? [checkout()] : [] }));
  fake.post("/v1/checkout/sessions", async request => {
    checkoutCreates++;
    expect(request.body).toBeInstanceOf(URLSearchParams);
    if (!(request.body instanceof URLSearchParams)) throw new Error("Checkout inatteso.");
    if (trialCheckoutId) {
      expect(request.body.get("line_items[0][price_data][unit_amount]")).toBe("4900");
      expect(request.body.get("client_reference_id")).toBe(trialCheckoutId);
      trialSessions++;
      return trialSession();
    }
    subscription.metadata.pizzaosRegistration = request.body.get("client_reference_id") ?? "";
    expect(request.body.get("subscription_data[metadata][pizzaosRegistration]")).toBe(subscription.metadata.pizzaosRegistration);
    return checkout();
  });
  fake.get("/v1/subscriptions/sub_fixture", async () => subscription);
  fake.post("/v1/subscriptions/sub_fixture", async (request, reply) => {
    if (!(request.body instanceof URLSearchParams)) throw new Error("Disdetta inattesa.");
    if (request.body.has("cancel_at_period_end")) {
      subscriptionUpdates++;
      subscription.cancel_at_period_end = request.body.get("cancel_at_period_end") === "true";
    }
    if (request.body.has("default_payment_method")) subscription.default_payment_method = request.body.get("default_payment_method");
    if (loseRenewalResponse) return reply.code(500).send({ error: { type: "api_error", message: "Risposta simulata persa" } });
    return subscription;
  });
  fake.get("/v1/invoices/in_first", async () => firstInvoice);
  fake.get("/v1/invoices/in_renewal", async request => {
    const search = new URL(request.url, "http://localhost").searchParams;
    return search.getAll("expand[]").some(value => value.startsWith("payment_intent"))
      ? { ...renewalInvoice, payment_intent: paymentIntent } : renewalInvoice;
  });
  fake.get("/v1/invoices/in_draft", async () => draftInvoice);
  fake.get("/v1/invoices/in_expired", async () => expiredInvoice);
  fake.get("/v1/invoices/in_foreign", async () => foreignInvoice);
  const creates: string[] = [];
  const capabilities: string[] = [];
  let rejectCreate = true;
  let uncertain = true;
  fake.post("/v1/accounts", async (request, reply) => {
    expect(request.body).toBeInstanceOf(URLSearchParams);
    const form = new URLSearchParams(String(request.body));
    expect(form.get("capabilities[card_payments][requested]")).toBe("true");
    expect(form.get("capabilities[transfers][requested]")).toBe("true");
    if (rejectCreate) return reply.status(400).send({ error: { type: "invalid_request_error", message: "Invalid" } });
    creates.push(String(request.headers["idempotency-key"]));
    if (uncertain) return reply.status(500).send({ error: { type: "api_error", message: "Uncertain" } });
    return account();
  });
  fake.post("/v1/accounts/acct_fixture/capabilities/satispay_payments", async (request, reply) => {
    capabilities.push(String(request.body));
    return reply.status(400).send({ error: { type: "invalid_request_error", message: "Unavailable" } });
  });

  fake.get("/v1/accounts/acct_other", async () => ({ ...account(), id: "acct_other" }));
  fake.get("/v1/accounts/acct_fixture", async () => account());
  fake.post("/v1/account_links", async (_request, reply) => {
    if (++accountLinkCreates === 1) return reply.status(400).send({ error: { type: "invalid_request_error", message: "Link" } });
    return { url: "https://connect.stripe.com/setup/fixture" };
  });
  const stripeBase = new URL(await fake.listen({ host: "127.0.0.1", port: 0 }));
  cleanup.push(() => fake.close());
  const stripe = new Stripe("sk_test_fixture", { host: stripeBase.hostname, port: Number(stripeBase.port), protocol: "http", maxNetworkRetries: 0 });

  const repository = createOrderingRuntimeRepository(pool, { admit: async () => ({ runId: "run_fixture" }) });
  const unused = async (): Promise<never> => { throw new Error("Pagamento di ordine inatteso."); };
  const payments: OrderingPayments = { create: unused, read: unused, cancel: unused, refund: unused, readRefund: unused };
  const ordering = createOrderingService({ repository, payments, superadminEmails: [superadmin.email] });
  const send = vi.fn(async () => {});
  const allowRecipient = vi.fn(async (address: string) => address === owner.email);
  const onboarding = createRestaurantOnboarding({ pool, stripe, repository, ordering, superadminEmails: [superadmin.email],
    email: { sender: { send }, from: "PizzaOS <admin@example.test>", allowRecipient },
    orderingDomain: "example.test", configuration: { adminOrigin, priceId: "price_grow", connectClientId: "ca_fixture",
      environment: "test", connectWebhookSecret: "whsec_fixture" } });
  const { port } = onboarding;
  const report = {
    revision: "1234abcd", summary: "Prova interna", objectives: ["Verifica"], tasks: [],
    agents: ["coordinator", "product", "tech", "qa", "security", "operations", "payments", "business", "marketing"]
      .map(id => ({ id, name: id, mission: id, assessment: id }))
  };
  await pool.query("INSERT INTO pizzaos_agent_reports VALUES (now(), $1)", [report]);
  await expect(port.agentReports(superadmin)).rejects.toMatchObject({ code: "forbidden" });
  await pool.query("INSERT INTO pizzaos_agent_reader(user_id,email) VALUES ($1,$2)", [superadmin.id, superadmin.email]);
  await expect(port.agentReports({ ...superadmin, id: "other" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(port.agentReports({ ...superadmin, email: owner.email })).rejects.toMatchObject({ code: "forbidden" });
  await expect(port.agentReports(superadmin)).resolves.toMatchObject([report]);
  await pool.query("UPDATE pizzaos_agent_reader SET user_id=$1,email=$2", [owner.id, owner.email]);
  await expect(port.agentReports(owner)).rejects.toMatchObject({ code: "forbidden" });
  await expect(port.agentReports(superadmin)).rejects.toMatchObject({ code: "forbidden" });
  const authenticate = async (request: FastifyRequest) =>
    [owner, collaborator, foreignOwner, superadmin].find(actor => actor.id === request.headers["x-test-actor"]) ?? null;
  const app = buildOrderingApp({ service: ordering, authenticate, authorizeProxy: () => true });
  registerRestaurantOnboardingRoutes(app, { authenticate, onboarding: port });
  cleanup.push(() => app.close());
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
  const storePath = `/v1/pilot/restaurant-onboarding/stores/${storeId}`;
  const inject = (actor: { id: string } | null, method: "GET" | "PATCH" | "POST", path: string, payload?: object) =>
    app.inject({ method, url: storePath + path, headers: { origin: adminOrigin, "x-pizzaos-origin": adminOrigin,
      ...(actor ? { "x-test-actor": actor.id } : {}) }, ...(payload ? { payload } : {}) });
  const readBilling = async () => {
    const response = await inject(owner, "GET", "/billing");
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    return response.json<RestaurantBillingProfile>();
  };
  expect((await ordering.session(owner)).storeIds).toEqual([storeId]);
  expect(await port.store(owner, storeId)).toMatchObject({ billingStatus: "active", connectStatus: "not_connected", invoices: [{ id: "in_first" }] });
  expect(await port.store(owner, storeId)).not.toHaveProperty("publication");
  expect(await port.store(owner, storeId)).not.toHaveProperty("connectInvitation");
  const readInvitation = async () => {
    const invitation = (await port.platform(superadmin, {})).restaurants.find(row => row.storeId === storeId)?.connectInvitation;
    if (!invitation) throw new Error("Invito mancante");
    return invitation;
  };
  const invite = (expectedRevision: string) => inject(superadmin, "POST", "/connect/invite", { expectedRevision });
  const initial = await readInvitation();
  for (const actor of [owner, collaborator, foreignOwner]) {
    expect((await inject(actor, "POST", "/connect/invite", { expectedRevision: initial.revision })).statusCode).toBe(403);
  }
  expect((await inject(superadmin, "POST", "/connect/invite", {
    expectedRevision: initial.revision, email: collaborator.email
  })).statusCode).toBe(400);
  allowRecipient.mockResolvedValueOnce(false);
  expect((await invite(initial.revision)).json()).toEqual({ status: "failed" });
  expect(send).not.toHaveBeenCalled();
  const denied = await readInvitation();
  expect(denied.status).toBe("failed");
  const concurrent = await Promise.all([invite(denied.revision), invite(denied.revision)]);
  expect(concurrent.map(response => response.statusCode).sort()).toEqual([200, 409]);
  expect(send).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    to: owner.email, subject: "Configura Stripe per La pizzeria",
    text: `Accedi a PizzaOS come titolare di La pizzeria per aprire un conto Stripe o collegare quello che hai già. Se hai già iniziato, puoi riprendere da qui.\n\n${adminOrigin}/operazioni/integrazioni?sede=${storeId}`
  }));
  const sent = await readInvitation();
  expect(sent.status).toBe("sent");
  expect((await invite(denied.revision)).statusCode).toBe(409);
  send.mockRejectedValueOnce(new Error("SMTP ACK lost"));
  expect((await invite(sent.revision)).json()).toEqual({ status: "uncertain" });
  const uncertainInvite = await readInvitation();
  expect(uncertainInvite.status).toBe("uncertain");
  expect((await invite(uncertainInvite.revision)).statusCode).toBe(409);
  expect(send).toHaveBeenCalledTimes(2);
  expect(creates).toHaveLength(0);
  expect(await port.store(superadmin, storeId)).toMatchObject({
    publication: { status: "blocked", blockers: ["address", "menu", "agreements"] },
    invoices: [{ id: "in_first", issuedAt: new Date((now - 3600) * 1000).toISOString() }]
  });
  await onboarding.billingWebhook(stripeEvent("invoice.updated", draftInvoice));
  expect(await port.store(superadmin, storeId)).toMatchObject({
    invoices: expect.arrayContaining([expect.objectContaining({ id: "in_draft", status: "draft", issuedAt: null })])
  });
  await expect(port.store(collaborator, storeId)).rejects.toMatchObject({ code: "forbidden" });
  await ordering.invite(superadmin, storeId, collaborator.email);
  expect(await port.store(collaborator, storeId)).toMatchObject({ canManage: false, invoices: [], email: null });
  const activeStore = await inject(owner, "GET", "");
  expect(activeStore.statusCode, activeStore.body).toBe(200);
  expect(activeStore.json()).toMatchObject({ canManageBilling: true, invoices: expect.arrayContaining([expect.objectContaining({ id: "in_first", hasPdf: true })]) });
  const firstPdf = "/billing/invoices/in_first/pdf";
  expect((await inject(null, "GET", "/billing")).statusCode).toBe(401);
  for (const actor of [collaborator, foreignOwner]) {
    for (const [method, path, payload] of [
      ["GET", "/billing"],
      ["PATCH", "/billing/details", { name: { expected: "Pizzeria iniziale", value: "Intrusione" } }],
      ["POST", "/billing/card/setup", { requestId: randomUUID() }],
      ["POST", "/billing/invoices/in_first/payment", { method: "new", expectedDueCents: 9900 }],
      ["GET", firstPdf],
      ["POST", "/renewal", { expected: true, enabled: false, expectedPeriodEndsAt: new Date(subscription.current_period_end * 1000).toISOString() }]
    ] as const) {
      const denied = await inject(actor, method, path, payload);
      expect(denied.statusCode, denied.body).toBe(403);
      expect(denied.json()).toMatchObject({ code: "forbidden" });
    }
  }
  for (const actor of [owner, superadmin]) {
    const pdf = await inject(actor, "GET", firstPdf);
    expect(pdf.statusCode, pdf.body).toBeGreaterThanOrEqual(300);
    expect(pdf.statusCode, pdf.body).toBeLessThan(400);
    expect(pdf.headers.location).toBe(firstInvoice.invoice_pdf);
    expect(pdf.headers["cache-control"]).toContain("no-store");
  }
  for (const invoiceId of [draftInvoice.id, foreignInvoice.id]) {
    const missingPdf = await inject(owner, "GET", `/billing/invoices/${invoiceId}/pdf`);
    expect(missingPdf.statusCode, missingPdf.body).toBe(404);
  }
  const profile = await readBilling();
  expect(profile).toMatchObject({ details: { name: "Pizzeria iniziale", email: "original@example.test", line2: "Scala A" },
    vatIds: expect.arrayContaining([{ id: "txi_old", value: "IT11111111111" }]), card: { revision: expect.any(String), brand: "visa", last4: "4242", expMonth: 8, expYear: 2030 } });
  if (!profile.card) throw new Error("Carta di rinnovo iniziale assente.");
  const saveDetails = (payload: object) => inject(owner, "PATCH", "/billing/details", payload);
  const independent = await Promise.all([
    saveDetails({ email: { expected: "original@example.test", value: "nuova@example.test" } }),
    saveDetails({ name: { expected: "Pizzeria iniziale", value: "Ragione sociale nuova" } })
  ]);
  expect(independent.map(result => result.statusCode)).toEqual([200, 200]);
  expect((await readBilling()).details).toMatchObject({ email: "nuova@example.test", name: "Ragione sociale nuova", line2: "Scala A" });
  const conflicting = await Promise.all([
    saveDetails({ city: { expected: "Milano", value: "Monza" } }),
    saveDetails({ city: { expected: "Milano", value: "Bergamo" }, line2: { expected: "Scala A", value: null } })
  ]);
  expect(conflicting.map(result => result.statusCode).sort()).toEqual([200, 409]);
  const winningCity = conflicting[0].statusCode === 200 ? "Monza" : "Bergamo";
  expect(conflicting.find(result => result.statusCode === 409)?.json()).toMatchObject({ code: "revision_conflict" });
  const updatedDetails = (await readBilling()).details;
  expect(updatedDetails.city).toBe(winningCity);
  expect(updatedDetails.line2).toBe(conflicting[0].statusCode === 200 ? "Scala A" : null);
  loseProfileResponse = true;
  const beforeLostProfile = profileUpdates;
  const uncertainProfile = await saveDetails({ state: { expected: "MI", value: null } });
  expect([200, 503]).toContain(uncertainProfile.statusCode);
  const reconciledDetails = (await readBilling()).details;
  expect(reconciledDetails).toMatchObject({ city: winningCity, line2: updatedDetails.line2 });
  expect(reconciledDetails.state).toBeNull();
  expect(profileUpdates).toBe(beforeLostProfile + 1);
  expect(firstInvoice).toMatchObject({ customer_name: "Pizzeria all’emissione", customer_email: "original@example.test" });

  const vatChange = { requestId: randomUUID(), expected: { id: "txi_old", value: "IT11111111111" }, value: "IT12345678903" };
  loseVatResponse = true;
  const uncertainVat = await inject(owner, "PATCH", "/billing/vat", vatChange);
  expect([200, 503]).toContain(uncertainVat.statusCode);
  const vatReplay = await inject(owner, "PATCH", "/billing/vat", vatChange);
  expect(vatReplay.statusCode, vatReplay.body).toBe(200);
  expect((await readBilling()).vatIds).toEqual(expect.arrayContaining([{ id: expect.any(String), value: vatChange.value }]));
  expect(taxIds.map(taxId => taxId.value).sort()).toEqual(["12-3456789", vatChange.value]);
  const staleVat = await inject(owner, "PATCH", "/billing/vat", { ...vatChange, requestId: randomUUID(), value: null });
  expect(staleVat.statusCode, staleVat.body).toBe(409);

  const setupRequest = { requestId: randomUUID() };
  const setup = await inject(owner, "POST", "/billing/card/setup", setupRequest);
  expect(setup.statusCode, setup.body).toBe(200);
  expect(setup.json()).toEqual({ id: setupIntent.id, clientSecret: setupIntent.client_secret });
  const confirmCard = (expected: string | null) => inject(owner, "POST", "/billing/card/confirm", { setupId: setupIntent.id, expected });
  const pendingCard = await confirmCard(profile.card.revision);
  expect(pendingCard.statusCode, pendingCard.body).toBeGreaterThanOrEqual(400);
  expect((await readBilling()).card).toMatchObject({ last4: "4242", revision: profile.card.revision });
  setupIntent.status = "succeeded";
  setupIntent.customer = "cus_foreign";
  const foreignCard = await confirmCard(profile.card.revision);
  expect(foreignCard.statusCode, foreignCard.body).toBeGreaterThanOrEqual(400);
  setupIntent.customer = customer.id;
  const confirmedCard = await confirmCard(profile.card.revision);
  expect(confirmedCard.statusCode, confirmedCard.body).toBe(200);
  const changedCard = (await readBilling()).card;
  expect(changedCard).toMatchObject({ brand: "mastercard", last4: "4444", expMonth: 9, expYear: 2031 });
  if (!changedCard) throw new Error("Carta di rinnovo aggiornata assente.");
  expect(changedCard.revision).not.toEqual(profile.card.revision);
  await expect(port.publish(superadmin, storeId, "la-pizzeria", { receiptId: "missing", checkedRegister: true })).rejects.toMatchObject({ code: "revision_conflict" });
  await expect(port.connect(collaborator, storeId, "new")).rejects.toMatchObject({ code: "forbidden" });

  await expect(port.connect(owner, storeId, "new")).rejects.toThrow("Invalid");
  const refused = await Promise.allSettled([port.connect(owner, storeId, "new"), port.connect(owner, storeId, "new")]);
  expect(refused.map(result => result.status)).toEqual(["rejected", "rejected"]);
  rejectCreate = false;
  const failed = new URL((await port.connect(owner, storeId, "existing")).url).searchParams.get("state") ?? "";
  const failedToken = vi.spyOn(stripe.oauth, "token").mockResolvedValue({
    livemode: false, stripe_user_id: "acct_missing", scope: "read_write"
  });
  await expect(onboarding.callback(owner, failed, "ac_failed")).rejects.toThrow();
  await expect(onboarding.callback(owner, failed, "ac_failed")).rejects.toMatchObject({ code: "forbidden" });
  expect(failedToken).toHaveBeenCalledTimes(1);
  failedToken.mockRestore();
  await expect(port.connect(owner, storeId, "new")).rejects.toThrow("Uncertain");
  await expect(port.connect(owner, storeId, "existing")).rejects.toMatchObject({ code: "service_unavailable" });
  await pool.query("UPDATE pizzaos_restaurant_onboarding SET oauth_expires_at=now()-interval '1 minute' WHERE store_id=$1", [storeId]);
  await expect(port.connect(owner, storeId, "new")).rejects.toMatchObject({ code: "service_unavailable" });
  await pool.query("UPDATE pizzaos_restaurant_onboarding SET oauth_expires_at=now()+interval '22 hours' WHERE store_id=$1", [storeId]);
  uncertain = false;
  await expect(port.connect(owner, storeId, "new")).rejects.toThrow("Link");
  expect((await port.store(owner, storeId)).connectStatus).toBe("verifying");
  await expect(port.connect(owner, storeId, "new")).resolves.toEqual({ url: "https://connect.stripe.com/setup/fixture" });
  expect(creates).toEqual([expect.stringMatching(/^pizzaos-connect-account:/), creates[0]]);
  expect(capabilities).toEqual(["requested=true"]);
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
  const replacement = new URL((await port.connect(owner, storeId, "existing")).url).searchParams.get("state") ?? "";
  exchange.mockResolvedValueOnce({ livemode: false, stripe_user_id: "acct_other", scope: "read_write" });
  await expect(onboarding.callback(owner, replacement, "ac_other")).rejects.toMatchObject({ code: "revision_conflict" });
  expect((await port.store(owner, storeId)).connectStatus).toBe("verifying");
  allowCard = true;
  await onboarding.connectWebhook(stripeEvent("account.updated", account(), now, true));
  expect((await port.store(owner, storeId)).connectStatus).toBe("ready");
  allowCard = false;
  await onboarding.connectWebhook(stripeEvent("account.updated", account(), now, true));
  expect((await port.store(owner, storeId)).connectStatus).toBe("restricted");
  const expectedPeriodEndsAt = new Date(subscription.current_period_end * 1000).toISOString();
  const stalePeriod = await inject(owner, "POST", "/renewal", { expected: true, enabled: false,
    expectedPeriodEndsAt: new Date((subscription.current_period_end - 86400) * 1000).toISOString() });
  expect(stalePeriod.statusCode, stalePeriod.body).toBe(409);
  expect(subscriptionUpdates).toBe(0);
  const renewalRequests = await Promise.all([owner, superadmin].map(actor =>
    inject(actor, "POST", "/renewal", { expected: true, enabled: false, ...(actor === owner ? { expectedPeriodEndsAt } : {}) })));
  expect(renewalRequests.map(result => result.statusCode).sort()).toEqual([200, 409]);
  expect(renewalRequests.find(result => result.statusCode === 200)?.json()).toMatchObject({ billingStatus: "ending", renews: false });
  expect(renewalRequests.find(result => result.statusCode === 409)?.json()).toMatchObject({ code: "revision_conflict" });
  expect(subscriptionUpdates).toBe(1);
  loseRenewalResponse = true;
  const resumed = await inject(owner, "POST", "/renewal", { expected: false, enabled: true, expectedPeriodEndsAt });
  expect([200, 503]).toContain(resumed.statusCode);
  expect((await inject(owner, "GET", "")).json()).toMatchObject({ billingStatus: "active", renews: true });
  expect(subscriptionUpdates).toBe(2);
  loseRenewalResponse = false;

  subscription.latest_invoice = renewalInvoice.id;
  subscription.status = "past_due";
  await onboarding.billingWebhook(stripeEvent("invoice.payment_failed", renewalInvoice, now - 10));
  await onboarding.billingWebhook(stripeEvent("invoice.payment_failed", renewalInvoice, now - 60));
  await onboarding.billingWebhook(stripeEvent("invoice.payment_failed", renewalInvoice, now - 20));
  expect(await port.store(owner, storeId)).toMatchObject({ billingStatus: "grace", graceEndsAt: new Date((now - 60 + 7 * 86400) * 1000).toISOString() });
  expect(await port.store(superadmin, storeId)).toMatchObject({
    publication: { status: "blocked", blockers: ["billing", "address", "menu", "agreements"] },
    invoices: expect.arrayContaining([
      expect.objectContaining({ id: "in_renewal", issuedAt: new Date((now - 60) * 1000).toISOString() })
    ])
  });
  const paymentPath = "/billing/invoices/in_renewal";
  const outdatedAmount = await inject(owner, "POST", `${paymentPath}/payment`, { method: "new", expectedDueCents: 9800 });
  expect(outdatedAmount.statusCode, outdatedAmount.body).toBe(409);
  const outdatedCard = await inject(owner, "POST", `${paymentPath}/payment`, {
    method: "saved", expectedDueCents: 9900, expectedCardRevision: profile.card.revision
  });
  expect(outdatedCard.statusCode, outdatedCard.body).toBe(409);
  const [savedPayment, newPayment] = await Promise.all([
    inject(owner, "POST", `${paymentPath}/payment`, {
      method: "saved", expectedDueCents: 9900, expectedCardRevision: changedCard.revision
    }),
    inject(owner, "POST", `${paymentPath}/payment`, { method: "new", expectedDueCents: 9900 })
  ]);
  expect(savedPayment.statusCode, savedPayment.body).toBe(200);
  expect(savedPayment.json()).toMatchObject({ status: "ready", clientSecret: paymentIntent.client_secret, paymentMethodId: newCard.id,
    actionRequired: false });
  expect(newPayment.statusCode, newPayment.body).toBe(200);
  expect(newPayment.json()).toMatchObject({ status: "ready", clientSecret: paymentIntent.client_secret, paymentMethodId: null,
    actionRequired: false });
  paymentIntent.status = "requires_action";
  paymentIntent.payment_method = savedCard.id;
  const existingChallenge = await inject(owner, "POST", `${paymentPath}/payment`, { method: "new", expectedDueCents: 9900 });
  expect(existingChallenge.statusCode, existingChallenge.body).toBe(200);
  expect(existingChallenge.json()).toEqual({ status: "ready", clientSecret: paymentIntent.client_secret, paymentMethodId: null,
    actionRequired: true, actionCard: { brand: "visa", last4: "4242" } });
  paymentIntent.status = "processing";
  const processing = await inject(owner, "POST", `${paymentPath}/reconcile`);
  expect(processing.statusCode, processing.body).toBe(200);
  expect(processing.json()).toEqual({ status: "processing" });
  expect((await inject(owner, "GET", "")).json()).toMatchObject({
    invoices: expect.arrayContaining([expect.objectContaining({ id: "in_renewal", status: "open" })])
  });
  renewalInvoice.status = "paid";
  renewalInvoice.amount_paid = 9900;
  renewalInvoice.amount_remaining = 0;
  renewalInvoice.status_transitions.paid_at = now;
  subscription.status = "active";
  paymentIntent.status = "succeeded";
  const paid = await inject(owner, "POST", `${paymentPath}/reconcile`);
  expect(paid.statusCode, paid.body).toBe(200);
  expect(paid.json()).toEqual({ status: "paid" });
  expect((await readBilling()).card).toMatchObject({ last4: "4444", revision: changedCard.revision });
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

  subscription.latest_invoice = expiredInvoice.id;
  subscription.current_period_end = now - 60;
  subscription.status = "canceled";
  await onboarding.billingWebhook(stripeEvent("invoice.finalized", expiredInvoice, now + 60));
  await onboarding.billingWebhook(stripeEvent("customer.subscription.deleted", subscription, now + 61));
  expect((await inject(owner, "GET", "")).json()).toMatchObject({ billingStatus: "ended" });
  expiredInvoice.status = "paid";
  expiredInvoice.amount_paid = 9900;
  expiredInvoice.amount_remaining = 0;
  expiredInvoice.status_transitions.paid_at = now + 62;
  const paidAfterExpiry = await inject(owner, "POST", "/billing/invoices/in_expired/reconcile");
  expect(paidAfterExpiry.statusCode, paidAfterExpiry.body).toBe(200);
  expect(paidAfterExpiry.json()).toEqual({ status: "paid" });
  expect((await inject(owner, "GET", "")).json()).toMatchObject({
    billingStatus: "ended", invoices: expect.arrayContaining([expect.objectContaining({ id: "in_expired", status: "paid" })])
  });

  const trial = { requestId: randomUUID(), revision: 0, plan: "essential" as const, details: { ...details, address: "Via Roma 2, Milano" } };
  const path = "/v1/pilot/restaurant-onboarding/registration/trial";
  const submit = () => app.inject({ method: "POST", url: path, headers: { "x-test-actor": owner.id }, payload: trial });
  for (const payload of [{ ...trial, revision: null }, { ...trial, details: { ...trial.details, address: true } },
    { ...trial, details: { ...trial.details, phone: 1234567 } }]) {
    const invalid = await app.inject({ method: "POST", url: path, headers: { "x-test-actor": owner.id }, payload });
    expect(invalid.statusCode).toBe(400);
  }
  const first = await submit();
  expect(first.statusCode, first.body).toBe(200);
  expect(first.json()).toMatchObject({ registration: { stage: "preparation" }, plan: { amountCents: 4900 } });
  const trialId: string = first.json().registration.storeId;
  const directoryRead = vi.fn(async () => [{ id: "demo", name: "Roma", environment: "sandbox" as const, linked: false }]);
  const commercial = (releaseTarget: "sandbox" | "production" | "pilot") => createRestaurantOnboarding({
    pool, stripe, repository, ordering, superadminEmails: [superadmin.email], releaseTarget,
    configuration: { adminOrigin, priceId: "price_grow", connectClientId: "ca_fixture",
      environment: releaseTarget === "production" ? "production" : "test", connectWebhookSecret: "whsec_fixture" },
    transfers: { directory: directoryRead, transact: unused }
  }).port;
  const sandbox = commercial("sandbox");
  await expect(sandbox.trial(owner, trial)).rejects.toMatchObject({ code: "forbidden" });
  await expect(sandbox.saveRegistration(owner, details)).rejects.toMatchObject({ code: "forbidden" });
  await expect(sandbox.checkout(owner)).rejects.toMatchObject({ code: "forbidden" });
  const pilot = await commercial("pilot").platform(superadmin, {});
  expect(pilot.environment).toBeUndefined();
  expect(pilot.releaseTarget).toBe("pilot");
  expect(pilot.sentryPilot).toBe(true);
  expect(await sandbox.platform(superadmin, {})).toMatchObject({ releaseTarget: "sandbox", environment: "sandbox", sentryPilot: false });
  const directory = await commercial("production").platform(superadmin, {});
  expect(directory.releaseTarget).toBe("production");
  expect(directory.environment).toBe("production");
  expect(directory.commercialStores).toEqual([{ id: "demo", name: "Roma", environment: "sandbox", linked: false }]);
  expect(directoryRead).toHaveBeenCalledExactlyOnceWith(superadmin.id);
  expect(directory.restaurants.map(row => row.storeId)).toEqual(expect.arrayContaining([trialId, storeId]));
  await expect(commercial("production").saveRegistration(foreignOwner, { ...details, address: "via ROMA 1 Milano" }))
    .rejects.toMatchObject({ code: "revision_conflict" });
  await expect(port.saveRegistration(foreignOwner, { ...trial.details, address: "via ROMA 2 Milano" })).rejects.toMatchObject({ code: "revision_conflict" });
  expect((await submit()).json().registration.storeId).toBe(trialId);
  await expect(port.trial(foreignOwner, { ...trial, requestId: randomUUID(),
    details: { ...trial.details, address: "via ROMA 2 Milano" } })).rejects.toMatchObject({ code: "revision_conflict" });
  await expect(port.trial(owner, { ...trial, requestId: randomUUID(), revision: 10,
    details: { ...trial.details, address: "Via Roma 3, Milano" } })).rejects.toMatchObject({ code: "revision_conflict" });
  const second = await port.trial(owner, { ...trial, requestId: randomUUID(), plan: "grow",
    details: { ...trial.details, address: "Via Roma 3, Milano" } });
  expect(second.registration?.storeId).not.toBe(trialId);
  expect((await port.registration(owner, trial.requestId)).registration?.storeId).toBe(trialId);
  expect((await port.registration(foreignOwner, trial.requestId)).registration).toBeNull();
  expect(await ordering.catalog(trialId, owner)).toMatchObject({ acceptingOrders: false });
  expect((await pool.query(`SELECT paid_initial, customer_id, subscription_id, connect_account_id,
    (period_ends_at AT TIME ZONE 'UTC') = ((commercial->>'startedAt')::timestamptz AT TIME ZONE 'UTC') + interval '2 months' AS two_months
    FROM pizzaos_restaurant_onboarding WHERE store_id=$1`, [trialId])).rows).toEqual([
    { paid_initial: false, customer_id: null, subscription_id: null, connect_account_id: null, two_months: true }
  ]);
  const started = await port.store(owner, trialId);
  expect(started).toMatchObject({ invoices: [], commercial: { method: "trial", plan: "essential" } });
  const revision = started.commercial?.revision ?? "";
  await expect(port.commercial(owner, trialId, { action: "wire", revision, cents: 4900 })).rejects.toMatchObject({ code: "forbidden" });
  const changed = await port.commercial(owner, trialId, { action: "plan", revision, plan: "grow" });
  expect((await port.store(owner, trialId)).periodEndsAt).toBe(started.periodEndsAt);
  await expect(port.commercial(owner, trialId, { action: "plan", revision, plan: "essential" })).rejects.toMatchObject({ code: "revision_conflict" });
  await pool.query(`UPDATE pizzaos_restaurant_onboarding SET period_ends_at=now()-interval '1 day',
    billing_allowed_until=now()+interval '6 days' WHERE store_id=$1`, [trialId]);
  expect((await port.store(owner, trialId)).billingStatus).toBe("grace");
  expect((await port.store(superadmin, trialId)).publication?.blockers).toContain("billing");
  const pay = () => port.commercial(superadmin, trialId, { action: "wire", revision: changed, cents: 9900 });
  const outcomes = await Promise.allSettled([pay(), pay()]);
  expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
  const wired = await port.store(owner, trialId);
  expect(wired.invoices).toHaveLength(1);
  expect(wired).toMatchObject({ billingStatus: "active", commercial: { method: "wire", plan: "grow" } });
  await port.commercial(owner, trialId, { action: "cancel", revision: wired.commercial?.revision ?? "" });
  expect(await port.store(owner, trialId)).toMatchObject({ billingStatus: "ending", periodEndsAt: wired.periodEndsAt });

  trialCheckoutId = randomUUID();
  const converting = await port.trial(owner, { ...trial, requestId: trialCheckoutId,
    details: { ...trial.details, address: "Via Roma 4, Milano" } });
  const convertingId = converting.registration?.storeId ?? "";
  const stripeRevision = (await port.store(owner, convertingId)).commercial?.revision ?? "";
  const begin = () => port.trialCheckout(owner, convertingId, stripeRevision);
  await expect(begin()).rejects.toMatchObject({ code: "revision_conflict" });
  await pool.query(`UPDATE pizzaos_restaurant_onboarding SET period_ends_at=now()-interval '1 day',
    billing_allowed_until=now()+interval '6 days' WHERE store_id=$1`, [convertingId]);
  expect(await Promise.all([begin(), begin()])).toEqual(Array(2).fill({ url: trialSession().url }));
  expect(trialSessions).toBe(1);
  await expect(port.commercial(superadmin, convertingId, { action: "wire", revision: stripeRevision, cents: 4900 }))
    .rejects.toMatchObject({ code: "revision_conflict" });
  const extension = new Date(Date.now() + 10 * 86400000).toISOString();
  await port.commercial(superadmin, convertingId, { action: "extend", revision: stripeRevision, until: extension });
  expect((await port.store(owner, convertingId)).graceEndsAt).toBe(extension);
  trialCents = 1;
  await expect(onboarding.billingWebhook(stripeEvent("invoice.paid", trialInvoice()))).rejects.toMatchObject({ code: "invalid_input" });
  trialCents = 4900;
  await onboarding.billingWebhook(stripeEvent("invoice.paid", trialInvoice()));
  expect(await port.store(owner, convertingId)).toMatchObject({
    billingStatus: "active", commercial: { method: "stripe", plan: "essential", amountCents: 4900 },
    invoices: [{ paidCents: 4900 }]
  });
  const production = commercial("production");
  const growAttempts = await Promise.allSettled([
    production.saveRegistration(foreignOwner, { ...details, address: "Via Roma 456, Milano" }),
    production.saveRegistration(collaborator, { ...details, address: "via ROMA 456 Milano" })
  ]);
  expect(growAttempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
  const winner = growAttempts[0].status === "fulfilled" ? foreignOwner : collaborator;
  const address = winner === foreignOwner ? "Via Roma 456, Milano" : "via ROMA 456 Milano";
  const growReplay = await production.saveRegistration(winner, { ...details, address });
  expect(growReplay.registration?.storeId).toBeNull();
  expect((await pool.query("SELECT owner_id, provisioned FROM pizzaos_restaurant_onboarding WHERE trial_location=$1",
    ["viaroma456milano"])).rows).toEqual([{ owner_id: winner.id, provisioned: false }]);
  expect(growAttempts.find(result => result.status === "rejected")?.reason).toMatchObject({ code: "revision_conflict" });
  await expect(production.trial(owner, { ...trial, requestId: randomUUID(), details: { ...details, address: "Via Roma 456 Milano" } }))
    .rejects.toMatchObject({ code: "revision_conflict" });
}, 60000);
