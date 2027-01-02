import { missingStoreRequirements } from "./store-publication-requirements";
import type { PoolClient } from "pg";
import type { OrderingContext } from "./ordering-selection";
import type { OrderingState } from "./ordering-contract";
import { OrderingError } from "./ordering-error";

/** In write transactions, the same row serializes adjustments and new commitments. */
export async function loadRestaurantOrderAccess(connection: PoolClient, state: OrderingState, context: OrderingContext, write: boolean, demoStores?: ReadonlySet<string>, liveProduction = false) {
  const { selection } = context;
  if (selection.kind === "operational-board" && ["settings", "setup"].includes(selection.operation) && selection.actorId) {
    const owner = await connection.query(`SELECT 1 FROM pizzaos_restaurant_onboarding
      WHERE store_id=$1 AND owner_id=$2 AND provisioned ${write ? "FOR SHARE" : ""}`,
      [selection.storeId, selection.actorId]);
    context.staffingOwner = owner.rowCount === 1;
  }
  const cashStore = liveProduction || Object.values(state.stores).some(store => store.cashAuthorization?.enabled);
  const economic = cashStore && selection.kind === "store-offers" && selection.operation === "activate"
    || selection.kind === "checkout" && selection.operation === "reserve"
    || selection.kind === "store" && (selection.sandboxActivation === true || liveProduction && selection.operation === "save" || selection.operation === "cash-orders")
    || selection.kind === "group-context" && selection.operation === "create"
    || selection.kind === "group" && ["pay-share", "checkout"].includes(selection.operation)
    || selection.kind === "order" && selection.operation === "addition"
    || selection.kind === "customer-membership" && selection.operation === "purchase";
  const storefront = selection.kind === "site" || selection.kind === "stores" || selection.kind === "store" && selection.operation === "catalog";
  const quote = selection.kind === "pricing" || selection.kind === "order" && selection.operation === "addition-quote"
    || selection.kind === "group" && selection.operation === "quote";
  const group = selection.kind === "group" || selection.kind === "group-context";
  const projection = (demoStores?.size || cashStore) && group || cashStore && selection.kind === "store-offers";
  if (!economic && !storefront && !quote && !projection) return;
  const storeIds = Object.keys(state.stores);
  if (!storeIds.length) return;
  const result = await connection.query<{
    store_id: string; published: boolean; paid_initial: boolean; billing_allowed_until: Date | null;
    connect_status: string; oauth_state: string | null; connect_account_id: string | null; connect_ready: boolean; adopting_existing_store: boolean;
  }>(`
    SELECT store_id, published_at IS NOT NULL AS published, (paid_initial OR commercial IS NOT NULL) AS paid_initial, billing_allowed_until,
      connect_status, CASE WHEN oauth_state IS NOT NULL THEN 'pending' END AS oauth_state, connect_account_id, connect_ready, adopting_existing_store
    FROM pizzaos_restaurant_onboarding
    WHERE store_id = ANY($1::text[])
    ORDER BY store_id${write && economic ? " FOR SHARE" : ""}
  `, [storeIds]);
  if (demoStores?.size) {
    const registrations = new Map(result.rows.map(row => [row.store_id, row]));
    context.simulatedCardStores = new Set(storeIds.filter(id => simulateCards(demoStores, id, registrations.get(id))));
  }
  const instant = selection.at ? Date.parse(selection.at) : Date.now();
  // Keep the pending row in the lock set, so checkout and cutover serialize.
  context.restaurantAccess = Object.fromEntries(result.rows.flatMap(row => {
    const adopting = row.adopting_existing_store && !row.published;
    if (adopting && !demoStores?.has(row.store_id)) return [];
    return [[row.store_id, {
      published: adopting || row.published,
      billingAllowedUntil: row.billing_allowed_until?.getTime() ?? 0,
      open: adopting || row.published && row.paid_initial && (row.billing_allowed_until?.getTime() ?? 0) > instant,
      stripeAccount: row.connect_account_id,
      card: row.connect_ready && Boolean(row.connect_account_id)
    }]];
  }));
  if (liveProduction) projectOrderAccess(state, context, true, true);
}

/** Project the deployment lock onto request-local facts only, including stores without onboarding. */
export function suspendRestaurantOrders(state: OrderingState, allowAuthorizedCash = false) {
  const context = state.__context;
  if (!context) return;
  projectOrderAccess(state, context, allowAuthorizedCash, false);
}

function projectOrderAccess(state: OrderingState, context: OrderingContext, allowAuthorizedCash: boolean, live: boolean) {
  const previous = context.restaurantAccess;
  const connected = (id: string) => live && previous?.[id]?.card === true;
  context.paymentsDisabled = !live;
  context.ordersSuspended = !live || Object.keys(state.stores).some(id => !connected(id));
  context.cashOnly = allowAuthorizedCash && !Object.keys(state.stores).some(connected);
  // Recheck after the commercial row lock, which can outlive the quote or billing window.
  const available = (id: string) => {
    const access = previous?.[id];
    return !access || access.published && access.open && (access.billingAllowedUntil ?? 0) > Date.now();
  };
  const { selection } = context;
  if (allowAuthorizedCash && selection.kind === "store" && selection.operation === "cash-orders") {
    context.cashActivationAllowed = previous !== undefined && !connected(selection.storeId) && available(selection.storeId);
  }
  context.restaurantAccess = Object.fromEntries(Object.entries(state.stores).map(([id, store]) => {
    const access = previous?.[id];
    if (connected(id) && access) return [id, access];
    const grant = store.cashAuthorization;
    const open = allowAuthorizedCash && previous !== undefined && grant?.storeId === id && grant.enabled === true
      && Boolean(store.orderingSubdomain) && !store.pendingCopySetup && !store.siteVisibility?.hidden
      && store.cashAllowed !== false && available(id) && missingStoreRequirements(store).length === 0;
    return [id, { published: access?.published ?? true, open, card: false, stripeAccount: null }];
  }));
}

export function requireRestaurantOrderAccess(state: OrderingState, storeId: string, method?: "card" | "cash"): string | undefined {
  const access = state.__context?.restaurantAccess?.[storeId];
  if (state.stores[storeId]?.siteVisibility?.hidden || access?.open === false || (state.__context?.cashOnly && !access)) {
    throw new OrderingError("ordering_suspended", "La sede non accetta nuovi ordini in questo momento.");
  }
  if (method === "card" && state.__context?.simulatedCardStores?.has(storeId)
    && state.__context.selection.kind !== "checkout") {
    throw new OrderingError("payment_method_unavailable", "Il pagamento con carta non è disponibile per questa sede.");
  }
  if (method === "cash" && state.stores[storeId]?.cashAllowed === false) {
    throw new OrderingError("online_payment_required", "Per questo ordine è richiesto il pagamento online.");
  }
  if (!access) return undefined;
  if (method === "card") {
    if (!access.card || !access.stripeAccount) {
      throw new OrderingError("payment_method_unavailable", "Il pagamento con carta non è disponibile per questa sede.");
    }
    return access.stripeAccount;
  }
  return undefined;
}

export function simulateCards(ids: ReadonlySet<string> | undefined, storeId: string, registration?: {
  connect_account_id: string | null; connect_status: string; oauth_state: string | null; connect_ready: boolean;
}) {
  return ids?.has(storeId) === true && (!registration || (registration.connect_account_id === null
    && registration.oauth_state === null && registration.connect_status === "not_connected" && !registration.connect_ready));
}
