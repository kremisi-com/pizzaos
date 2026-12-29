// @vitest-environment node
import { snapshot } from "./restaurant-onboarding/execution-policy";
import { defaultPowerPlan } from "@pizzaos/domain";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { IndividualActor, RestaurantPlatformOverview, RestaurantRegistrationInput, RestaurantRegistrationView, RestaurantStoreOverview } from "@pizzaos/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOrderingApp } from "./http-app";
import { OrderingError } from "./ordering-service";
import { fixture, operator, root } from "./promotions/promotions.test-fixture";
import { registerRestaurantOnboardingRoutes } from "./restaurant-onboarding/http";

const applications: FastifyInstance[] = [];
const prefix = "/v1/pilot/restaurant-onboarding";
const origin = "http://localhost:4061";
const proxyHeaders = { "x-test-proxy": "authorized", origin, "x-pizzaos-origin": origin };
const owner: IndividualActor = { id: "owner", email: "owner@example.test", name: "Titolare" };
const foreignOwner: IndividualActor = { id: "foreign-owner", email: "foreign@example.test", name: "Altro titolare" };
const details: RestaurantRegistrationInput = {
  firstName: "Mario",
  lastName: "Rossi",
  phone: "+39 061234567",
  restaurantName: "Forno del Borgo",
  address: "Via Roma 12, Roma"
};
const plan = { name: "Grow", amountCents: 9900, currency: "eur", interval: "month" } as const;
const invoice = {
  id: "in_test", number: "CANONE-1", status: "paid", totalCents: 9900, paidCents: 9900, dueCents: 0,
  createdAt: "2026-12-10T09:00:00.000Z", issuedAt: "2026-12-10T09:01:00.000Z",
  paidAt: "2026-12-10T09:02:00.000Z", url: "https://invoice.stripe.com/example", hasPdf: true
};
const billingDetails = { name: details.restaurantName, email: owner.email, line1: null, line2: null, city: null, state: null, postalCode: null, country: null };
const card = { revision: "billing-revision", brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 };
const billingProfile = { details: billingDetails, vatIds: [], card };
const overview: RestaurantStoreOverview = {
  storeId: "store-a", registrationId: "registration-a", name: details.restaurantName, email: owner.email,
  billingStatus: "active", connectStatus: "ready", renews: true, periodEndsAt: "2027-01-10T09:00:00.000Z", graceEndsAt: null,
  publishedAt: null, subdomain: null, canPublish: true, canManage: true, canManageBilling: true,
  publication: { status: "ready", blockers: [] }, invoices: [invoice]
};

afterEach(async () => { await Promise.all(applications.splice(0).map(app => app.close())); });

function signedIn(actor: IndividualActor) {
  return { ...proxyHeaders, "x-test-actor": actor.id };
}

async function setup() {
  const { service } = await fixture();
  const authenticate = async (request: FastifyRequest) =>
    [owner, operator, root, foreignOwner].find(actor => actor.id === request.headers["x-test-actor"]) ?? null;
  const drafts = new Map<string, RestaurantRegistrationInput>();
  let renews = true;
  const readRegistration = (actor: IndividualActor): RestaurantRegistrationView => {
    const saved = drafts.get(actor.id);
    return { plan, registration: saved ? { details: saved, email: actor.email, stage: "plan", storeId: null } : null };
  };
  const requireActor = (actual: IndividualActor, expected: IndividualActor) => {
    if (actual.id !== expected.id) throw new OrderingError("forbidden", "Operazione non consentita.");
  };
  const requireStore = (storeId: string) => {
    if (storeId !== overview.storeId) throw new OrderingError("not_found", "Sede non trovata.");
  };
  const onboarding = {
    trial: vi.fn(), commercial: vi.fn(), trialCheckout: vi.fn(),
    registration: vi.fn(async (actor: IndividualActor) => readRegistration(actor)),
    saveRegistration: vi.fn(async (actor: IndividualActor, input: RestaurantRegistrationInput) => {
      drafts.set(actor.id, input);
      return readRegistration(actor);
    }),
    checkout: vi.fn(async (actor: IndividualActor) => {
      if (!drafts.has(actor.id)) throw new OrderingError("revision_conflict", "Completa la registrazione.");
      return { url: "https://checkout.stripe.com/test" };
    }),
    agreements: vi.fn(), acceptAgreements: vi.fn(), agreementNotice: vi.fn(),
    inviteStripe: vi.fn(),
    existingGrowCheckout: vi.fn(async (actor: IndividualActor, storeId: string) => {
      requireActor(actor, root);
      requireStore(storeId);
      return { url: "https://checkout.stripe.com/test" };
    }),
    platform: vi.fn(async (actor: IndividualActor): Promise<RestaurantPlatformOverview> => {
      requireActor(actor, root);
      return { restaurants: [overview], collectedCents: 9900, outstandingCents: 0, upcomingRenewals: 1 };
    }),
    execution: vi.fn(async (actor: IndividualActor) => {
      requireActor(actor, root);
      return snapshot([], [], "", 8, new Set());
    }),
    power: vi.fn(async (actor: IndividualActor) => {
      requireActor(actor, root);
      return { plan: defaultPowerPlan, hold: false, night: "2026-12-29", revision: 1,
        now: "2026-12-28T22:00:00Z", busy: false, contact: null };
    }),
    sentry: vi.fn(async (actor: IndividualActor) => {
      requireActor(actor, root);
      return { mode: "automatic" as const, revision: 1, history: [] };
    }),
    agentRun: vi.fn(async (actor: IndividualActor) => {
      requireActor(actor, root);
      return null;
    }),
    agentReports: vi.fn(async (actor: IndividualActor) => {
      requireActor(actor, root);
      return [];
    }),
    aiUsage: vi.fn(async (actor: IndividualActor) => {
      requireActor(actor, root);
      return { month: "2026-12", trackingSince: "2026-12-01T10:00:00Z", inputTokens: 0, outputTokens: 0, totalTokens: 0, unmeasuredRequests: 0 };
    }),
    siteVisibility: vi.fn(async (actor: IndividualActor, storeId: string, input: { expectedRevision: string; hidden: boolean }) => {
      requireActor(actor, root);
      requireStore(storeId);
      return { revision: "1", hidden: input.hidden };
    }),
    store: vi.fn(async (actor: IndividualActor, storeId: string): Promise<RestaurantStoreOverview> => {
      requireStore(storeId);
      if (actor.id === operator.id) return { ...overview, email: null, canManage: false, canManageBilling: false, canPublish: false, invoices: [] };
      if (actor.id !== root.id) requireActor(actor, owner);
      return { ...overview, renews };
    }),
    connect: vi.fn(async (actor: IndividualActor, storeId: string) => {
      requireStore(storeId);
      requireActor(actor, owner);
      return { url: "https://connect.stripe.com/test" };
    }),
    billingProfile: vi.fn(async (actor: IndividualActor, storeId: string) => {
      requireStore(storeId);
      requireActor(actor, owner);
      return billingProfile;
    }),
    saveBillingDetails: vi.fn(async () => billingDetails),
    saveBillingVat: vi.fn(async () => []),
    startBillingCard: vi.fn(async () => ({ id: "seti_test", clientSecret: "seti_test_secret_fixture" })),
    confirmBillingCard: vi.fn(async () => card),
    invoicePdf: vi.fn(async () => "https://pay.stripe.com/invoice/test/pdf"),
    prepareInvoicePayment: vi.fn(async () => ({ status: "unavailable" } as const)),
    reconcileInvoicePayment: vi.fn(async () => ({ status: "unavailable" } as const)),
    renewal: vi.fn(async (actor: IndividualActor, storeId: string, input: { expected: boolean; enabled: boolean }): Promise<RestaurantStoreOverview> => {
      requireStore(storeId);
      requireActor(actor, root);
      if (renews !== input.expected) throw new OrderingError("revision_conflict", "Stato aggiornato da un altro operatore.");
      renews = input.enabled;
      return { ...overview, renews, billingStatus: renews ? "active" : "ending" };
    }),
    publish: vi.fn(async (actor: IndividualActor, storeId: string, subdomain: string): Promise<RestaurantStoreOverview> => {
      requireStore(storeId);
      requireActor(actor, root);
      return {
        ...overview, subdomain, publishedAt: "2026-12-12T10:00:00.000Z", canPublish: false,
        publication: { status: "published", blockers: [] }
      };
    })
  };
  const app = buildOrderingApp({ service, authenticate, authorizeProxy: request => request.headers["x-test-proxy"] === "authorized" });
  registerRestaurantOnboardingRoutes(app, { authenticate, onboarding });
  applications.push(app);
  await app.ready();
  return { app, onboarding };
}

describe("contratto HTTP onboarding pizzeria", () => {
  it("protegge i rapporti anche con accesso diretto e impedisce la cache", async () => {
    const { app, onboarding } = await setup();
    const url = prefix + "/platform/agents";
    expect((await app.inject({ url, headers: proxyHeaders })).statusCode).toBe(401);
    expect(onboarding.agentReports).not.toHaveBeenCalled();
    expect((await app.inject({ url, headers: signedIn(owner) })).statusCode).toBe(403);
    const response = await app.inject({ url, headers: signedIn(root) });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(response.json()).toEqual([]);
  });
  it("riserva il PC e rifiuta comandi, patch vuote e tempi insicuri", async () => {
    const { app, onboarding } = await setup();
    const url = prefix + "/platform/agents/power";
    const headers = signedIn(root);
    expect((await app.inject({ url, headers: signedIn(owner) })).statusCode).toBe(403);
    expect((await app.inject({ url, headers })).headers["cache-control"]).toContain("no-store");
    for (const patch of [{}, { cmd: "sleep" }, { wake: "25:00" }, { idle: null }, { warning: 0 }]) {
      expect((await app.inject({ method: "POST", url, headers, payload: { expected: defaultPowerPlan, patch } })).statusCode).toBe(400);
    }
    const payload = { expected: false, hold: true, night: "2026-12-29" };
    expect((await app.inject({ method: "POST", url, headers, payload })).statusCode).toBe(200);
    expect(onboarding.power).toHaveBeenLastCalledWith(expect.objectContaining({ id: root.id }), payload);
  });
  it("riserva il consenso alle singole attività e rifiuta transizioni del publisher", async () => {
    const { app, onboarding } = await setup();
    const url = prefix + "/platform/agents/execution";
    const headers = signedIn(root);
    expect((await app.inject({ url, headers: signedIn(owner) })).statusCode).toBe(403);
    expect((await app.inject({ url, headers })).headers["cache-control"]).toContain("no-store");
    const payload = { action: "pause", expected: 0, operation: "561be460-3553-4ad4-9800-512674a220f2" };
    for (const patch of [{ action: "start" }, { expected: null }, { action: "authorize" }, { agent: "qa" }]) {
      expect((await app.inject({ method: "POST", url, headers, payload: { ...payload, ...patch } })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: "POST", url, headers, payload })).statusCode).toBe(200);
    expect(onboarding.execution).toHaveBeenLastCalledWith(expect.objectContaining({ id: root.id }), payload);
  });
  it("riserva Sentry e rifiuta livelli sconosciuti", async () => {
    const { app } = await setup();
    const url = prefix + "/platform/agents/sentry";
    expect((await app.inject({ url, headers: signedIn(owner) })).statusCode).toBe(403);
    const headers = signedIn(root);
    expect((await app.inject({ url, headers })).headers["cache-control"]).toContain("no-store");
    expect((await app.inject({ method: "POST", url, headers, payload: { expected: 1, mode: "unknown" } })).statusCode).toBe(400);
  });
  it("protegge la richiesta e non accetta istruzioni dal browser", async () => {
    const { app, onboarding } = await setup();
    const url = prefix + "/platform/agents/run";
    const payload = { expectedId: null };
    expect((await app.inject({ url, headers: signedIn(owner) })).statusCode).toBe(403);
    expect((await app.inject({ method: "POST", url, headers: signedIn(owner), payload })).statusCode).toBe(403);
    const headers = signedIn(root);
    expect((await app.inject({ method: "POST", url, headers, payload: { ...payload, prompt: "extra" } })).statusCode).toBe(400);
    const response = await app.inject({ method: "POST", url, headers, payload });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toContain("no-store");
    expect(onboarding.agentRun).toHaveBeenLastCalledWith(expect.objectContaining({ id: root.id }), null);
  });
  it("riprende la bozza dell’indirizzo verificato e avvia Checkout con il piano del servizio", async () => {
    const { app, onboarding } = await setup();
    const headers = signedIn(owner);
    const registration = `${prefix}/registration`;
    const read = await app.inject({ method: "GET", url: registration, headers });
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json()).toEqual({ registration: null, plan });
    expect(onboarding.checkout).not.toHaveBeenCalled();

    const saved = await app.inject({ method: "PUT", url: registration, headers, payload: details });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toEqual({ registration: { details, email: owner.email, stage: "plan", storeId: null }, plan });
    expect(onboarding.saveRegistration).toHaveBeenCalledWith(owner, details);

    const resumed = await app.inject({ method: "GET", url: registration, headers });
    const other = await app.inject({ method: "GET", url: registration, headers: signedIn(foreignOwner) });
    expect(resumed.json()).toEqual(saved.json());
    expect(other.json()).toEqual({ registration: null, plan });
    const checkout = await app.inject({ method: "POST", url: `${registration}/checkout`, headers });
    expect(checkout.statusCode, checkout.body).toBe(200);
    expect(checkout.json()).toEqual({ url: "https://checkout.stripe.com/test" });
    expect(onboarding.checkout).toHaveBeenCalledWith(owner);
  });

  it("richiede un accesso verificato e rifiuta input con identità o prezzo scelti dal browser", async () => {
    const { app, onboarding } = await setup();
    const registration = `${prefix}/registration`;
    const guest = await app.inject({ method: "GET", url: registration, headers: { ...proxyHeaders, "x-email": owner.email } });
    expect(guest.statusCode, guest.body).toBe(401);
    expect(onboarding.registration).not.toHaveBeenCalled();
    const invalid = [{ ...details, phone: null }, { ...details, email: foreignOwner.email }, { ...details, amountCents: 1 }, { address: details.address }];
    for (const payload of invalid) {
      const response = await app.inject({ method: "PUT", url: registration, headers: signedIn(owner), payload });
      expect(response.statusCode, response.body).toBe(400);
    }
    expect(onboarding.saveRegistration).not.toHaveBeenCalled();
  });

  it("inoltra al servizio il periodo globale e usa l’identità autenticata per viste e profilo di fatturazione", async () => {
    const { app, onboarding } = await setup();
    const path = `${prefix}/platform?from=2026-12-01&to=2026-12-31`;
    const forbidden = await app.inject({ method: "GET", url: path, headers: signedIn(owner) });
    expect(forbidden.statusCode, forbidden.body).toBe(403);
    const platform = await app.inject({ method: "GET", url: path, headers: signedIn(root) });
    expect(platform.statusCode, platform.body).toBe(200);
    expect(platform.json()).toMatchObject({
      collectedCents: 9900, restaurants: [{ publication: { status: "ready", blockers: [] }, invoices: [invoice] }]
    });
    expect(onboarding.platform).toHaveBeenLastCalledWith(root, { from: "2026-12-01", to: "2026-12-31" });
    expect(onboarding.billingProfile).not.toHaveBeenCalled();

    const storePath = `${prefix}/stores/store-a`;
    const collaborator = await app.inject({ method: "GET", url: storePath, headers: signedIn(operator) });
    expect(collaborator.statusCode, collaborator.body).toBe(200);
    expect(collaborator.json()).toMatchObject({ invoices: [], canManage: false, canManageBilling: false });
    const other = await app.inject({ method: "GET", url: storePath, headers: signedIn(foreignOwner) });
    expect(other.statusCode, other.body).toBe(403);

    const blockedBilling = await app.inject({ method: "GET", url: `${storePath}/billing`, headers: signedIn(operator) });
    expect(blockedBilling.statusCode, blockedBilling.body).toBe(403);
    const billing = await app.inject({ method: "GET", url: `${storePath}/billing`, headers: signedIn(owner) });
    expect(billing.statusCode, billing.body).toBe(200);
    expect(billing.json()).toEqual(billingProfile);
    expect(billing.headers["cache-control"]).toContain("no-store");
    expect(onboarding.billingProfile).toHaveBeenLastCalledWith(owner, "store-a");
  });

  it("preserva l’esito di conflitto della precondizione e inoltra solo azioni Stripe valide", async () => {
    const { app, onboarding } = await setup();
    const path = `${prefix}/stores/store-a`;
    const cancellation = { expected: true, enabled: false };
    const action = await app.inject({ method: "POST", url: `${path}/renewal`, headers: signedIn(root), payload: cancellation });
    expect(action.statusCode, action.body).toBe(200);
    expect(action.json()).toMatchObject({ renews: false, billingStatus: "ending" });
    const stale = await app.inject({ method: "POST", url: `${path}/renewal`, headers: signedIn(root), payload: cancellation });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json().code).toBe("revision_conflict");
    expect(onboarding.renewal).toHaveBeenLastCalledWith(root, "store-a", cancellation);

    const invalid = await app.inject({ method: "POST", url: `${path}/connect`, headers: signedIn(owner), payload: { mode: "manual" } });
    expect(invalid.statusCode, invalid.body).toBe(400);
    expect(onboarding.connect).not.toHaveBeenCalled();
    for (const mode of ["new", "existing"] as const) {
      const connected = await app.inject({ method: "POST", url: `${path}/connect`, headers: signedIn(owner), payload: { mode } });
      expect(connected.statusCode, connected.body).toBe(200);
      expect(connected.json()).toEqual({ url: "https://connect.stripe.com/test" });
      expect(onboarding.connect).toHaveBeenLastCalledWith(owner, "store-a", mode);
    }
  });

  it("rifiuta conferme implicite, campi di identità e date dichiarate dal browser", async () => {
    const { app, onboarding } = await setup();
    const url = prefix + "/stores/store-a/agreements";
    const valid = { expected: "revision", capacity: "representative", conditions: true, processing: true, privacyRead: true };
    for (const patch of [{ conditions: false }, { processing: "true" }, { privacyRead: null }, { capacity: "staff" },
      { email: owner.email }, { acceptedAt: "now" }, { expected: null }]) {
      const result = await app.inject({ method: "POST", url, headers: signedIn(owner), payload: { ...valid, ...patch } });
      expect(result.statusCode).toBe(400);
    }
    expect(onboarding.acceptAgreements).not.toHaveBeenCalled();
    await app.inject({ method: "POST", url, headers: signedIn(owner), payload: valid });
    expect(onboarding.acceptAgreements).toHaveBeenCalledWith(owner, "store-a", valid);
  });

  it("mantiene esplicita la pubblicazione sulla sede richiesta", async () => {
    const { app, onboarding } = await setup();
    const url = `${prefix}/stores/store-a/publish`;
    const approval = { receiptId: "receipt", checkedRegister: true };
    const payload = { subdomain: "forno-del-borgo", ...approval };
    for (const invalid of [{ subdomain: payload.subdomain }, { ...payload, checkedRegister: false }, { ...payload, checkedRegister: "true" }]) {
      expect((await app.inject({ method: "POST", url, headers: signedIn(root), payload: invalid })).statusCode).toBe(400);
    }
    const denied = await app.inject({ method: "POST", url, headers: signedIn(owner), payload });
    expect(denied.statusCode, denied.body).toBe(403);
    const published = await app.inject({ method: "POST", url, headers: signedIn(root), payload });
    expect(published.statusCode, published.body).toBe(200);
    expect(published.json()).toMatchObject({ storeId: "store-a", subdomain: payload.subdomain, canPublish: false });
    expect(onboarding.publish).toHaveBeenLastCalledWith(root, "store-a", payload.subdomain, approval);
  });
});
