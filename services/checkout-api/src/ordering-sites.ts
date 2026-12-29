import { orderingSubdomainForHost, type StoreClientPalette, type StoreLogoCrop } from "@pizzaos/domain";
import type { FastifyRequest } from "fastify";
import { groupStoreId } from "./group/group-service";
import type { OrderingRepository } from "./ordering-contract";
import { readOrdering } from "./ordering-read";
import { OrderingError } from "./ordering-service";

export interface OrderingSites {
  domain: string;
  origins: string[];
  repository: OrderingRepository;
}

export interface OrderingSite {
  storeId: string;
  name: string;
  hidden?: boolean;
  headerImageId?: string | null;
  logoImageId?: string | null;
  logoBackgroundColor?: string | null;
  clientPalette?: StoreClientPalette | null;
  logoCrop?: StoreLogoCrop | null;
}

export function orderingSubdomainForOrigin(origin: string, domain: string | undefined): string | undefined {
  if (!domain) return undefined;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== "https:" || url.port) return undefined;
    return orderingSubdomainForHost(url.hostname, domain);
  } catch {
    return undefined;
  }
}

export function findOrderingSite(sites: OrderingSites, subdomain: string): Promise<OrderingSite | null> {
  return readOrdering(sites.repository, state => {
    const store = Object.values(state.stores).find(candidate => candidate.orderingSubdomain === subdomain && state.__context?.restaurantAccess?.[candidate.id]?.published !== false);
    return store ? { storeId: store.id, name: store.name,
      ...(store.siteVisibility?.hidden ? { hidden: true } : {}),
      ...(store.headerImageId !== undefined ? { headerImageId: store.headerImageId } : {}),
      ...(store.logoImageId !== undefined ? { logoImageId: store.logoImageId } : {}),
      ...(store.clientPalette !== undefined ? { clientPalette: store.clientPalette } : {}),
      ...(store.logoBackgroundColor !== undefined ? { logoBackgroundColor: store.logoBackgroundColor } : {}),
      ...(store.logoCrop !== undefined ? { logoCrop: store.logoCrop } : {}) } : null;
  }, { kind: "site", operation: "lookup", subdomain });
}

const pilot = "/v1/pilot";
const customerRoutes = new Set([
  `GET ${pilot}/assisted-carts/:id`,
  `GET ${pilot}/ordering-site`, `GET ${pilot}/session`, `GET ${pilot}/stores`,
  `GET ${pilot}/orders`,
  `GET ${pilot}/food-preferences`, `PUT ${pilot}/food-preferences`
  , `GET ${pilot}/customer-contact`, `PUT ${pilot}/customer-contact`, `PUT ${pilot}/customer-documents`
  , `GET ${pilot}/customer-profile`, `PATCH ${pilot}/customer-profile`
  , `POST ${pilot}/phone-verifications`, `GET ${pilot}/phone-verifications/:id`, `POST ${pilot}/phone-verifications/:id/check`
  , `POST ${pilot}/realtime/subscriptions`
]);
const orderRoutes = new Set([
  `GET ${pilot}/orders/:id/tracking`, `GET ${pilot}/orders/:id/tip`, `POST ${pilot}/orders/:id/tip`,
  `POST ${pilot}/orders/:id/tip/reconcile`, `POST ${pilot}/orders/:id/tip/cancel`,
  `POST ${pilot}/orders/:id/reconcile`, `POST ${pilot}/orders/:id/actions`,
  `PATCH ${pilot}/orders/:id/notes`, `POST ${pilot}/orders/:id/additions/quote`, `POST ${pilot}/orders/:id/additions`
]);
const groupRoutes = new Set([
  `POST ${pilot}/groups/:id/cancel`, `POST ${pilot}/groups/:id/leave`,
  `POST ${pilot}/groups/:id/name`, `POST ${pilot}/groups/:id/pay-share`, `POST ${pilot}/groups/:id/payments/:paymentId/reconcile`, `POST ${pilot}/groups/:id/refund-share`,
  `GET ${pilot}/groups/:id`, `POST ${pilot}/groups/:id/join`, `PUT ${pilot}/groups/:id/lines`,
  `POST ${pilot}/groups/:id/remove-participant`, `POST ${pilot}/groups/:id/close`,
  `POST ${pilot}/groups/:id/quote`, `POST ${pilot}/groups/:id/checkout`, `POST ${pilot}/groups/:id/recover`,
  `POST ${pilot}/groups/:id/prices`, `POST ${pilot}/groups/:id/transfer`
]);
const withdrawalSites = new WeakMap<FastifyRequest, string>();
export function assignedWithdrawalStore(request: FastifyRequest) { return withdrawalSites.get(request); }

const hiddenSiteRoutes = new Set([
  `GET ${pilot}/customer-withdrawal-stores`,
  `GET ${pilot}/stores/:id/customer-withdrawals`, `POST ${pilot}/stores/:id/customer-membership/:membershipId/withdraw`,
  `GET ${pilot}/ordering-site`, `GET ${pilot}/session`, `GET ${pilot}/orders`,
  `GET ${pilot}/orders/:id/tracking`, `POST ${pilot}/orders/:id/reconcile`,
  `POST ${pilot}/orders/:id/actions`, `PATCH ${pilot}/orders/:id/notes`, `POST ${pilot}/realtime/subscriptions`,
  `GET ${pilot}/customer-contact`, `PUT ${pilot}/customer-contact`, `PUT ${pilot}/customer-documents`,
  `POST ${pilot}/phone-verifications`, `GET ${pilot}/phone-verifications/:id`, `POST ${pilot}/phone-verifications/:id/check`,
  `POST ${pilot}/groups/:id/payments/:paymentId/reconcile`, `POST ${pilot}/groups/:id/recover`
]);

export async function authorizeOrderingSiteRoute(
  request: FastifyRequest, site: OrderingSite | undefined, sites: OrderingSites, customerId: () => Promise<string | undefined>
): Promise<void> {
  const route = `${request.method} ${request.routeOptions.url}`;
  const unavailable = () => new OrderingError("not_found", "Percorso non disponibile per questa sede.");
  if (request.routeOptions.url === "/api/pilot/auth/*") return;
  if (route === `GET ${pilot}/customer-privacy` || route === `POST ${pilot}/customer-privacy`) {
    // Account rights remain available even while the storefront is hidden.
    const query = request.query as { storeId?: unknown };
    const body = request.body as { storeId?: unknown } | undefined;
    if (site && (query.storeId !== undefined || (request.method === "POST" && body?.storeId !== null && body?.storeId !== site.storeId))) throw unavailable();
    return;
  }
  if (site?.hidden && !hiddenSiteRoutes.has(route)) throw unavailable();
  if (route === `GET ${pilot}/customer-withdrawal-stores`) {
    if (site) withdrawalSites.set(request, site.storeId);
    return;
  }
  if (route === `GET ${pilot}/push` || route === `POST ${pilot}/push/subscriptions` || route === `POST ${pilot}/push/unsubscribe`) {
    const value = (request.method === "GET" ? request.query : request.body) as { storeId?: unknown };
    if (site && value?.storeId !== site.storeId) throw unavailable();
    return;
  }
  if (route === `GET ${pilot}/customer-contact` || route === `POST ${pilot}/phone-verifications`) {
    const value = (request.method === "GET" ? request.query : request.body) as { storeId?: unknown };
    if (site && value?.storeId !== undefined && value.storeId !== site.storeId) throw unavailable();
    if (request.method === "GET") return;
  }
  if (customerRoutes.has(route)) {
    const query = request.query as { storeId?: unknown };
    if (query.storeId !== undefined && (site || route === `GET ${pilot}/orders`)) throw unavailable();
    return;
  }
  if (route === `GET ${pilot}/groups/context` || route === `POST ${pilot}/groups/context`) {
    const value = (request.method === "GET" ? request.query : request.body) as { storeId?: unknown };
    if (site && value.storeId !== site.storeId) throw unavailable();
    return;
  }
  const { id } = (request.params ?? {}) as { id?: string };
  const profileStoreRoutes = new Set([
    `GET ${pilot}/stores/:id/customer-communications`, `PATCH ${pilot}/stores/:id/customer-communications`,
    `GET ${pilot}/stores/:id/customer-coupons`, `GET ${pilot}/stores/:id/customer-plans`, `GET ${pilot}/stores/:id/customer-membership`,
    `POST ${pilot}/stores/:id/customer-membership/purchase`, `POST ${pilot}/stores/:id/customer-membership/:membershipId/reconcile`,
    `GET ${pilot}/stores/:id/customer-withdrawals`, `POST ${pilot}/stores/:id/customer-membership/:membershipId/withdraw`,
    `POST ${pilot}/stores/:id/customer-membership/:membershipId/cancel`
  ]);
  if (profileStoreRoutes.has(route)) { if (site && id !== site.storeId) throw unavailable(); return; }
  const offerRoutes = new Set([
    `GET ${pilot}/stores/:id/offers`, `GET ${pilot}/stores/:id/offers/schedule`, `GET ${pilot}/stores/:id/offers/awards`,
    `GET ${pilot}/stores/:id/offers/:promotionId/context`, `GET ${pilot}/stores/:id/offers/:promotionId/destination`,
    `POST ${pilot}/stores/:id/offers/:promotionId/activate`, `GET ${pilot}/stores/:id/offer-activations/:activationId/context`,
    `GET ${pilot}/stores/:id/offer-images/:imageId`
  ]);
  if (offerRoutes.has(route)) { if (site && id !== site.storeId) throw unavailable(); return; }
  if (route === `GET ${pilot}/stores/:id` || route === `GET ${pilot}/stores/:id/loyalty`
    || route === `POST ${pilot}/stores/:id/cart-prices`
    || route === `POST ${pilot}/stores/:id/menu-telemetry`
    || route === `POST ${pilot}/stores/:id/delivery-address-search` || route === `POST ${pilot}/stores/:id/delivery-address-location`
    || route === `GET ${pilot}/stores/:id/menu-images/:imageId`
    || route === `GET ${pilot}/stores/:id/logo-images/:imageId` || route === `GET ${pilot}/stores/:id/header-images/:imageId`) {
    if (site && id !== site.storeId) throw unavailable();
    return;
  }
  if (route === `POST ${pilot}/quote` || route === `POST ${pilot}/checkouts` || route === `POST ${pilot}/groups`) {
    const input = request.body as { cart?: { storeId?: unknown }; storeId?: unknown };
    if (site && (route === `POST ${pilot}/groups` ? input.storeId : input.cart?.storeId) !== site.storeId) throw unavailable();
    return;
  }
  if (id && groupRoutes.has(route)) {
    if (site && !await readOrdering(sites.repository, state => groupStoreId(state, id) === site.storeId, { kind: "group", operation: "tenant", groupId: id })) throw unavailable();
    return;
  }
  if (id && orderRoutes.has(route)) {
    if (route.endsWith("/actions") && (request.body as { action: string }).action !== "cancel") throw unavailable();
    const order = await readOrdering(sites.repository, state => Object.hasOwn(state.orders, id)
      ? { storeId: state.orders[id].storeId, customerId: state.orders[id].customerId } : null, { kind: "order", operation: "read", orderId: id });
    if (!order || (site && order.storeId !== site.storeId)) throw unavailable();
    const actor = await customerId();
    if (!actor) throw new OrderingError("unauthorized", "Accedi per continuare.");
    if (order.customerId !== actor) throw unavailable();
    return;
  }
  if (!site) throw new OrderingError("forbidden", "Operazione riservata alla sede.");
  throw unavailable();
}
