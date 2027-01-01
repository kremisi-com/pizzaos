import { createDefaultWeeklyOrderSchedule } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import type { OrderingAvailability, OrderingBenefitContext, OrderingSelection } from "../ordering-selection";
import type { OrderingRepositoryHooks } from "../postgres-repository";
import type { JsonDocument } from "../persistence";
import { upcomingOrderSlots } from "../order-calendar";
import { customerMembershipKey } from "../customer-memberships";
import { observeBatch } from "./diagnostics";
import { string } from "./records";
import { object } from "./document-fields";
import type { RecordReader } from "./record-reader";
import type { OrderingSql } from "./sql";

interface StoreRead {
  connection: OrderingSql;
  hooks: OrderingRepositoryHooks;
  state: JsonDocument;
  selection: OrderingSelection;
  orderIds: ReadonlySet<string>;
  reader: RecordReader;
}

export async function readAvailability(
  input: StoreRead,
  storeId: string,
  ordering: OrderingState,
  { at, from, through }: { at: number; from: string; through: string },
): Promise<OrderingAvailability> {
  const { connection, hooks, state, selection, orderIds, reader: { rows, hydrate, ids } } = input;
  const store = object(object(state.stores)[storeId]);
  const ingredients = Array.isArray(store.ingredients) ? store.ingredients.map(ingredient => string(object(ingredient).id)).filter((id): id is string => id !== undefined) : [];
  const reservedRows = (await connection.query<{ ingredient_id: string; quantity: string }>("SELECT ingredient_id,quantity FROM ordering_entity_stock_totals WHERE store_id=$1 AND ingredient_id=ANY($2::text[])", [storeId, ingredients])).rows;
  observeBatch(hooks, "read", "stock-totals", reservedRows.length);
  const reservedIngredients = Object.fromEntries(reservedRows.map(row => [row.ingredient_id, Number(row.quantity)]));
  const legacySlots = Array.isArray(store.slots) ? store.slots.map(slot => string(object(slot).id)).filter((id): id is string => id !== undefined) : [];
  const currentStore = ordering.stores[storeId];
  const calendarSlots = Object.hasOwn(store, "id") ? upcomingOrderSlots(ordering, currentStore, at).map(slot => slot.id) : [];
  if (!currentStore?.orderSchedule && Object.hasOwn(store, "id")) calendarSlots.push(...upcomingOrderSlots(ordering, { ...currentStore, orderSchedule: createDefaultWeeklyOrderSchedule() }, at).map(slot => slot.id));
  const ownSlots = [...orderIds].flatMap(id => {
    const order = object(object(state.orders)[id]);
    const slot = string(object(order.fulfillmentWindow).slotId) ?? string(object(order.quote).slotId);
    return slot ? [slot] : [];
  });
  const requestedSlots = [...new Set([...legacySlots, ...calendarSlots, ...ownSlots, ...(selection.kind === "operational-board" && selection.slotId ? [selection.slotId] : []), ...(selection.plan?.slotIds ?? [])])];
  const slots = (await connection.query<{ slot_id: string; starts_at: string | null; occupied: number; active: number }>("SELECT slot_id,starts_at,occupied,active FROM ordering_entity_slot_totals WHERE store_id=$1 AND (slot_id=ANY($2::text[]) OR (starts_at >= $3 AND starts_at <= $4))", [storeId, requestedSlots, from, `${through}T23:59:59.999Z`])).rows;
  observeBatch(hooks, "read", "slot-totals", slots.length);
  const ownReservations: Record<string, Record<string, number>> = {};
  for (const [ownerId, reservation] of Object.entries(object(state.reservations))) ownReservations[ownerId] = object(object(reservation).ingredients) as Record<string, number>;
  for (const [ownerId, reservation] of Object.entries(object(state.groupReservations))) ownReservations[ownerId] = object(object(reservation).recipe) as Record<string, number>;
  const optimized = (object(object(store.operationalSettings).planning).enabled === true || !!currentStore?.orderSchedule?.services) &&
    ["pricing","checkout","group","order","operational-board"].includes(selection.kind);
  const planningOrders: import("@pizzaos/domain").IndividualOrder[] = [];
  let planningRiders: string[] = [];
  const planningAssignments:Record<string,string> = {};
  if (optimized) {
    const current = await rows(`namespace='ordering-orders' AND store_id=$1 AND id IN (
      SELECT id FROM ordering_entity_order_index WHERE store_id=$1 AND status <> 'cancelled' AND payment <> 'failed'
        AND (status <> 'completed' OR slot_starts_at >= $2)
    )`,[storeId,new Date(at-2*86400000).toISOString()],"planning-orders");
    for (const record of current) planningOrders.push(await hydrate(record) as unknown as import("@pizzaos/domain").IndividualOrder);
    const underway = planningOrders.filter(o=>o.status==="out_for_delivery").map(o=>o.id);
    if (underway.length) {
      const assignments=await connection.query<{id:string;rider:string}>(`SELECT id,document->'value'->>'riderId' AS rider FROM ordering_entity_records
        WHERE namespace='ordering-delivery-assignments' AND id=ANY($1::text[])`,[underway]);
      for(const row of assignments.rows) planningAssignments[row.id]=row.rider;
    }
    planningRiders = await ids(`SELECT document->'value'->>'id' AS id FROM ordering_entity_records
      WHERE namespace='ordering-delivery-riders' AND store_id=$1 AND document->'value'->>'active'='true'`, [storeId],"planning-riders");
  }
  return { ...(optimized ? {planningOrders, planningRiders, planningAssignments} : {}), storeId, ingredientIds: new Set(ingredients), slotIds: new Set([...requestedSlots, ...slots.map(row => row.slot_id)]), coveredSlotRange: { from: `${from}T00:00:00.000Z`, through: `${through}T23:59:59.999Z` }, reservedIngredients, ownReservations,
    slotOccupancy: Object.fromEntries(slots.map(row => [row.slot_id, row.occupied])), occupiedSlots: slots.map(row => ({ slotId: row.slot_id, startsAt: row.starts_at ?? "", count: row.occupied, activeCount: row.active })) };
}

export async function readBenefits(input: StoreRead, storeId: string): Promise<OrderingBenefitContext> {
  const { connection, hooks, state, selection, orderIds, reader: { loadMap } } = input;
  const orderCustomers = [...orderIds].map(id => string(object(object(state.orders)[id]).customerId));
  const customerId = selection.plan?.walletCustomerId ?? ("customerId" in selection ? selection.customerId : undefined) ?? selection.actorId ?? orderCustomers.find(Boolean);
  const membershipCustomers = new Set([customerId, ...orderCustomers].filter((value): value is string => Boolean(value)));
  for (const customer of membershipCustomers) await loadMap("customerMemberships", customerMembershipKey(customer, storeId));
  const totals = (await connection.query<{ coupon_id: string; customer_id: string; reserved: number; consumed: number }>("SELECT coupon_id,customer_id,reserved,consumed FROM ordering_entity_coupon_totals WHERE store_id=$1 AND customer_id=ANY($2::text[])", [storeId, ["", ...(customerId ? [customerId] : [])]])).rows;
  observeBatch(hooks, "read", "coupon-totals", totals.length);
  const couponUsage: OrderingBenefitContext["couponUsage"] extends Readonly<infer T> ? T : never = {};
  const configuredCoupons = object(object(state.promotions).coupons)[storeId];
  for (const coupon of Array.isArray(configuredCoupons) ? configuredCoupons : []) {
    const id = string(object(coupon).id); if (id) couponUsage[id] = { reserved: 0, consumed: 0, personalReserved: 0, personalConsumed: 0 };
  }
  for (const row of totals) {
    const current = couponUsage[row.coupon_id] ??= { reserved: 0, consumed: 0, personalReserved: 0, personalConsumed: 0 };
    if (row.customer_id === "") { current.reserved = row.reserved; current.consumed = row.consumed; }
    else { current.personalReserved = row.reserved; current.personalConsumed = row.consumed; }
  }
  const wallets: Record<string, { balancePoints: number; heldPoints: number }> = {};
  let erasurePending = false;
  if (customerId) {
    const wallet = (await connection.query<{ balance_points: string; held_points: string; erasing: boolean }>(`SELECT w.balance_points,w.held_points,
      EXISTS(SELECT FROM customer_privacy_requests WHERE user_id::text=$2 AND kind='erase'
        AND status<>'done' AND (store_id IS NULL OR store_id=$1)) erasing
      FROM (SELECT 1) x LEFT JOIN ordering_entity_wallet_totals w ON w.store_id=$1 AND w.customer_id=$2`, [storeId, customerId])).rows;
    erasurePending = wallet[0]?.erasing === true;
    observeBatch(hooks, "read", "wallet-totals", wallet.length);
    wallets[customerId] = { balancePoints: Number((erasurePending ? wallet[0]?.held_points : wallet[0]?.balance_points) ?? 0), heldPoints: Number(wallet[0]?.held_points ?? 0) };
  }
  return { storeId, customerId, couponUsage, wallets, ...(erasurePending ? { erasurePending } : {}) };
}
