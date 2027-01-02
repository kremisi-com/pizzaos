import {
  DELIVERY_ADDRESS_QUERY_MAX_LENGTH, DELIVERY_ADDRESS_QUERY_MIN_LENGTH, type AssistedCartPreview, type IndividualAction,
  type IndividualActor, type IndividualAdditionRequest, type IndividualCart, type IndividualCheckout,
  type IndividualLine, type IndividualStore
} from "@pizzaos/domain";
import Fastify, { LogController, type FastifyBaseLogger, type FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { demandContext, finishDemand } from "./checkout-demand";
import { registerCustomerClassificationRoutes } from "./customer-classification";
import { registerCustomerContactRoutes, type CustomerContactRepository } from "./customer-contact";
import type { DeliveryAddressAutocomplete, DeliveryAddressLocation } from "./delivery-address-autocomplete";
import { classifyFailure, createDiagnostics, type Diagnostics } from "./diagnostics";
import { registerIngredientRemovalRoutes } from "./ingredient-removal-http";
import { registerMenuRoutes } from "./menu-http";
import type { MenuImages } from "./menu-images";
import { registerOperationalBoardRoutes } from "./operational-board-http";
import type { OrderingService } from "./ordering-contract";
import { OrderingError } from "./ordering-error";
import { cart, line, notes, rawAdditionInput, rawEconomicInput, rawLogoPresentation, store, text } from "./ordering-http-input";
import {
  authorizeOrderingSiteRoute, findOrderingSite, orderingSubdomainForOrigin, type OrderingSite, type OrderingSites
} from "./ordering-sites";
import { registerRequestLimits, type requestLimits } from "./request-limits";
import { storeAddressLimit } from "./store-address";
import { registerStoreHeaderRoutes } from "./store-header";
import { registerStoreLogoRoutes } from "./store-logo";
import { offerGuestCapability } from "./store-promotions/http";
import { attachOfferPrincipals, offerPrincipals } from "./store-promotions/state";

export interface OrderingHttpOptions {
  publicReleaseSha?: string;
  paymentsDisabled?: boolean;
  allowAuthorizedCash?: boolean;
  releaseControl?: ReturnType<typeof import("./release-control").configureReleases>;
  requestLimits?: ReturnType<typeof requestLimits>;
  environmentCopy?: ReturnType<typeof import("./restaurant-onboarding/environment-copy").environmentCopy>;
  service: OrderingService;
  authenticate: (request: FastifyRequest) => Promise<IndividualActor | null>;
  authorizeProxy?: (request: FastifyRequest) => boolean;
  mcpPublicRoutes?: ReadonlySet<string>;
  authHandler?: (request: FastifyRequest) => Promise<Response>;
  isDemoRequest?: (request: FastifyRequest) => boolean;
  webhook?: (body: Buffer, signature: string) => Promise<void>;
  connectWebhook?: (body: Buffer, signature: string) => Promise<void>;
  diagnostics?: Diagnostics;
  orderingSites?: OrderingSites;
  customerOrigin?: string;
  deliveryAddressAutocomplete?: DeliveryAddressAutocomplete;
  deliveryAddressLocation?: DeliveryAddressLocation;
  beforeIndividualCart?: (request: FastifyRequest, cart: IndividualCart, actor: IndividualActor | null) => Promise<void>;
  menuImages?: MenuImages;
  suggestQuantities?: import("./quantity-suggestions").SuggestQuantities;
  suggestAllergens?: import("./allergen-suggestions").SuggestAllergens;
  customerContacts?: CustomerContactRepository;
  customerDocuments?: import("./customer-documents").CustomerDocumentStore;
  isCustomerOrigin?: (origin: string) => boolean;
  assistedCarts?: { read(customerId: string, storeId: string, id: string): Promise<AssistedCartPreview | null> };
}

const deliveryAddressSearch = "/v1/pilot/stores/:id/delivery-address-search";
const deliveryAddressLocation = "/v1/pilot/stores/:id/delivery-address-location";
/** HTTP boundary: injectable identity/providers are server wiring, never request-selected. */
export function buildOrderingApp(options: OrderingHttpOptions) {
  const diagnostics = options.diagnostics ?? createDiagnostics();
  const app = Fastify({ loggerInstance: diagnostics.logger as FastifyBaseLogger, logController: new LogController({ disableRequestLogging: true }), requestIdHeader: false, genReqId: () => randomUUID(), bodyLimit: 1024 * 1024 });
  const service = options.service;
  const starts = new WeakMap<FastifyRequest, number>();
  const sites = options.orderingSites;
  const requestSites = new WeakMap<FastifyRequest, OrderingSite>();
  const actors = new WeakMap<FastifyRequest, Promise<IndividualActor | null>>();
  function authenticate(request: FastifyRequest) {
    const cached = actors.get(request);
    if (cached) return cached;
    const actor = options.authenticate(request);
    actors.set(request, actor);
    return actor;
  }
  app.addHook("onRequest", (request, reply, done) => {
    starts.set(request, performance.now());
    reply.header("x-request-id", request.id);
    if (request.routeOptions.url === deliveryAddressSearch || request.routeOptions.url === deliveryAddressLocation) {
      reply.header("cache-control", "no-store");
    }
    diagnostics.run({ operation: "http_request", requestId: request.id, method: request.method, route: request.routeOptions.url ?? "/unknown" }, () => demandContext(request.headers["x-pizzaos-checkout-session"],request.routeOptions.url??"",done));
  });
  registerRequestLimits(app, options);
  registerCustomerContactRoutes(app, options);
  app.addHook("onResponse", async (request, reply) => {
    await finishDemand(reply.statusCode);
    diagnostics.record("http_completed", { operation: "http_request", requestId: request.id, method: request.method,
      route: request.routeOptions.url ?? "/unknown", statusCode: reply.statusCode, durationMs: Math.max(0, performance.now() - (starts.get(request) ?? performance.now())) });
  });
  // Covers explicit 4xx replies as well as exceptions, without changing success DTOs.
  app.addHook("preSerialization", async (request, reply, payload) => {
    if (reply.statusCode >= 400 && payload && typeof payload === "object" && "code" in payload && "message" in payload) return { ...payload, requestId: request.id };
    return payload;
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ code: "not_found", message: "Percorso non disponibile." }));
  app.setErrorHandler((error, request, reply) => {
    const failure = classifyFailure(error);
    diagnostics.report(error, { operation: "http_request", requestId: request.id, method: request.method,
      route: request.routeOptions.url ?? "/unknown", statusCode: failure.statusCode });
    const availability = error instanceof OrderingError && ["inventory_changed", "product_unavailable"].includes(error.code)
      ? error.availability : undefined;
    return reply.code(failure.statusCode).send({ code: failure.code, message: failure.message, requestId: request.id,
      ...(error instanceof OrderingError && error.planningAdvice ? {planningAdvice:error.planningAdvice}:{}),
      ...(availability ? { availability } : {}) });
  });
  app.addHook("onRequest", async (request, reply) => {
    const route = request.routeOptions.url ?? "";
    if (options.paymentsDisabled && request.url.split("?")[0].startsWith("/v1/stripe/")) {
      throw new OrderingError("service_unavailable", "Pagamenti non disponibili.");
    }
    if (options.environmentCopy && route === "/v1/internal/store-copy/:from") return;
    if (options.releaseControl && route === "/v1/internal/releases/:action") return;
    if (["/v1/stripe/webhook", "/v1/stripe/connect-webhook", "/health", "/v1/site/images/:id"].includes(route) || options.mcpPublicRoutes?.has(route)) return;
    if (options.authorizeProxy && !options.authorizeProxy(request)) {
      return reply.code(403).send({ code: "forbidden", message: "Accesso non consentito." });
    }
    if (options.paymentsDisabled && request.method === "POST" && route &&
      (!options.allowAuthorizedCash && (route === "/v1/pilot/checkouts" || route === "/v1/pilot/operator/orders" ||
        route.startsWith("/v1/pilot/groups") || route.startsWith("/v1/pilot/orders/")) ||
        route.startsWith("/v1/pilot/orders/:id/tip") || route.startsWith("/v1/pilot/stores/:id/tips") || route.startsWith("/v1/pilot/stores/:id/customer-membership"))) {
      throw new OrderingError("service_unavailable", "Pagamenti non disponibili.");
    }
    const origin = request.headers["x-pizzaos-origin"];
    if (sites && typeof origin === "string" && !sites.origins.includes(origin)) {
      const subdomain = orderingSubdomainForOrigin(origin, sites.domain);
      const site = subdomain && await findOrderingSite(sites, subdomain);
      if (!site) throw new OrderingError("not_found", "Il sito ordini di questa sede non è configurato.");
      if (request.method !== "GET" && request.headers.origin !== origin) {
        throw new OrderingError("forbidden", "Origine richiesta non consentita.");
      }
      requestSites.set(request, site);
    }
    // Deny by default outside authentication; raw URL prefixes can be percent-encoded.
    if (!request.url.startsWith("/api/pilot/auth/") && options.isDemoRequest?.(request)) {
      return reply.code(403).header("cache-control", "no-store").send({ code: "demo_session", message: "La demo non può accedere alle operazioni reali." });
    }
  });
  app.addHook("preHandler", async request => {
    const site = requestSites.get(request);
    if (sites && (site || (options.customerOrigin && customerOrigin(request) && request.routeOptions.url?.startsWith("/v1/pilot/")))) await authorizeOrderingSiteRoute(request, site, sites, async () => (await authenticate(request))?.id);
  });
  async function authenticateOperator(request: FastifyRequest) {
    if (requestSites.has(request) || (options.customerOrigin && customerOrigin(request))) {
      throw new OrderingError("forbidden", "Operazione riservata alla sede.");
    }
    return authenticate(request);
  }
  app.post<{ Params: { id: string }; Body: import("@pizzaos/domain").StoreCopyRequest }>("/v1/pilot/stores/:id/duplicate", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const actor = await authenticateOperator(request);
    if (request.body && typeof request.body === "object" && Object.hasOwn(request.body, "destination")) {
      if (!actor || !(await service.session(actor)).superadmin) throw new OrderingError("forbidden", "Operazione riservata al SuperAdmin.");
      if (!options.environmentCopy) throw new OrderingError("service_unavailable", "Ambiente di destinazione non collegato.");
      return options.environmentCopy.start(actor.id, request.params.id, request.body);
    }
    return service.duplicateStore(actor, request.params.id, request.body);
  });
  const releases = options.releaseControl;
  if (releases) {
    const requireAdmin = async (request: FastifyRequest) => {
      const origin = request.headers["x-pizzaos-origin"];
      if ((origin !== "https://admin.pilot.pizzaos.app" && origin !== "https://admin.pizzaos.app")
        || (request.method !== "GET" && request.headers.origin !== origin)) throw new OrderingError("forbidden", "Origine non ammessa.");
      const actor = await authenticateOperator(request);
      if (!actor || !(await service.session(actor)).superadmin) throw new OrderingError("forbidden", "Accesso riservato.");
      return actor.id;
    };
    app.get("/v1/pilot/platform/releases", async (request,reply) => {
      reply.header("cache-control","no-store");
      await requireAdmin(request);
      return releases.read();
    });
    app.post("/v1/pilot/platform/releases", async (request,reply) => {
      reply.header("cache-control","no-store");
      return releases.start(await requireAdmin(request),request.body);
    });
    app.post<{ Params: { action:string } }>("/v1/internal/releases/:action", async (request,reply) => {
      reply.header("cache-control","no-store");
      return releases.internal(request.params.action,request.headers.authorization,request.body);
    });
  }
  const copies = options.environmentCopy;
  if (copies) app.post("/v1/pilot/sandbox-access", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const origin = request.headers["x-pizzaos-origin"];
    if ((origin !== "https://admin.pilot.pizzaos.app" && origin !== "https://admin.pizzaos.app")
      || request.headers.origin !== origin) throw new OrderingError("forbidden", "Origine non ammessa.");
    const actor = await authenticateOperator(request);
    if (!actor || !(await service.session(actor)).superadmin) throw new OrderingError("forbidden", "Accesso riservato.");
    return copies.invite(actor.id, request.body);
  });
  if (copies) app.post<{ Params: { from: string } }>("/v1/internal/store-copy/:from", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const { from } = request.params;
    if (from !== "pilot" && from !== "sandbox" && from !== "production") throw new OrderingError("forbidden", "Ambiente non valido.");
    return copies.receive(from, request.body);
  });
  if (service.operationalBoard) registerOperationalBoardRoutes(app, service.operationalBoard, authenticateOperator);
  registerMenuRoutes(app, { service, authenticate, menuImages: options.menuImages });
  registerCustomerClassificationRoutes(app, { service, authenticate });
  registerIngredientRemovalRoutes(app, { ...options, authenticate });
  registerStoreLogoRoutes(app, { service, authenticate, menuImages: options.menuImages });
  registerStoreHeaderRoutes(app, { service, authenticate, menuImages: options.menuImages });
  app.get("/health", async (_request, reply) => {
    if (!options.publicReleaseSha) return { status: "ok" };
    reply.header("cache-control", "no-store");
    return { status: "ok", target: "production", mode: "public", sha: options.publicReleaseSha,
      paymentsDisabled: options.paymentsDisabled === true };
  });
  app.get("/v1/pilot/ordering-site", async request => {
    const site = requestSites.get(request);
    if (!site) throw new OrderingError("not_found", "Il sito ordini di questa sede non è configurato.");
    if (site.hidden) return { hidden: true };
    return site;
  });
  function customerOrigin(request: FastifyRequest) {
    const origin = request.headers["x-pizzaos-origin"];
    return typeof origin === "string" && (requestSites.has(request) || (options.isCustomerOrigin?.(origin) ?? origin === options.customerOrigin));
  }
  app.get("/v1/pilot/session", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const actor = await authenticate(request);
    const session = requestSites.has(request) || (options.customerOrigin && customerOrigin(request)) ? { actor, superadmin: false, storeIds: [] } : await service.session(actor);
    if (!actor || !options.customerDocuments || !customerOrigin(request)) return session;
    return { ...session, documents: await options.customerDocuments.read(actor.id) };
  });
  app.put("/v1/pilot/customer-documents", { bodyLimit: 1024 }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (!customerOrigin(request) || request.headers.origin !== request.headers["x-pizzaos-origin"]) {
      throw new OrderingError("forbidden", "Utilizza l’accesso cliente.");
    }
    const actor = await authenticate(request);
    if (!actor) throw new OrderingError("unauthorized", "Accedi per confermare i documenti.");
    if (!options.customerDocuments) throw new OrderingError("service_unavailable", "Documenti non disponibili.");
    return options.customerDocuments.confirm(actor.id, request.body);
  });
  if (options.assistedCarts) {
    const assistedCarts = options.assistedCarts;
    app.get<{ Params: { id: string } }>("/v1/pilot/assisted-carts/:id", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const site = requestSites.get(request);
      const { id } = request.params;
      const unavailable = () => new OrderingError("not_found", "Carrello non disponibile o scaduto.");
      if (!site || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw unavailable();
      const actor = await authenticate(request);
      if (!actor) throw new OrderingError("unauthorized", "Accedi per aprire il carrello.");
      const preview = await assistedCarts.read(actor.id, site.storeId, id);
      if (!preview) throw unavailable();
      return preview;
    });
  }
  app.get("/v1/pilot/stores", async request => {
    const site = requestSites.get(request);
    const publicOrigin = options.customerOrigin && customerOrigin(request);
    return site ? [await service.catalog(site.storeId)] : service.stores(publicOrigin ? null : await authenticate(request));
  });
  app.get<{ Params: { id: string }; Querystring: { audience?: string } }>("/v1/pilot/stores/:id", async (request, reply) => {
    reply.header("cache-control", "no-store");
    if (request.query.audience === "public") return service.catalog(request.params.id, null);
    const actor = await authenticate(request);
    if (requestSites.has(request) || options.customerOrigin && customerOrigin(request)) {
      return service.customerCatalog ? service.customerCatalog(request.params.id, actor) : service.catalog(request.params.id, null);
    }
    return service.catalog(request.params.id, actor);
  });
  app.post<{ Params: { id: string }; Body: { query?: unknown } | null }>(deliveryAddressSearch, { bodyLimit: 4096 }, async request => {
    const body = request.body;
    const query = typeof body?.query === "string" && Object.keys(body).length === 1 ? body.query.trim() : "";
    if (query.length < DELIVERY_ADDRESS_QUERY_MIN_LENGTH || query.length > DELIVERY_ADDRESS_QUERY_MAX_LENGTH) {
      throw new OrderingError("invalid_input", "Inserisci da 3 a 200 caratteri per cercare l’indirizzo.");
    }
    const { id, latitude, longitude } = await service.catalog(request.params.id, null);
    const provider = options.deliveryAddressAutocomplete;
    const unavailable = "Ricerca indirizzi temporaneamente non disponibile.";
    if (!provider) throw new OrderingError("service_unavailable", unavailable);
    try {
      return await provider.search(query, { id, latitude, longitude });
    } catch {
      throw new OrderingError("service_unavailable", unavailable);
    }
  });
  app.post<{ Params: { id: string }; Body: { latitude?: unknown; longitude?: unknown } | null }>(
    deliveryAddressLocation, { bodyLimit: 4096 }, async (request, reply) => {
      const body = request.body;
      const { latitude, longitude } = body ?? {};
      if (!body || Object.keys(body).length !== 2 || typeof latitude !== "number" || !Number.isFinite(latitude)
        || Math.abs(latitude) > 90 || typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
        throw new OrderingError("invalid_input", "Posizione non valida.");
      }
      await service.catalog(request.params.id, null);
      const locate = options.deliveryAddressLocation;
      const unavailable = "Ricerca indirizzi temporaneamente non disponibile.";
      if (!locate) throw new OrderingError("service_unavailable", unavailable);
      try {
        const address = await locate({ latitude, longitude });
        return reply.type("application/json").send(address);
      } catch {
        throw new OrderingError("service_unavailable", unavailable);
      }
    });
  app.post<{ Params: { id: string }; Body: import("@pizzaos/domain").CartPriceRequest }>("/v1/pilot/stores/:id/cart-prices", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const origin = request.headers["x-pizzaos-origin"];
    if (typeof origin === "string" && request.headers.origin !== origin) throw new OrderingError("forbidden", "Origine richiesta non consentita.");
    if (!service.cartPrices) throw new OrderingError("service_unavailable", "Garanzia prezzi temporaneamente non disponibile.");
    return service.cartPrices(request.params.id, request.body, await options.authenticate(request));
  });
  app.post<{ Body: { cart: IndividualCart } }>("/v1/pilot/quote", { preValidation: rawEconomicInput, schema: { body: { type: "object", required: ["cart"], additionalProperties: false, properties: { cart } } } }, async request => {
    const actor = await options.authenticate(request);
    attachOfferPrincipals(request.body.cart, offerPrincipals({ actor, capability: offerGuestCapability(request) }));
    await options.beforeIndividualCart?.(request, request.body.cart, actor);
    return service.quote(request.body.cart, actor);
  });
  app.post<{ Body: IndividualCheckout }>("/v1/pilot/checkouts", { preValidation: rawEconomicInput, schema: { body: { type: "object", required: ["cart", "fingerprint", "phone", "method", "idempotencyKey"], additionalProperties: false, properties: { cart, fingerprint: text, phone: text, simulation: { enum: ["paid", "declined"] }, wallet: { enum: ["satispay"] }, method: { enum: ["card", "cash"] }, idempotencyKey: text } } } }, async request => {
    const actor = await options.authenticate(request);
    attachOfferPrincipals(request.body.cart, offerPrincipals({ actor, capability: offerGuestCapability(request) }));
    await options.beforeIndividualCart?.(request, request.body.cart, actor);
    return service.checkout(actor, request.body);
  });
  app.post<{ Body: { storeId: string; phone: string } }>("/v1/pilot/operator/contact", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const actor = await authenticateOperator(request);
    if (!request.body || typeof request.body !== "object" || Object.keys(request.body).some(key => !["storeId", "phone"].includes(key))) {
      throw new OrderingError("invalid_input", "Controlla i dati inseriti.");
    }
    const contact = await service.operatorContact(actor, request.body.storeId, request.body.phone);
    return reply.type("application/json").send(contact);
  });
  const operatorFields = { cart, edit: { type: "object", required: ["orderId", "expectedRevision"], additionalProperties: false,
    properties: { orderId: text, expectedRevision: { type: "integer", minimum: 0 } } }, surface: { enum: ["board", "orders"] } };
  app.post<{ Body: import("@pizzaos/domain").OperatorOrderPreview }>("/v1/pilot/operator/quote", {
    preValidation: rawEconomicInput, schema: { body: { type: "object", required: ["cart", "surface"],
      additionalProperties: false, properties: operatorFields } }
  }, async request => service.operatorQuote(await authenticateOperator(request), request.body));
  app.post<{ Body: import("@pizzaos/domain").OperatorOrderInput }>("/v1/pilot/operator/orders", {
    preValidation: rawEconomicInput, schema: { body: { type: "object", additionalProperties: false,
      required: ["cart", "surface", "channel", "fingerprint", "idempotencyKey"],
      properties: { ...operatorFields, channel: { enum: ["phone", "counter", "other", "online"] },
        name: { type: "string", maxLength: 200 }, phone: { type: "string", maxLength: 100 },
        confirmWork: { type: "boolean" }, settledDifferenceCents: { type: "integer" }, confirmOverride: { type: "boolean" }, collectedExternally: { type: "boolean" }, fingerprint: text, idempotencyKey: text } } }
  }, async request => service.operatorOrder(await authenticateOperator(request), request.body));
  app.get<{ Params: { key: string }; Querystring: { storeId: string } }>("/v1/pilot/operator/orders/:key", async (request, reply) => {
    reply.header("cache-control", "no-store");
    return service.recoverOperatorOrder(await authenticateOperator(request), request.query.storeId, request.params.key);
  });
  app.get<{ Querystring: { storeId?: string } }>("/v1/pilot/orders", async request => {
    const actor = await authenticate(request);
    const site = requestSites.get(request);
    return site ? service.orders(actor, undefined, site.storeId) : service.orders(actor, request.query.storeId);
  });
  app.post<{ Params: { id: string } }>("/v1/pilot/orders/:id/reconcile", async request => service.reconcile(await authenticate(request), request.params.id));
  app.post<{ Params: { id: string }; Body: { lines: IndividualLine[] } }>("/v1/pilot/orders/:id/additions/quote", { preValidation: rawAdditionInput, schema: { body: { type: "object", required: ["lines"], additionalProperties: false, properties: { lines: { type: "array", minItems: 1, maxItems: 100, items: line } } } } }, async request => service.additionQuote(await authenticate(request), request.params.id, request.body.lines));
  app.post<{ Params: { id: string }; Body: IndividualAdditionRequest }>("/v1/pilot/orders/:id/additions", { preValidation: rawAdditionInput, schema: { body: { type: "object", required: ["lines", "fingerprint", "idempotencyKey"], additionalProperties: false, properties: { lines: { type: "array", minItems: 1, maxItems: 100, items: line }, fingerprint: text, idempotencyKey: text } } } }, async request => service.additions(await authenticate(request), request.params.id, request.body));
  app.post<{ Params: { id: string }; Body: IndividualAction }>("/v1/pilot/orders/:id/actions", {
    schema: { body: { type: "object", additionalProperties: false, required: ["action"], properties: {
      action: { enum: ["accept", "wait_for_customer", "cancel", "prepare", "ready", "dispatch", "complete", "retry_refund"] },
      unavailableProductIds: { type: "array", uniqueItems: true, maxItems: 100, items: text },
      // The authorized dispatch validates the raw choice and precondition without Ajv coercion.
      riderId: {}, expectedAssignment: {}, collection: {}, externalReturn: {},
    } } },
  }, async request => service.action(await authenticate(request), request.params.id, request.body, requestSites.has(request) || Boolean(options.customerOrigin && customerOrigin(request))));
  app.patch<{ Params: { id: string }; Body: { notes: string } }>("/v1/pilot/orders/:id/notes", { schema: { body: { type: "object", required: ["notes"], additionalProperties: false, properties: { notes } } } }, async request => service.notes(await authenticate(request), request.params.id, request.body.notes));
  app.post<{ Params: { id: string }; Body: { query: string } }>("/v1/pilot/stores/:id/address-search", {
    schema: { body: { type: "object", additionalProperties: false, required: ["query"], properties: {
      query: { type: "string", minLength: 5, maxLength: storeAddressLimit }
    } } }
  }, async (request, reply) => {
    reply.header("cache-control", "no-store");
    return service.searchStoreAddresses(await options.authenticate(request), request.params.id, request.body.query);
  });
  if (service.inventory) {
    const inventory = service.inventory;
    app.post<{ Params: { id: string }; Body: { ingredientIds: string[] } }>("/v1/pilot/stores/:id/inventory/allergen-suggestions", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const actor = await authenticateOperator(request);
      const ids = request.body?.ingredientIds;
      const names = await inventory.names(actor, request.params.id, ids);
      const foods = await options.suggestAllergens?.(request.params.id, names);
      if (!foods) return reply.code(503).send({ code: "unavailable", message: "Generazione AI non disponibile." });
      return ids.map((ingredientId, index) => ({ ingredientId, name: names[index], food: foods[index] ?? null }));
    });
    app.post<{ Params: { id: string }; Body: { ingredientIds: string[] } }>("/v1/pilot/stores/:id/inventory/quantity-suggestions", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const actor = await authenticateOperator(request);
      const ids = request.body?.ingredientIds;
      const names = await inventory.names(actor, request.params.id, ids);
      const quantities = await options.suggestQuantities?.(request.params.id, names);
      if (!quantities) return reply.code(503).send({ code: "unavailable", message: "Generazione AI non disponibile." });
      return ids.map((ingredientId, index) => ({ ingredientId, name: names[index], quantity: quantities[index] ?? null }));
    });
    app.put<{ Params: { id: string }; Body: import("@pizzaos/domain").InventoryMutation }>("/v1/pilot/stores/:id/inventory", async (request, reply) => {
      reply.header("cache-control", "no-store");
      return inventory.save(await options.authenticate(request), request.params.id, request.body);
    });
  }
  if (service.profile) {
    const profile = service.profile;
    app.put<{ Params: { id: string }; Body: import("@pizzaos/domain").StoreProfileInput & { addressConfirmation?: string } }>("/v1/pilot/stores/:id/profile", async (request, reply) => {
      reply.header("cache-control", "no-store");
      if (!request.body || typeof request.body !== "object" || Array.isArray(request.body)) throw new OrderingError("invalid_input", "Profilo non valido.");
      if (request.params.id !== request.body.id) throw new OrderingError("invalid_input", "La sede non corrisponde.");
      const { addressConfirmation, ...configuration } = request.body;
      return profile.save(await options.authenticate(request), configuration, addressConfirmation);
    });
  }
  app.put<{ Params: { id: string }; Body: IndividualStore & { addressConfirmation?: string } }>("/v1/pilot/stores/:id", { preValidation: rawLogoPresentation, schema: { body: store } }, async (request, reply) => {
    if (request.params.id !== request.body.id) return reply.code(400).send({ code: "invalid_input", message: "La sede non corrisponde." });
    const { addressConfirmation, ...configuration } = request.body;
    return service.saveStore(await options.authenticate(request), configuration, addressConfirmation);
  });
  app.post<{ Params: { id: string }; Body: { email: string } }>("/v1/pilot/stores/:id/invitations", { schema: { body: { type: "object", additionalProperties: false, required: ["email"], properties: { email: { type: "string", format: "email", maxLength: 254 } } } } }, async (request, reply) => {
    await service.invite(await options.authenticate(request), request.params.id, request.body.email);
    return reply.code(204).send();
  });
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) => done(null, body));
  app.route({ method: ["GET", "POST"], url: "/api/pilot/auth/*", handler: async (request, reply) => {
    if (!options.authHandler) return reply.code(503).send({ code: "service_unavailable", message: "Accesso non configurato." });
    const response = await options.authHandler(request);
    response.headers.forEach((value, name) => { if (name !== "set-cookie") reply.header(name, value); });
    const cookies = response.headers.getSetCookie();
    if (cookies.length) reply.header("set-cookie", cookies);
    return reply.code(response.status).send(await response.text());
  } });
  app.register(async webhookApp => {
    webhookApp.removeContentTypeParser("application/json");
    webhookApp.addContentTypeParser("application/json", { parseAs: "buffer" }, (_request, body, done) => done(null, body));
    webhookApp.post<{ Body: Buffer }>("/v1/stripe/webhook", async (request, reply) => {
      const signature = request.headers["stripe-signature"];
      if (!options.webhook || typeof signature !== "string") return reply.code(400).send({ code: "invalid_input", message: "Firma webhook mancante." });
      await options.webhook(request.body, signature);
      return { received: true };
    });
    if (options.connectWebhook) {
      const handle = options.connectWebhook;
      webhookApp.post<{ Body: Buffer }>("/v1/stripe/connect-webhook", async (request, reply) => {
        const signature = request.headers["stripe-signature"];
        if (typeof signature !== "string") return reply.code(400).send({ code: "invalid_input", message: "Firma webhook mancante." });
        await handle(request.body, signature);
        return reply.code(204).send();
      });
    }
  });
  return app;
}
