import {
  createDefaultWeeklyOrderSchedule, type IndividualStore, type RestaurantPublication, type RestaurantPublicationBlocker
} from "@pizzaos/domain";
import type { PoolClient } from "pg";
import type { OrderingRepository } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import type { OrderingTransactionContext } from "../postgres-repository";
import { beginPrivateTrial } from "./proposal-billing";
import { attestRegister } from "./agreements";
import type { RegistrationRow } from "./repository";

function missingStoreRequirements(store: IndividualStore): RestaurantPublicationBlocker[] {
  const blockers: RestaurantPublicationBlocker[] = [];
  const visibleProducts = new Set(store.menu?.sections.filter(section => !section.hidden).flatMap(section => section.productIds));
  if (!store.address) blockers.push("address");
  if (!store.products.some(product => product.available && visibleProducts.has(product.id))) blockers.push("menu");
  return blockers;
}

export function restaurantPublication(
  row: RegistrationRow | undefined, store: IndividualStore | undefined, orderingDomain: string | undefined, now: Date,
  agreements?: import("@pizzaos/domain").AgreementSummary
): RestaurantPublication {
  if (!row) return { status: "pilot", blockers: [] };
  if (row.published_at || (row.adopting_existing_store && store?.orderingSubdomain)) return { status: "published", blockers: [] };

  const blockers: RestaurantPublicationBlocker[] = [];
  if (!row.paid_initial && !row.commercial) blockers.push("first_payment");
  else if (!row.provisioned || !store) blockers.push("store_not_provisioned");
  else {
    // Keep these checks aligned with the conditional UPDATE in synchronizeRestaurantStore.
    if ((row.commercial?.privateOffer && (Date.parse(row.commercial.startedAt)>+now||row.owner_id!==row.commercial.privateOffer.owner)) || row.subscription_status !== "active" || row.first_failure_at
      || (!row.commercial?.proposal?.pendingPublication && (!row.period_ends_at || row.period_ends_at <= now
      || !row.billing_allowed_until || row.billing_allowed_until <= now))) blockers.push("billing");
    if (store.cashAllowed === false && !(row.connect_ready && row.connect_account_id)) blockers.push("stripe");
    blockers.push(...missingStoreRequirements(store));
    if (!agreements?.receipt) blockers.push("agreements");
  }
  if (!orderingDomain) blockers.push("ordering_domain");
  return blockers.length ? { status: "blocked", blockers } : { status: "ready", blockers: [] };
}

export async function provisionRestaurant(repository: OrderingRepository, input: { storeId: string; email: string; name: string }) {
  await repository.transact(state => {
    if (Object.hasOwn(state.stores, input.storeId)) return;
    state.stores[input.storeId] = {
      id: input.storeId, name: input.name, latitude: 0, longitude: 0, timeZone: "Europe/Rome",
      acceptingOrders: false, products: [], ingredients: [], slots: [], deliveryBands: [],
      orderSchedule: createDefaultWeeklyOrderSchedule()
    };
    state.memberships.push({ storeId: input.storeId, email: input.email });
  }, { kind: "store", operation: "invite", storeId: input.storeId, restaurantOnboarding: "provision" });
}

export async function synchronizeRestaurantStore(connection: PoolClient, { before, after, now }: OrderingTransactionContext) {
  const selection = after.__context?.selection;
  if (selection?.kind !== "store") return;
  const { storeId } = selection;
  const original = before.stores[storeId];
  const saved = after.stores[storeId];
  if (!saved) return;
  if (selection.restaurantOnboarding === "provision" && !original) {
    const updated = await connection.query(`UPDATE pizzaos_restaurant_onboarding SET provisioned=true
      WHERE store_id=$1 AND (paid_initial OR commercial IS NOT NULL) AND NOT provisioned AND owner_email=$2`,
      [storeId, after.memberships.find(membership => membership.storeId === storeId)?.email]);
    if (updated.rowCount !== 1) throw new OrderingError("revision_conflict", "La registrazione è cambiata. Ricarica e riprova.");
    return;
  }
  if (saved.orderingSubdomain === original?.orderingSubdomain) return;
  if (selection.restaurantOnboarding !== "publish") {
    const managed = await connection.query("SELECT 1 FROM pizzaos_restaurant_onboarding WHERE store_id=$1", [storeId]);
    if (managed.rowCount) throw new OrderingError("forbidden", "Pubblica la sede dalla dashboard PizzaOS.");
    return;
  }
  if (!saved.orderingSubdomain || missingStoreRequirements(saved).length) {
    throw new OrderingError("revision_conflict", "Conferma l’indirizzo e pubblica il menu prima di aprire il sito.");
  }
  // A concurrent billing operation may hold this lock past the end of the paid period.
  await connection.query("SELECT 1 FROM pizzaos_restaurant_onboarding WHERE store_id=$1 FOR UPDATE", [storeId]);
  await beginPrivateTrial(connection,storeId,new Date(Math.max(+now,Date.now())));
  await attestRegister(connection, storeId, selection.actorId, selection.agreementApproval);
  const updated = await connection.query(`UPDATE pizzaos_restaurant_onboarding SET published_at=clock_timestamp()
    WHERE store_id=$1 AND provisioned AND (paid_initial OR commercial IS NOT NULL) AND subscription_status='active'
      AND first_failure_at IS NULL AND published_at IS NULL
      AND period_ends_at > GREATEST($2, clock_timestamp())
      AND billing_allowed_until > GREATEST($2, clock_timestamp())
      AND ($3::boolean OR (connect_ready AND NULLIF(connect_account_id, '') IS NOT NULL))`,
    [storeId, now, saved.cashAllowed !== false]);
  if (updated.rowCount !== 1) throw new OrderingError("revision_conflict", "La sede non è pronta per la pubblicazione. Ricarica e verifica i requisiti.");
}
