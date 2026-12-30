import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import Stripe from "stripe";
import { createPostgresCustomerContacts } from "./customer-contact";
import { createCustomerDocuments } from "./customer-documents";
import { createEntityOrderingRepository } from "./entity-ordering-repository";
import { createGroupOrderingService } from "./group/group-service";
import { buildOrderingApp } from "./http-app";
import { createTargetedStripeWebhook } from "./jobs/webhook";
import { createSandboxStripe } from "./sandbox-stripe";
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

const reconcilePath = "/v1/internal/sandbox-reconcile";
function authorizeReconcile(request: FastifyRequest, token?: string) {
  if (!token || token.trim().length < 32 || request.headers.origin || request.headers.cookie) return false;
  const expected = Buffer.from("Bearer " + token);
  const given = Buffer.from(request.headers.authorization ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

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

function scopeRequest(request: FastifyRequest, route: string, cards: boolean) {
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
  if (route === "/v1/pilot/checkouts" && (origin !== customerOrigin || (body?.method !== "cash" && !(cards && body?.method === "card"))
    || body.wallet !== undefined || body.simulation !== undefined)) unavailable();
  if (body?.collectedExternally || body?.externalReturn || body?.collection && body.collection.method !== "cash") unavailable();
}

/** Only the dedicated Stripe test transport is available here. Never use pilot keys or billing. */
export async function buildOperationalSandbox(pool: Pool,
  config: { authSecret: string; proxySecret: string; superadminEmails: string[] },
  env: Record<string, string | undefined>): Promise<FastifyInstance> {
  const { superadminEmails } = config;
  const auth = createSandboxAuth(pool, config);
  const cards = createSandboxStripe(pool, env);
  const environmentCopy = configureEnvironmentCopy(pool, { releaseTarget: "sandbox", superadminEmails }, env,
    async (actor, requestId) => {
      const invite = await createSandboxBootstrapInvite(pool, config, actor, requestId);
      await cards?.ensure();
      return invite;
    }, cards?.ensure);
  const repository = createEntityOrderingRepository(pool, {
    async enrichContext(connection, state, context, write) {
      await loadRestaurantOrderAccess(connection, state, context, write);
      const ids = Object.keys(state.stores);
      const accounts = cards && ids.length ? await cards.accounts(connection, ids, write) : undefined;
      context.restaurantAccess = Object.fromEntries(ids.map(id => {
        const stripeAccount = accounts?.get(id) ?? null;
        return [id, { published: true, open: true, ...context.restaurantAccess?.[id], stripeAccount, card: !!stripeAccount }];
      }));
    },
    beforeCommit: assertNewCheckoutContacts,
  });
  const customerDocuments = createCustomerDocuments(pool);
  const images = createPostgresMenuImages(pool);
  const operational = createPromotionsOrderingServices({
    repository, customerDocuments, superadminEmails, storeImages: images,
    operationalSandbox: true, activateOrderCalendar: true, requireServiceCalendar: true, requireCoordinateTime: true,
    payments: cards?.payments ?? { create: unavailable, read: unavailable, cancel: unavailable, refund: unavailable, readRefund: unavailable },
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
  const groups = createGroupOrderingService({ repository: operational.repository, ordering: service });
  const reconcile = createTargetedStripeWebhook({ pool, service, groups, repository: operational.repository, environment: "test", requireTerminalReceipt: true });
  const app = buildOrderingApp({
    connectWebhook: cards ? async (body, signature) => reconcile(await cards.receive(body, signature)) : undefined,
    ...auth, authenticate, service, environmentCopy, customerOrigin, customerDocuments, menuImages: images,
    authorizeProxy: request => request.routeOptions.url === reconcilePath
      ? authorizeReconcile(request, env.PIZZAOS_SANDBOX_RECONCILE_AUTH) : auth.authorizeProxy?.(request) ?? false,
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
    if (route.startsWith("/v1/stripe/") && !(cards && route === "/v1/stripe/connect-webhook")) throw new OrderingError("not_found", "Percorso non disponibile.");
    if (!route.startsWith("/v1/pilot/")) return;
    reply.header("cache-control", "no-store");
    if (!await authenticate(request)) throw new OrderingError("unauthorized", "Accedi per continuare.");
    scopeRequest(request, route, !!cards);
    // Verify once for this immutable SDK client, before acquiring any economic locks.
    if (cards && (route === "/v1/pilot/stores/:id" || route.startsWith("/v1/pilot/restaurant-onboarding/")
      || route.endsWith("/additions") || route.endsWith("/additions/quote")
      || route === "/v1/pilot/checkouts" && (request.body as { method: string }).method === "card")) {
      await cards.available();
    }
  });
  app.post(reconcilePath, async (request, reply) => {
    if (request.body !== undefined || Object.keys(request.query as object).length) {
      throw new OrderingError("invalid_input", "Nessun parametro consentito.");
    }
    if (cards) {
      if (!await cards.available()) throw new OrderingError("service_unavailable", "Stripe Sandbox non disponibile.");
      await service.tick();
    }
    return reply.header("cache-control", "no-store").code(204).send();
  });
  // The client and the operator read these projections even for individual orders.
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
  const sandboxPort: typeof onboarding.port = cards ? {
    ...onboarding.port,
    async platform(actor, range) {
      const overview = await onboarding.port.platform(actor, range);
      const ids = overview.restaurants.flatMap(row => row.storeId ? [row.storeId] : []);
      const accounts = await cards.accounts(pool, ids, false);
      for (const row of overview.restaurants) if (row.storeId) {
        row.connectStatus = accounts.has(row.storeId) ? "ready" : "verifying";
      }
      return overview;
    },
    async store(actor, storeId) {
      const overview = await onboarding.port.store(actor, storeId);
      const accounts = await cards.accounts(pool, [storeId], false);
      return { ...overview, connectStatus: accounts.has(storeId) ? "ready" : "verifying" };
    },
  } : onboarding.port;
  registerRestaurantOnboardingRoutes(app, { authenticate, onboarding: sandboxPort, adminOrigin });
  registerPilotExtensionRoutes(app, { authenticate, delivery, analytics });
  registerPromotionRoutes(app, { authenticate, promotions });
  registerStorePromotionRoutes(app, { authenticate, offers, images });
  return app;
}
