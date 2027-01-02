import type { FastifyInstance, FastifyRequest } from "fastify";
import type {
  AgreementApproval, IndividualActor, RestaurantCommercialChange, RestaurantTrial, RestaurantBillingCard, RestaurantBillingDetails, RestaurantBillingDetailsPatch,
  RestaurantBillingProfile, RestaurantBillingVat, RestaurantBillingVatChange, RestaurantCardSetup,
  RestaurantCardSetupConfirmation, RestaurantInvoicePayment, RestaurantInvoicePaymentChoice,
  PlatformAiUsage, RestaurantPlatformOverview, RestaurantRegistrationInput, RestaurantRegistrationView,
  RestaurantSiteVisibility, RestaurantSiteVisibilityChange, RestaurantStoreOverview
} from "@pizzaos/domain";
import { executionChange } from "./execution-policy";
import { powerInput } from "./pc-power";
import { changeInput } from "./sentry";
import { OrderingError } from "../ordering-error";

type Agreements = ReturnType<typeof import("./agreements").restaurantAgreements>;
export interface RestaurantOnboardingPort extends Agreements {
  claimProposal?(actor:IndividualActor,id:string):Promise<RestaurantRegistrationView>;
  proposals?: ReturnType<typeof import("./proposals").createProposals>;
  transfer?(actor: IndividualActor, demoId: string, raw: unknown): Promise<import("@pizzaos/domain").DemoTransferResult>;
  registration(actor: IndividualActor, trialId?: string): Promise<RestaurantRegistrationView>;
  saveRegistration(actor: IndividualActor, input: RestaurantRegistrationInput): Promise<RestaurantRegistrationView>;
  trial(actor: IndividualActor, input: RestaurantTrial): Promise<RestaurantRegistrationView>;
  commercial(actor: IndividualActor, storeId: string, input: RestaurantCommercialChange): Promise<string>;
  trialCheckout(actor: IndividualActor, storeId: string, revision: string): Promise<{ url: string }>;
  checkout(actor: IndividualActor): Promise<{ url: string }>;
  inviteStripe(actor: IndividualActor, storeId: string, expectedRevision: string): Promise<{ status: "sent" | "uncertain" | "failed" }>;
  existingGrowCheckout(actor: IndividualActor, storeId: string): Promise<{ url: string }>;
  platform(actor: IndividualActor, range: { from?: string; to?: string }): Promise<RestaurantPlatformOverview>;
  execution(actor: IndividualActor, change?: import("@pizzaos/domain").ExecutionChange): Promise<import("@pizzaos/domain").ExecutionState>;
  power(actor: IndividualActor, change?: import("@pizzaos/domain").PowerChange): Promise<import("@pizzaos/domain").PowerState>;
  sentry(actor: IndividualActor, change?: import("@pizzaos/domain").SentryChange): Promise<import("@pizzaos/domain").SentryState>;
  agentRun(actor: IndividualActor, expectedId?: string | null): Promise<import("@pizzaos/domain").AgentRun | null>;
  agentReports(actor: IndividualActor): Promise<import("@pizzaos/domain").AgentReport[]>;
  aiUsage(actor: IndividualActor): Promise<PlatformAiUsage>;
  cashOrders?(actor: IndividualActor, storeId: string, input: { enabled: boolean; expectedRevision: string }): Promise<NonNullable<RestaurantStoreOverview["cashOrders"]>>;
  siteVisibility(actor: IndividualActor, storeId: string, input: RestaurantSiteVisibilityChange): Promise<RestaurantSiteVisibility>;
  store(actor: IndividualActor, storeId: string): Promise<RestaurantStoreOverview>;
  connect(actor: IndividualActor, storeId: string, mode: "new" | "existing"): Promise<{ url: string }>;
  billingProfile(actor: IndividualActor, storeId: string): Promise<RestaurantBillingProfile>;
  saveBillingDetails(actor: IndividualActor, storeId: string, input: RestaurantBillingDetailsPatch): Promise<RestaurantBillingDetails>;
  saveBillingVat(actor: IndividualActor, storeId: string, input: RestaurantBillingVatChange): Promise<RestaurantBillingVat[]>;
  startBillingCard(actor: IndividualActor, storeId: string, requestId: string): Promise<RestaurantCardSetup>;
  confirmBillingCard(actor: IndividualActor, storeId: string, input: RestaurantCardSetupConfirmation): Promise<RestaurantBillingCard>;
  invoicePdf(actor: IndividualActor, storeId: string, invoiceId: string): Promise<string>;
  prepareInvoicePayment(actor: IndividualActor, storeId: string, invoiceId: string, input: RestaurantInvoicePaymentChoice): Promise<RestaurantInvoicePayment>;
  reconcileInvoicePayment(actor: IndividualActor, storeId: string, invoiceId: string): Promise<RestaurantInvoicePayment>;
  renewal(actor: IndividualActor, storeId: string, input: { expected: boolean; enabled: boolean; expectedPeriodEndsAt?: string }): Promise<RestaurantStoreOverview>;
  publish(actor: IndividualActor, storeId: string, subdomain: string, approval: AgreementApproval): Promise<RestaurantStoreOverview>;
}

const prefix = "/v1/pilot/restaurant-onboarding";
const textField = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
const registrationFields = { firstName: textField(100), lastName: textField(100), phone: textField(32), restaurantName: textField(150), address: textField(250) };
const strict = (properties: Record<string, object>) => ({ type: "object", properties, additionalProperties: false });
const body = (properties: Record<string, object>) => ({ body: { ...strict(properties), required: Object.keys(properties) } });

function exactBody(keys: string[]) {
  return async (request: FastifyRequest) => {
    const value = request.body;
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length
      || keys.some(key => !Object.hasOwn(value, key) || typeof (value as Record<string, unknown>)[key] !== "string")) {
      throw new OrderingError("invalid_input", "Dati della richiesta non validi.");
    }
  };
}

function invalid(): never {
  throw new OrderingError("invalid_input", "Dati della richiesta non validi.");
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function fields(value: unknown, keys: string[]) {
  const record = object(value);
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key))) invalid();
  return record;
}

function identifier(value: unknown, prefix = "") {
  if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,120}$/.test(value) || !value.startsWith(prefix)) invalid();
  return value;
}

function commercialChange(value: unknown): RestaurantCommercialChange {
  const { action, revision, cents, plan, until } = object(value);
  identifier(revision);
  if (typeof revision !== "string") invalid();
  if (action === "price" || action === "wire") {
    fields(value, ["action", "revision", "cents"]);
    if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 1 || cents > 99999999) invalid();
    return { action, revision, cents };
  }
  if (action === "plan" && (plan === "essential" || plan === "grow")) {
    fields(value, ["action", "revision", "plan"]);
    return { action, revision, plan };
  }
  if (action === "extend" && typeof until === "string" && Number.isFinite(Date.parse(until))) {
    fields(value, ["action", "revision", "until"]);
    return { action, revision, until };
  }
  if (action === "cancel" || action === "resume") {
    fields(value, ["action", "revision"]);
    return { action, revision };
  }
  invalid();
}

const detailFields = {
  name: 150, email: 254, line1: 200, line2: 200, city: 100, state: 100, postalCode: 32, country: 2
} satisfies Record<keyof RestaurantBillingDetails, number>;

function detailsPatch(value: unknown): RestaurantBillingDetailsPatch {
  const record = object(value);
  const patch: RestaurantBillingDetailsPatch = {};
  for (const [field, raw] of Object.entries(record)) {
    if (!Object.hasOwn(detailFields, field)) invalid();
    const key = field as keyof RestaurantBillingDetails;
    const change = fields(raw, ["expected", "value"]);
    const expected = change.expected;
    const replacement = change.value;
    if (expected !== null && (typeof expected !== "string" || expected.length > 500)) invalid();
    if (replacement === null && (key === "line2" || key === "state")) {
      patch[key] = { expected, value: null };
      continue;
    }
    if (typeof replacement !== "string" || [...replacement].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) invalid();
    const text = replacement.trim();
    if (!text || text.length > detailFields[key]
      || (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text))
      || (key === "country" && !/^[A-Z]{2}$/.test(text))) invalid();
    patch[key] = { expected, value: text };
  }
  return patch;
}

function vatInput(value: unknown): RestaurantBillingVatChange {
  const input = fields(value, ["requestId", "expected", "value"]);
  const expected = input.expected === null ? null : fields(input.expected, ["id", "value"]);
  if (expected && (typeof expected.value !== "string" || !/^[A-Z0-9]{3,32}$/.test(expected.value))) invalid();
  const replacement = typeof input.value === "string" ? input.value.toUpperCase().replace(/\s/g, "") : input.value;
  if (replacement !== null && (typeof replacement !== "string" || !/^[A-Z]{2}[A-Z0-9]{2,20}$/.test(replacement))) invalid();
  if (!expected && replacement === null) invalid();
  return { requestId: identifier(input.requestId), expected: expected
    ? { id: identifier(expected.id, "txi_"), value: String(expected.value) } : null, value: replacement };
}

function paymentChoice(value: unknown): RestaurantInvoicePaymentChoice {
  const method = object(value).method;
  if (method !== "saved" && method !== "new") invalid();
  const input = fields(value, method === "saved" ? ["method", "expectedDueCents", "expectedCardRevision"] : ["method", "expectedDueCents"]);
  const expectedDueCents = input.expectedDueCents;
  if (typeof expectedDueCents !== "number" || !Number.isSafeInteger(expectedDueCents) || expectedDueCents < 1) invalid();
  return method === "saved" ? { method, expectedDueCents, expectedCardRevision: identifier(input.expectedCardRevision) }
    : { method, expectedDueCents };
}

function renewalInput(value: unknown) {
  const record = object(value);
  const hasPeriod = Object.hasOwn(record, "expectedPeriodEndsAt");
  const input = fields(value, hasPeriod ? ["expected", "enabled", "expectedPeriodEndsAt"] : ["expected", "enabled"]);
  const { expected, enabled, expectedPeriodEndsAt } = input;
  if (typeof expected !== "boolean" || typeof enabled !== "boolean") invalid();
  if (!hasPeriod) return { expected, enabled };
  if (typeof expectedPeriodEndsAt !== "string" || expectedPeriodEndsAt.length > 32
    || !Number.isFinite(Date.parse(expectedPeriodEndsAt))) invalid();
  return { expected, enabled, expectedPeriodEndsAt };
}

export function registerRestaurantOnboardingRoutes(app: FastifyInstance, options: {
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  onboarding: RestaurantOnboardingPort;
  callback?(actor: IndividualActor, state: string, code?: string): Promise<string>;
  adminOrigin?: string;
  pilotAdminOrigin?: string;
}): void {
  const { onboarding } = options;
  app.register(async routes => {
    routes.addHook("onRequest", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const origin = request.headers["x-pizzaos-origin"];
      if (options.adminOrigin && origin !== options.adminOrigin && (!options.pilotAdminOrigin || origin !== options.pilotAdminOrigin)) {
        throw new OrderingError("forbidden", "Funzione disponibile nell’area amministrativa.");
      }
    });
    async function actor(request: FastifyRequest) {
      const current = await options.authenticate(request);
      if (!current) throw new OrderingError("unauthorized", "Accedi per continuare.");
      return current;
    }
    routes.get<{ Querystring: { trialId?: string } }>("/registration", async request => {
      const current = await actor(request);
      return request.query.trialId === undefined ? onboarding.registration(current)
        : onboarding.registration(current, identifier(request.query.trialId));
    });
    routes.put<{ Body: RestaurantRegistrationInput }>("/registration", { schema: body(registrationFields), preValidation: exactBody(Object.keys(registrationFields)) },
      async request => onboarding.saveRegistration(await actor(request), request.body));
    routes.post<{ Body: RestaurantTrial }>("/registration/trial", { preValidation: async request => {
      const raw = object(request.body);
      fields(raw, ["requestId", "revision", "details", "plan", ...(Object.hasOwn(raw, "attribution") ? ["attribution"] : [])]);
      if (!Number.isSafeInteger(raw.revision) || typeof raw.requestId !== "string" || typeof raw.plan !== "string") invalid();
      const details = fields(raw.details, Object.keys(registrationFields));
      if (Object.values(details).some(value => typeof value !== "string")) invalid();
    }, schema: { body: {
      ...strict({ requestId: { type: "string", format: "uuid" }, plan: { enum: ["essential", "grow"] },
        revision: { type: "integer", minimum: 0 }, details: body(registrationFields).body,
        attribution: { type: "object" } }), required: ["requestId", "plan", "revision", "details"]
    } } }, async request => onboarding.trial(await actor(request), request.body));
    routes.post<{ Params: { id: string } }>("/stores/:id/commercial", async request => ({
      revision: await onboarding.commercial(await actor(request), identifier(request.params.id), commercialChange(request.body))
    }));
    routes.post<{ Params: { id: string } }>("/stores/:id/commercial/checkout", async request =>
      onboarding.trialCheckout(await actor(request), identifier(request.params.id), identifier(fields(request.body, ["revision"]).revision)));
    routes.post("/registration/checkout", async request => onboarding.checkout(await actor(request)));
    routes.post<{ Params: { id: string } }>("/stores/:id/connect/invite", async request => {
      const current = await actor(request);
      const { expectedRevision } = fields(request.body, ["expectedRevision"]);
      return onboarding.inviteStripe(current, identifier(request.params.id), identifier(expectedRevision));
    });
    routes.post<{ Params: { id: string } }>("/stores/:id/grow/checkout",
      async request => onboarding.existingGrowCheckout(await actor(request), request.params.id));
    routes.get<{ Querystring: { from?: string; to?: string } }>("/platform", { schema: { querystring: strict({ from: textField(10), to: textField(10) }) } },
      async request => onboarding.platform(await actor(request), request.query));
    routes.post<{ Params: { id: string } }>("/platform/demos/:id/transfer", async request => {
      const current = await actor(request);
      if (!onboarding.transfer) throw new OrderingError("service_unavailable", "Trasferimento non disponibile");
      return onboarding.transfer(current, request.params.id, request.body);
    });
    routes.get("/platform/agents/execution", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return onboarding.execution(await actor(request));
    });
    routes.post("/platform/agents/execution", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const current = await actor(request);
      const change = executionChange.safeParse(request.body);
      if (!change.success) invalid();
      return onboarding.execution(current, change.data);
    });
    routes.get("/platform/agents/power", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return onboarding.power(await actor(request));
    });
    routes.post("/platform/agents/power", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const current = await actor(request);
      const change = powerInput.safeParse(request.body);
      if (!change.success) invalid();
      return onboarding.power(current, change.data);
    });
    routes.get("/platform/agents/sentry", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return onboarding.sentry(await actor(request));
    });
    routes.post("/platform/agents/sentry", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const current = await actor(request);
      const change = changeInput.safeParse(request.body);
      if (!change.success) invalid();
      return onboarding.sentry(current, change.data);
    });
    routes.get("/platform/agents/run", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return { run: await onboarding.agentRun(await actor(request)) };
    });
    routes.post("/platform/agents/run", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      const current = await actor(request);
      const { expectedId } = fields(request.body, ["expectedId"]);
      return { run: await onboarding.agentRun(current, expectedId === null ? null : identifier(expectedId)) };
    });
    routes.get("/platform/agents", async (request, reply) => {
      reply.header("Cache-Control", "private, no-store");
      return onboarding.agentReports(await actor(request));
    });
    if(onboarding.claimProposal){
      const claim=onboarding.claimProposal;
      routes.post("/registration/proposal",async request=>claim(await actor(request),identifier(fields(request.body,["id"]).id)));
    }
    if (onboarding.proposals) {
      const proposals = onboarding.proposals;
      routes.post("/platform/proposals", async request => proposals.admin(await actor(request), request.body));
      routes.post("/proposal", async request => proposals.recipient(request.body));
    }
    routes.get("/platform/ai-usage", async request => onboarding.aiUsage(await actor(request)));
    const cashOrders = onboarding.cashOrders;
    if (cashOrders) routes.patch<{ Params: { id: string } }>("/stores/:id/cash-orders", async request => {
      const current = await actor(request);
      const { expectedRevision, enabled } = fields(request.body, ["expectedRevision", "enabled"]);
      if (typeof enabled !== "boolean") invalid();
      return cashOrders(current, identifier(request.params.id), { expectedRevision: identifier(expectedRevision), enabled });
    });
    routes.patch<{ Params: { id: string } }>("/stores/:id/site-visibility", async request => {
      const current = await actor(request);
      const { expectedRevision, hidden } = fields(request.body, ["expectedRevision", "hidden"]);
      if (typeof hidden !== "boolean") invalid();
      return onboarding.siteVisibility(current, identifier(request.params.id), { expectedRevision: identifier(expectedRevision), hidden });
    });
    routes.get<{ Params: { id: string } }>("/stores/:id", async request => onboarding.store(await actor(request), request.params.id));
    routes.post<{ Params: { id: string }; Body: { mode: "new" | "existing" } }>("/stores/:id/connect",
      { schema: body({ mode: { type: "string", enum: ["new", "existing"] } }), preValidation: exactBody(["mode"]) },
      async request => onboarding.connect(await actor(request), request.params.id, request.body.mode));
    routes.get<{ Params: { id: string } }>("/stores/:id/billing",
      async request => onboarding.billingProfile(await actor(request), request.params.id));
    routes.patch<{ Params: { id: string } }>("/stores/:id/billing/details",
      async request => onboarding.saveBillingDetails(await actor(request), request.params.id, detailsPatch(request.body)));
    routes.patch<{ Params: { id: string } }>("/stores/:id/billing/vat",
      async request => onboarding.saveBillingVat(await actor(request), request.params.id, vatInput(request.body)));
    routes.post<{ Params: { id: string } }>("/stores/:id/billing/card/setup", async request =>
      onboarding.startBillingCard(await actor(request), request.params.id, identifier(fields(request.body, ["requestId"]).requestId)));
    routes.post<{ Params: { id: string } }>("/stores/:id/billing/card/confirm", async request => {
      const current = await actor(request);
      const input = fields(request.body, ["setupId", "expected"]);
      return onboarding.confirmBillingCard(current, request.params.id, {
        setupId: identifier(input.setupId, "seti_"), expected: input.expected === null ? null : identifier(input.expected)
      });
    });
    routes.get<{ Params: { id: string; invoiceId: string } }>("/stores/:id/billing/invoices/:invoiceId/pdf", async (request, reply) => {
      const { id, invoiceId } = request.params;
      const url = await onboarding.invoicePdf(await actor(request), id, identifier(invoiceId, "in_"));
      return reply.header("referrer-policy", "no-referrer").redirect(url);
    });
    routes.post<{ Params: { id: string; invoiceId: string } }>("/stores/:id/billing/invoices/:invoiceId/payment", async request => {
      const { id, invoiceId } = request.params;
      return onboarding.prepareInvoicePayment(await actor(request), id, identifier(invoiceId, "in_"), paymentChoice(request.body));
    });
    routes.post<{ Params: { id: string; invoiceId: string } }>("/stores/:id/billing/invoices/:invoiceId/reconcile", async request => {
      const { id, invoiceId } = request.params;
      return onboarding.reconcileInvoicePayment(await actor(request), id, identifier(invoiceId, "in_"));
    });
    routes.post<{ Params: { id: string } }>("/stores/:id/renewal",
      async request => onboarding.renewal(await actor(request), request.params.id, renewalInput(request.body)));
    routes.get<{ Params: { id: string } }>("/stores/:id/agreements", async request =>
      onboarding.agreements(await actor(request), request.params.id));
    routes.post<{ Params: { id: string } }>("/stores/:id/agreements", async request => {
      const current = await actor(request);
      const { expected, capacity, conditions, processing, privacyRead } = fields(request.body,
        ["expected", "capacity", "conditions", "processing", "privacyRead"]);
      if (conditions !== true || processing !== true || privacyRead !== true
        || (capacity !== "owner" && capacity !== "representative")) invalid();
      return onboarding.acceptAgreements(current, request.params.id,
        { expected: identifier(expected), capacity, conditions, processing, privacyRead });
    });
    routes.get("/platform/agreements", async request => onboarding.agreementNotice(await actor(request)));
    routes.post("/platform/agreements", async request => {
      const current = await actor(request);
      const { previous, candidate } = fields(request.body, ["previous", "candidate"]);
      return onboarding.agreementNotice(current, { previous: previous === null ? null : identifier(previous), candidate: identifier(candidate) });
    });
    routes.post<{ Params: { id: string } }>("/stores/:id/publish", async request => {
      const current = await actor(request);
      const { subdomain, receiptId, checkedRegister } = fields(request.body, ["subdomain", "receiptId", "checkedRegister"]);
      if (checkedRegister !== true || typeof subdomain !== "string" || !subdomain || subdomain.length > 63) invalid();
      return onboarding.publish(current, request.params.id, subdomain, { receiptId: identifier(receiptId), checkedRegister });
    });
    const completeConnect = options.callback;
    if (completeConnect) routes.get<{ Querystring: { state?: string; code?: string } }>("/connect/callback", async (request, reply) => {
      const current = await options.authenticate(request);
      if (!current) return reply.redirect("/accesso?area=registrazione");
      const { state, code } = request.query;
      if (typeof state !== "string") return reply.redirect("/operazioni/integrazioni?stripe=interrotto");
      return reply.redirect(await completeConnect(current, state, typeof code === "string" ? code : undefined));
    });
  }, { prefix });
}
