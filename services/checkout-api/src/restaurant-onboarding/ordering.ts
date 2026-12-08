import { createDefaultWeeklyOrderSchedule, type IndividualStore } from "@pizzaos/domain";
import type { PoolClient } from "pg";
import type { OrderingRepository } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import type { OrderingTransactionContext } from "../postgres-repository";

export function isRestaurantPrepared(store: IndividualStore): boolean {
  const visibleProducts = new Set(store.menu?.sections.filter(section => !section.hidden).flatMap(section => section.productIds));
  return Boolean(store.address && store.products.some(product => product.available && visibleProducts.has(product.id)));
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
      WHERE store_id=$1 AND paid_initial AND NOT provisioned AND owner_email=$2`,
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
  if (!saved.orderingSubdomain || !isRestaurantPrepared(saved)) {
    throw new OrderingError("revision_conflict", "Conferma l’indirizzo e pubblica il menu prima di aprire il sito.");
  }
  const updated = await connection.query(`UPDATE pizzaos_restaurant_onboarding SET published_at=$2
    WHERE store_id=$1 AND provisioned AND paid_initial AND subscription_status='active'
      AND first_failure_at IS NULL AND billing_allowed_until>$2 AND connect_ready AND published_at IS NULL`,
    [storeId, now]);
  if (updated.rowCount !== 1) throw new OrderingError("revision_conflict", "La sede non è pronta per la pubblicazione. Ricarica e verifica i requisiti.");
}
