import { registerRequestLimits, type requestLimits } from "./request-limits";
import { isStoreClientPalette } from "./store-client-palette";
import { attachOfferPrincipals, offerPrincipals } from "./store-promotions/state";
import { offerGuestCapability } from "./store-promotions/http";
import Fastify, { LogController, type FastifyRequest, type FastifyBaseLogger } from "fastify";
import { randomUUID } from "node:crypto";
import { classifyFailure, createDiagnostics, type Diagnostics } from "./diagnostics";
import { DELIVERY_ADDRESS_QUERY_MAX_LENGTH, DELIVERY_ADDRESS_QUERY_MIN_LENGTH, STORE_LOGO_MAX_ZOOM, STORE_LOGO_MIN_ZOOM, isIngredientPreparation, isStoreLogoCrop } from "@pizzaos/domain";
import type { AssistedCartPreview, IndividualActor, IndividualAction, IndividualAdditionRequest, IndividualLine, IndividualCart, IndividualCheckout, IndividualStore } from "@pizzaos/domain";
import type { DeliveryAddressAutocomplete, DeliveryAddressLocation } from "./delivery-address-autocomplete";
import type { OrderingService } from "./ordering-contract";
import { OrderingError } from "./ordering-service";
import { normalizePromotionSelection } from "./promotions/selection";
import { registerOperationalBoardRoutes } from "./operational-board-http";
import { registerMenuRoutes } from "./menu-http";
import {demandContext,finishDemand} from "./checkout-demand";
import { registerCustomerClassificationRoutes } from "./customer-classification";
import { registerCustomerContactRoutes, type CustomerContactRepository } from "./customer-contact";
import { registerIngredientRemovalRoutes } from "./ingredient-removal-http";
import { validateMenuSelections } from "./menu-catalog";
import { validateMealSelections } from "./product-types";
import type { MenuImages } from "./menu-images";
import { registerStoreHeaderRoutes } from "./store-header";
import { registerStoreLogoRoutes } from "./store-logo";
import { storeAddressLimit } from "./store-address";
import { authorizeOrderingSiteRoute, findOrderingSite, orderingSubdomainForOrigin, type OrderingSite, type OrderingSites } from "./ordering-sites";

export interface OrderingHttpOptions {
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
const text = { type: "string", minLength: 1, maxLength: 500 };
const notes = { type: "string", maxLength: 2000 };
const cents = { type: "integer", minimum: 0, maximum: 100000000 };
const recipe = { type: "object", additionalProperties: { type: ["number", "null"], minimum: 0.001, maximum: 100000000 } };
const line = { type: "object", additionalProperties: false, required: ["productId", "quantity", "optionIds", "notes"], properties: {
  promotionActivationId: text,
  kind: { enum: ["product", "pizza_taste", "pizza_formula"] }, productId: text, quantity: { type: "integer", minimum: 1, maximum: 100 },
  optionIds: { type: "array", maxItems: 50, uniqueItems: true, items: text }, notes,
  selections: { type: "array", maxItems: 50, items: { type: "object", additionalProperties: false,
    required: ["optionId", "quantity"], properties: { optionId: text, quantity: { type: "integer", minimum: 1, maximum: 100 } } } },
  mealSelections: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false,
    required: ["stepId", "productId", "removedIngredientIds", "notes"], properties: { stepId: text, productId: text,
      quantity: { type: "integer", minimum: 1, maximum: 100 }, doughOptionId: text,
      removedIngredientIds: { type: "array", maxItems: 100, uniqueItems: true, items: text }, notes: { type: "string", maxLength: 1000 } } } }
} };
const cart = { type: "object", additionalProperties: false, required: ["storeId", "lines", "mode", "slotId", "notes"], properties: {
  storeId: text, priceToken: { type: "string", minLength: 36, maxLength: 36 }, lines: { type: "array", minItems: 1, maxItems: 100, items: line },
  mode: { enum: ["pickup", "delivery"] }, slotId: { anyOf: [text, { type: "null" }] }, flexibleSlotId: text, notes, deliveryInstructions: { type: "string", maxLength: 500 },
  benefits: { type: "object", additionalProperties: false, required: ["couponCodes", "redeemReward"], properties: { couponCodes: { type: "array", maxItems: 10, items: { type: "string" } }, redeemReward: { type: "boolean" } } },
  address: { type: "object", additionalProperties: false, required: ["text", "latitude", "longitude"], properties: {
    text, coordinatesAt: { type: "integer", minimum: 1 }, latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 }
  } }
} };
const foodLabels = { type: "array", maxItems: 32, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 100 } };
const food = { type: "object", additionalProperties: false, required: ["contains", "mayContain"], properties: { contains: foodLabels, mayContain: foodLabels } };
const store = { type: "object", additionalProperties: false, required: ["id", "name", "latitude", "longitude", "acceptingOrders", "deliveryBands", "ingredients", "products", "slots"], properties: {
  reservedIngredients: { type: "object", additionalProperties: { type: "number", minimum: 0 } },
  configurationRevision: { type: "string", pattern: "^[a-f0-9]{64}$" },
  logoImageId: { anyOf: [text, { type: "null" }] },
  headerImageId: { anyOf: [text, { type: "null" }] },
  clientPalette: { anyOf: [{ type: "object", additionalProperties: false, required: ["primary", "secondary"], properties: { primary: { type: "string", pattern: "^#[a-fA-F0-9]{6}$" }, secondary: { type: "string", pattern: "^#[a-fA-F0-9]{6}$" } } }, { type: "null" }] },
  logoBackgroundColor: { anyOf: [{ type: "string", pattern: "^#[a-fA-F0-9]{6}$" }, { type: "null" }] },
  logoCrop: { anyOf: [{ type: "object", additionalProperties: false, required: ["x", "y", "zoom"], properties: {
    x: { type: "number", minimum: 0, maximum: 1 }, y: { type: "number", minimum: 0, maximum: 1 },
    zoom: { type: "number", minimum: STORE_LOGO_MIN_ZOOM, maximum: STORE_LOGO_MAX_ZOOM }
  } }, { type: "null" }] },
  outOfStockBehavior: { enum: ["allow", "disable", "hide"] },
  orderingSubdomain: { type: "string", minLength: 1, maxLength: 63 },
  address: { type: "string", minLength: 1, maxLength: storeAddressLimit },
  addressConfirmation: { type: "string", minLength: 1, maxLength: 4044 },
  orderSchedule: { type: "object", additionalProperties: false, required: ["revision", "days"], properties: {
    services: { type: "object" },
    revision: { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
    days: { type: "array", minItems: 7, maxItems: 7, items: { type: "object", additionalProperties: false, required: ["weekday", "windows"], properties: {
      weekday: { type: "integer", minimum: 1, maximum: 7 },
      windows: { type: "array", maxItems: 1440, items: { type: "object", additionalProperties: false, required: ["startMinute", "endMinute", "capacity"], properties: {
        startMinute: { type: "integer", minimum: 0, maximum: 1439 }, endMinute: { type: "integer", minimum: 1, maximum: 1440 },
        capacity: { type: "integer", minimum: 0, maximum: 10000 }
      } } }
    } } }
  } },
  // Service validation rejects unknown keys and unsafe URLs without AJV stripping or coercion.
  publicInformation: {},
  timeZone: { type: "string", minLength: 1, maxLength: 100 },
  id: text, name: text, contactEmail: { anyOf: [{ type: "string", format: "email", maxLength: 254 }, { const: "" }] }, contactPhone: { type: "string", maxLength: 100 }, latitude: { type: "number", minimum: -90, maximum: 90 }, longitude: { type: "number", minimum: -180, maximum: 180 }, acceptingOrders: { type: "boolean" },
  deliveryBands: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["upToKm", "feeCents", "minimumCents"], properties: { upToKm: { type: "number", minimum: 0, maximum: 1000 }, feeCents: cents, minimumCents: cents } } },
  ingredients: { type: "array", maxItems: 1000, items: { type: "object", additionalProperties: false, required: ["id", "name", "stock"], properties: { id: text, name: text, unit: { enum: ["kg", "g", "L", "ml", "pz"] }, productDose: { type: ["number", "null"], minimum: 0.001, maximum: 100000000 }, stock: { type: ["number", "null"], minimum: 0, maximum: 100000000 }, food, preparation: {},
    extra: { type: "object", additionalProperties: false, required: ["enabled", "priceCents", "dose"], properties: {
      enabled: { type: "boolean" }, priceCents: { type: ["integer", "null"], minimum: 0, maximum: 100000000 },
      dose: { type: ["number", "null"], minimum: 0.001, maximum: 100000000 },
      order: { type: "integer", minimum: 0, maximum: 100000000 }
    } }
  } } },
  products: { type: "array", maxItems: 1000, items: { type: "object", additionalProperties: false, required: ["id", "name", "description", "priceCents", "available", "allergens", "ingredients", "options"], properties: {
    id: text, name: text, description: notes, priceCents: cents, available: { type: "boolean" }, ingredients: recipe, ingredientPreparation: {},
    productType: { enum: ["pizza", "sandwich", "product", "box", "meal"] }, meal: { type: "object" },
    allergens: { type: "array", maxItems: 50, items: text },
    options: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["id", "name", "priceCents", "ingredients"], properties: { id: text, name: text, priceCents: cents, ingredients: recipe } } }
  } } },
  slots: { type: "array", maxItems: 2000, items: { type: "object", additionalProperties: false, required: ["id", "startsAt", "capacity"], properties: { id: text, startsAt: { type: "string", format: "date-time" }, capacity: { type: "integer", minimum: 0, maximum: 10000 } } } }
} };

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
    if (options.environmentCopy && route === "/v1/internal/store-copy/:from") return;
    if (options.releaseControl && route === "/v1/internal/releases/:action") return;
    if (["/v1/stripe/webhook", "/v1/stripe/connect-webhook", "/health", "/v1/site/images/:id"].includes(route) || options.mcpPublicRoutes?.has(route)) return;
    if (options.authorizeProxy && !options.authorizeProxy(request)) {
      return reply.code(403).send({ code: "forbidden", message: "Accesso non consentito." });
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
  app.get("/health", async () => ({ status: "ok" }));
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
  async function rawEconomicInput(request: FastifyRequest) {
    const body: unknown = request.body;
    const invalid = () => { throw new OrderingError("invalid_input", "Controlla i dati inseriti."); };
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
    const input = body as Record<string, unknown>;
    const staff = request.routeOptions.url?.startsWith("/v1/pilot/operator/");
    const allowed = staff ? request.routeOptions.url?.endsWith("/quote") ? ["cart", "surface", "edit"]
      : ["cart", "surface", "edit", "confirmWork", "settledDifferenceCents", "channel", "name", "phone", "collectedExternally", "confirmOverride", "fingerprint", "idempotencyKey"]
      : request.routeOptions.url === "/v1/pilot/quote" ? ["cart"] : ["cart", "fingerprint", "phone", "method", "wallet", "simulation", "idempotencyKey"];
    if (Object.keys(input).some(key => !allowed.includes(key))) return invalid();
    const rawCart = input.cart;
    if (!rawCart || typeof rawCart !== "object" || Array.isArray(rawCart)) return invalid();
    const cartInput = rawCart as Record<string, unknown>;
    if (Object.keys(cartInput).some(key => !["storeId", "lines", "mode", "slotId", "flexibleSlotId", "notes", "deliveryInstructions", "address", "benefits", "priceToken"].includes(key))) return invalid();
    if (cartInput.priceToken !== undefined && typeof cartInput.priceToken !== "string") return invalid();
    if (cartInput.deliveryInstructions !== undefined && typeof cartInput.deliveryInstructions !== "string" || typeof cartInput.storeId !== "string" || typeof cartInput.notes !== "string" || typeof cartInput.mode !== "string" || (cartInput.slotId !== null && typeof cartInput.slotId !== "string")) return invalid();
    if (cartInput.flexibleSlotId !== undefined && (typeof cartInput.flexibleSlotId !== "string" || !cartInput.flexibleSlotId.trim() || cartInput.slotId === null)) return invalid();
    if (staff && ((input.confirmWork !== undefined && typeof input.confirmWork !== "boolean") ||
        (input.settledDifferenceCents !== undefined && !Number.isSafeInteger(input.settledDifferenceCents)) ||
        (input.confirmOverride !== undefined && typeof input.confirmOverride !== "boolean") ||
        (input.collectedExternally !== undefined && typeof input.collectedExternally !== "boolean") ||
        ["name", "phone", "fingerprint", "idempotencyKey"].some(key => input[key] !== undefined && typeof input[key] !== "string"))) return invalid();
    if (!staff && allowed.length > 1 && ["fingerprint", "phone", "method", "idempotencyKey"].some(key => typeof input[key] !== "string")) return invalid();
    if (cartInput.benefits !== undefined) { try { normalizePromotionSelection(cartInput.benefits); } catch { return invalid(); } }
    if (Array.isArray(cartInput.lines)) for (const entry of cartInput.lines) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return invalid();
      const row = entry as Record<string, unknown>;
      if (Object.keys(row).some(key => !["promotionActivationId", "kind", "productId", "quantity", "optionIds", "notes", "selections", "mealSelections"].includes(key)) || row.promotionActivationId !== undefined && typeof row.promotionActivationId !== "string" || typeof row.quantity !== "number" || typeof row.productId !== "string" || typeof row.notes !== "string" || !Array.isArray(row.optionIds) || row.optionIds.some(value => typeof value !== "string")) return invalid();
      if (row.selections !== undefined) validateMenuSelections(row.selections, message => { throw new OrderingError("invalid_input", message); });
      if (row.mealSelections !== undefined) validateMealSelections(row.mealSelections, message => { throw new OrderingError("invalid_input", message); });
    }
    if (cartInput.address !== undefined) {
      if (!cartInput.address || typeof cartInput.address !== "object" || Array.isArray(cartInput.address)) return invalid();
      const address = cartInput.address as Record<string, unknown>;
      if (Object.keys(address).some(key => !["text", "latitude", "longitude", "coordinatesAt"].includes(key)) || typeof address.text !== "string" || typeof address.latitude !== "number" || typeof address.longitude !== "number") return invalid();
    }
  }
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
  async function rawAdditionInput(request: FastifyRequest) {
    const value = request.body;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new OrderingError("invalid_input", "Aggiunta non valida.");
    const input = value as Record<string, unknown>;
    const allowed = request.routeOptions.url?.endsWith("/quote") ? ["lines"] : ["lines", "fingerprint", "idempotencyKey"];
    if (Object.keys(input).some(key => !allowed.includes(key)) || !Array.isArray(input.lines)) throw new OrderingError("invalid_input", "Aggiunta non valida.");
    for (const value of input.lines) {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new OrderingError("invalid_input", "Riga aggiunta non valida.");
      const row = value as Record<string, unknown>;
      if (Object.keys(row).some(key => !["kind", "productId", "quantity", "optionIds", "notes", "selections", "mealSelections"].includes(key))) throw new OrderingError("invalid_input", "Campi riga non validi.");
      if (row.mealSelections !== undefined) validateMealSelections(row.mealSelections, message => { throw new OrderingError("invalid_input", message); });
    }
  }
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
  async function rawLogoPresentation(request: FastifyRequest) {
    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) return;
    const input = body as Record<string, unknown>;
    if (Array.isArray(input.ingredients)) for (const ingredient of input.ingredients) {
      if (!ingredient || typeof ingredient !== "object" || Array.isArray(ingredient)) continue;
      const preparation = (ingredient as Record<string, unknown>).preparation;
      if (preparation !== undefined && !isIngredientPreparation(preparation)) throw new OrderingError("invalid_input", "Preparazione ingrediente non valida.");
      const extra = (ingredient as Record<string, unknown>).extra;
      if (!extra || typeof extra !== "object" || Array.isArray(extra)) continue;
      const order = (extra as Record<string, unknown>).order;
      if (order !== undefined && (typeof order !== "number" || !Number.isSafeInteger(order) || order < 0)) {
        throw new OrderingError("invalid_input", "Ordine extra non valido.");
      }
    }
    if (input.clientPalette !== undefined && input.clientPalette !== null && !isStoreClientPalette(input.clientPalette)) {
      throw new OrderingError("invalid_input", "Colori del client non validi.");
    }
    if (input.logoBackgroundColor !== undefined && input.logoBackgroundColor !== null
      && (typeof input.logoBackgroundColor !== "string" || !/^#[a-f\d]{6}$/i.test(input.logoBackgroundColor))) {
      throw new OrderingError("invalid_input", "Colore dello sfondo non valido.");
    }
    if (input.logoCrop !== undefined && input.logoCrop !== null && !isStoreLogoCrop(input.logoCrop)) {
      throw new OrderingError("invalid_input", "Ritaglio del logo non valido.");
    }
  }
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
