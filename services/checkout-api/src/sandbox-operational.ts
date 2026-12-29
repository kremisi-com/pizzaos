import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import Stripe from "stripe";
import { createPostgresCustomerContacts } from "./customer-contact";
import { createCustomerDocuments } from "./customer-documents";
import { createEntityOrderingRepository } from "./entity-ordering-repository";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import { createPostgresMenuImages } from "./menu-images";
import { OrderingError } from "./ordering-error";
import { assertNewCheckoutContacts } from "./phone-verification/ordering";
import { registerPilotExtensionRoutes } from "./pilot-extensions";
import { createPromotionsOrderingServices, registerPromotionRoutes } from "./promotions";
import { requestLimits } from "./request-limits";
import { configureEnvironmentCopy } from "./restaurant-onboarding/copy-network";
import { registerRestaurantOnboardingRoutes } from "./restaurant-onboarding/http";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";
import { loadRestaurantOrderAccess } from "./restaurant-order-access";
import { createSandboxAuth, createSandboxBootstrapInvite } from "./sandbox-invites";
import { registerStorePromotionRoutes } from "./store-promotions/http";

const adminOrigin = "https://admin.sandbox.pizzaos.app";
const customerOrigin = "https://client.sandbox.pizzaos.app";
const riderOrigin = "https://rider.sandbox.pizzaos.app";
const onboardingRoutes = new Set([
  "GET /v1/pilot/restaurant-onboarding/platform",
  "GET /v1/pilot/restaurant-onboarding/stores/:id",
  "PATCH /v1/pilot/restaurant-onboarding/stores/:id/site-visibility",
]);

const customerOnlyRoutes = new Set([
  "/v1/pilot/customer-contact", "/v1/pilot/customer-documents", "/v1/pilot/food-preferences",
  "/v1/pilot/groups/context", "/v1/pilot/checkouts", "/v1/pilot/quote", "/v1/pilot/stores/:id/cart-prices",
  "/v1/pilot/orders/:id/notes", "/v1/pilot/orders/:id/reconcile",
  "/v1/pilot/orders/:id/additions", "/v1/pilot/orders/:id/additions/quote",
  "/v1/pilot/stores/:id/loyalty", "/v1/pilot/stores/:id/offers/awards",
  "/v1/pilot/stores/:id/offers/:promotionId/context", "/v1/pilot/stores/:id/offers/:promotionId/activate",
  "/v1/pilot/stores/:id/offer-activations/:activationId/context",
]);

function unavailable(): never {
  throw new OrderingError("payment_method_unavailable", "Sono disponibili solo contanti di prova.");
}

function scopeRequest(request: FastifyRequest, route: string) {
  const origin = request.headers["x-pizzaos-origin"];
  if (request.method !== "GET" && request.headers.origin !== origin) throw new OrderingError("forbidden", "Origine non consentita.");
  const rider = route.startsWith("/v1/pilot/rider/");
  if (origin === riderOrigin ? !rider && route !== "/v1/pilot/session"
    : rider || (origin !== adminOrigin && origin !== customerOrigin)) {
    throw new OrderingError("forbidden", "Accesso non consentito.");
  }
  if (origin === adminOrigin) {
    const storeId = (request.query as { storeId?: unknown }).storeId;
    if (customerOnlyRoutes.has(route) || route === "/v1/pilot/orders" && (typeof storeId !== "string" || !storeId.trim())) {
      throw new OrderingError("forbidden", "Operazione riservata al cliente.");
    }
  }
  if (route.startsWith("/v1/pilot/restaurant-onboarding/") && !onboardingRoutes.has(request.method + " " + route)) {
    throw new OrderingError("forbidden", "Operazione non disponibile.");
  }
  const body = request.body as { method?: unknown; wallet?: unknown; simulation?: unknown;
    collection?: { method?: unknown }; collectedExternally?: unknown; externalReturn?: unknown } | undefined;
  if (route === "/v1/pilot/checkouts" && (origin !== customerOrigin || body?.method !== "cash"
    || body.wallet !== undefined || body.simulation !== undefined)) unavailable();
  if (body?.collectedExternally || body?.externalReturn || body?.collection && body.collection.method !== "cash") unavailable();
}

/** Separate composition: no workflow admission, outbox, push, payment transport or external geocoding. */
export async function buildOperationalSandbox(pool: Pool,
  config: { authSecret: string; proxySecret: string; superadminEmails: string[] },
  env: Record<string, string | undefined>): Promise<FastifyInstance> {
  const { superadminEmails } = config;
  const auth = createSandboxAuth(pool, config);
  const environmentCopy = configureEnvironmentCopy(pool, { releaseTarget: "sandbox", superadminEmails }, env,
    (actor, requestId) => createSandboxBootstrapInvite(pool, config, actor, requestId));
  const repository = createEntityOrderingRepository(pool, {
    async enrichContext(connection, state, context, write) {
      await loadRestaurantOrderAccess(connection, state, context, write);
      context.restaurantAccess = Object.fromEntries(Object.keys(state.stores).map(id => [id, {
        published: true, open: true, ...context.restaurantAccess?.[id], stripeAccount: null, card: false,
      }]));
    },
    beforeCommit: assertNewCheckoutContacts,
  });
  const customerDocuments = createCustomerDocuments(pool);
  const images = createPostgresMenuImages(pool);
  const operational = createPromotionsOrderingServices({
    repository, customerDocuments, superadminEmails, storeImages: images,
    operationalSandbox: true, activateOrderCalendar: true, requireServiceCalendar: true, requireCoordinateTime: true,
    payments: { create: unavailable, read: unavailable, cancel: unavailable, refund: unavailable, readRefund: unavailable },
    storeGeocoding: {
      signingSecret: config.authSecret,
      async search(address) { return [{ address, latitude: 0, longitude: 0 }]; },
    },
  });
  const { service, analytics, delivery, offers, promotions } = operational;
  const sessions = new WeakMap<FastifyRequest, ReturnType<typeof auth.authenticate>>();
  function authenticate(request: FastifyRequest) {
    const cached = sessions.get(request);
    if (cached) return cached;
    const actor = auth.authenticate(request).then(user => {
      // These routes combine store membership (email) with customer rights (numeric user ID).
      // Preserve operator checks under the order lock without inheriting personal rights or pricing.
      const route = request.routeOptions.url;
      const shared = route === "/v1/pilot/orders/:id/actions" ||
        request.method === "GET" && (route === "/v1/pilot/stores" || route === "/v1/pilot/stores/:id");
      return user && shared && request.headers["x-pizzaos-origin"] === adminOrigin
        ? { ...user, id: "admin:" + user.id } : user;
    });
    sessions.set(request, actor);
    return actor;
  }
  const app = buildOrderingApp({
    ...auth, authenticate, service, environmentCopy, customerOrigin, customerDocuments, menuImages: images,
    requestLimits: requestLimits(env),
    orderingSites: { domain: "", origins: [adminOrigin, customerOrigin, riderOrigin], repository: operational.repository },
    customerContacts: createPostgresCustomerContacts(pool, { environment: "test" }),
    deliveryAddressAutocomplete: {
      async search(text, { latitude, longitude }) {
        // The client reserves (0, 0) for drafts without a confirmed address.
        const deliveryLatitude = latitude === 0 && longitude === 0 ? 0.00001 : latitude;
        return [{ kind: "address", text, latitude: deliveryLatitude, longitude, coordinatesAt: Date.now() }];
      },
    },
  });
  app.addHook("preValidation", async (request, reply) => {
    const route = request.routeOptions.url ?? "";
    if (route.startsWith("/v1/stripe/")) throw new OrderingError("not_found", "Percorso non disponibile.");
    if (!route.startsWith("/v1/pilot/")) return;
    reply.header("cache-control", "no-store");
    if (!await authenticate(request)) throw new OrderingError("unauthorized", "Accedi per continuare.");
    scopeRequest(request, route);
  });
  // The client and the operator read these projections even for individual orders.
  const groups = createGroupOrderingService({ repository: operational.repository, ordering: service });
  app.get<{ Querystring: { storeId: string } }>("/v1/pilot/groups/context", async request => {
    const { storeId } = request.query;
    if (typeof storeId !== "string" || Object.keys(request.query).length !== 1) throw new OrderingError("invalid_input", "Sede non valida.");
    await service.catalog(storeId, null);
    return groups.context({ actor: await authenticate(request) }, storeId);
  });
  app.get<{ Params: { id: string } }>("/v1/pilot/stores/:id/groups", async request =>
    groups.operations(await authenticate(request), request.params.id));
  // The shared overview factory expects Stripe even when billing is disabled. Never attach credentials or network transport.
  const stripe = new Stripe("disabled", { httpClient: Stripe.createFetchHttpClient(unavailable), maxNetworkRetries: 0 });
  const onboarding = createRestaurantOnboarding({ pool, stripe, adminOrigin, releaseTarget: "sandbox", superadminEmails,
    repository: operational.repository, ordering: service, copyDestinations: environmentCopy?.destinations });
  registerRestaurantOnboardingRoutes(app, { authenticate, onboarding: onboarding.port, adminOrigin });
  registerPilotExtensionRoutes(app, { authenticate, delivery, analytics });
  registerPromotionRoutes(app, { authenticate, promotions });
  registerStorePromotionRoutes(app, { authenticate, offers, images });
  return app;
}
