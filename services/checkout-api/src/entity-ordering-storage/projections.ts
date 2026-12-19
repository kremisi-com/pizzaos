import { isQuantity } from "@pizzaos/domain";
import { createHash } from "node:crypto";
import type { OrderingSql } from "./sql";
import type { JsonDocument, JsonValue } from "../persistence";
import { string } from "./records";
import { importOrderingProjections } from "./import-projections";

const array = (value: JsonValue | undefined): JsonDocument[] => Array.isArray(value) ? value.filter((item): item is JsonDocument => item !== null && typeof item === "object" && !Array.isArray(item)) : [];
const object = (value: JsonValue | undefined): JsonDocument => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const number = (value: JsonValue | undefined): number => typeof value === "number" && Number.isSafeInteger(value) ? value : 0;

interface StockRow { owner_id: string; owner_kind: string; store_id: string; ingredient_id: string; quantity: string | number; order_id: string | null; group_id: string | null; }
interface SlotRow { order_id: string; store_id: string; slot_id: string; starts_at: string | null; active: boolean; }
interface CouponRow { order_id: string; coupon_id: string; store_id: string; customer_id: string; state: "reserved" | "consumed"; }
async function stockDelta(connection: OrderingSql, row: StockRow, sign: number) {
  const values = [row.store_id, row.ingredient_id, Number(row.quantity) * sign];
  const updated = await connection.query("UPDATE ordering_entity_stock_totals SET quantity=quantity+$3 WHERE store_id=$1 AND ingredient_id=$2", values);
  if (!updated.rowCount) await connection.query("INSERT INTO ordering_entity_stock_totals(store_id,ingredient_id,quantity) VALUES($1,$2,$3)", values);
}
async function slotDelta(connection: OrderingSql, row: SlotRow, sign: number) {
  const values = [row.store_id, row.slot_id, row.starts_at, sign, row.active ? sign : 0];
  const updated = await connection.query("UPDATE ordering_entity_slot_totals SET starts_at=COALESCE($3,starts_at),occupied=occupied+$4,active=active+$5 WHERE store_id=$1 AND slot_id=$2", values);
  if (!updated.rowCount) await connection.query("INSERT INTO ordering_entity_slot_totals(store_id,slot_id,starts_at,occupied,active) VALUES($1,$2,$3,$4,$5)", values);
}
async function couponDelta(connection: OrderingSql, row: CouponRow, sign: number) {
  for (const customerId of ["", row.customer_id]) {
    const values = [row.store_id, row.coupon_id, customerId, row.state === "reserved" ? sign : 0, row.state === "consumed" ? sign : 0];
    const updated = await connection.query("UPDATE ordering_entity_coupon_totals SET reserved=reserved+$4,consumed=consumed+$5 WHERE store_id=$1 AND coupon_id=$2 AND customer_id=$3", values);
    if (!updated.rowCount) await connection.query("INSERT INTO ordering_entity_coupon_totals(store_id,coupon_id,customer_id,reserved,consumed) VALUES($1,$2,$3,$4,$5)", values);
  }
}
function recipeRows(ownerId: string, ownerKind: string, storeId: string, recipe: JsonDocument, orderId: string | null, groupId: string | null): StockRow[] {
  return Object.entries(recipe).flatMap(([ingredientId, quantity]) => typeof quantity === "number" && isQuantity(quantity) && quantity > 0
    ? [{ owner_id: ownerId, owner_kind: ownerKind, store_id: storeId, ingredient_id: ingredientId, quantity, order_id: orderId, group_id: groupId }] : []);
}
async function insertStock(connection: OrderingSql, rows: StockRow[]) {
  for (const row of rows) {
    await connection.query(`INSERT INTO ordering_entity_stock_reservations(owner_id,owner_kind,store_id,ingredient_id,quantity,order_id,group_id) VALUES($1,$2,$3,$4,$5,$6,$7)`, [row.owner_id, row.owner_kind, row.store_id, row.ingredient_id, row.quantity, row.order_id, row.group_id]);
    await stockDelta(connection, row, 1);
  }
}

/** Projections are maintained by the canonical transaction, never an independent writer. */
async function observe(connection: OrderingSql, kind: string, id: string, stamp: string) {
  await connection.query(`INSERT INTO ordering_entity_retention_clock(kind,id,stamp) VALUES($1,$2,$3)
    ON CONFLICT(kind,id) DO UPDATE SET stamp=EXCLUDED.stamp,observed_at=clock_timestamp()
    WHERE EXCLUDED.kind='group' OR ordering_entity_retention_clock.stamp IS DISTINCT FROM EXCLUDED.stamp`, [kind, id, stamp]);
}

export async function projectOrder(connection: OrderingSql, orderId: string, order: JsonDocument | undefined, reservations: JsonDocument) {
  const previousStock = (await connection.query<StockRow>("DELETE FROM ordering_entity_stock_reservations WHERE order_id=$1 RETURNING *", [orderId])).rows;
  for (const row of previousStock) await stockDelta(connection, row, -1);
  const previousSlot = (await connection.query<SlotRow>("DELETE FROM ordering_entity_slot_occupations WHERE order_id=$1 RETURNING *", [orderId])).rows;
  for (const row of previousSlot) await slotDelta(connection, row, -1);
  const previousCoupons = (await connection.query<CouponRow>("DELETE FROM ordering_entity_coupon_uses WHERE order_id=$1 RETURNING *", [orderId])).rows;
  for (const row of previousCoupons) await couponDelta(connection, row, -1);
  await connection.query("DELETE FROM ordering_entity_provider_targets WHERE kind='order' AND entity_id=$1", [orderId]);
  if (!order) { await connection.query("DELETE FROM ordering_entity_order_index WHERE id=$1", [orderId]); return; }
  const storeId = string(order.storeId) ?? ""; const customerId = string(order.customerId) ?? "";
  const quote = object(order.quote); const window = order.fulfillmentWindow ? object(order.fulfillmentWindow) : quote; const settlement = object(order.settlement);
  const status = string(order.status) ?? ""; const payment = string(order.payment) ?? "";
  if (status === "completed" || status === "cancelled") {
    await connection.query(`INSERT INTO ordering_entity_note_retention(store_id,order_id,closed_at)
      VALUES($1,$2,clock_timestamp()) ON CONFLICT DO NOTHING`, [storeId, orderId]);
  }
  if (status === "completed" || status === "cancelled") {
    const payments = array(order.additions).map(item => [item.id, item.payment, item.refundAttempt]);
    await observe(connection, "payment", orderId, JSON.stringify([payment, order.refundAttempt, payments,
      settlement.refundedCents, settlement.refundPendingCents, settlement.refundFailedCents]));
  }
  const needsWork = status === "pending_payment" || status === "awaiting_acceptance" || payment === "refund_pending"
    || status === "cancelled" && payment === "failed" && Boolean(order.providerIntentId)
    || array(order.additions).some(addition => ["processing", "requires_action", "refund_pending"].includes(String(addition.payment)));
  await connection.query(`INSERT INTO ordering_entity_order_index(id,store_id,customer_id,status,payment,slot_id,slot_starts_at,created_at,group_id,submitted_at,is_group,needs_work) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT(id) DO UPDATE SET store_id=EXCLUDED.store_id,customer_id=EXCLUDED.customer_id,status=EXCLUDED.status,payment=EXCLUDED.payment,
      slot_id=EXCLUDED.slot_id,slot_starts_at=EXCLUDED.slot_starts_at,created_at=EXCLUDED.created_at,group_id=EXCLUDED.group_id,
      submitted_at=EXCLUDED.submitted_at,is_group=EXCLUDED.is_group,needs_work=EXCLUDED.needs_work`, [orderId, storeId, customerId, status, payment, string(window.slotId) ?? null, string(window.slotStartsAt) ?? null, string(order.createdAt) ?? null, string(settlement.groupId) ?? null, string(order.submittedAt) ?? null, Boolean(order.settlement), needsWork]);
  const providerIds: [string | undefined, string][] = [[string(order.providerIntentId), ""], ...array(order.additions).map((addition): [string | undefined, string] => [string(addition.providerIntentId), string(addition.id) ?? ""])];
  for (const [providerId, relatedId] of providerIds) if (providerId) await connection.query("INSERT INTO ordering_entity_provider_targets(provider_id,kind,entity_id,related_id) VALUES($1,'order',$2,$3) ON CONFLICT DO NOTHING", [providerId, orderId, relatedId]);
  const active = !order.reservationReleased && status !== "completed" && status !== "cancelled";
  const stock: StockRow[] = [];
  if (active) stock.push(...recipeRows(orderId, "order", storeId, object(object(reservations[orderId]).ingredients), orderId, null));
  for (const addition of array(order.additions)) if (!addition.applied && !addition.reservationReleased) {
    const additionId = string(addition.id); if (additionId) stock.push(...recipeRows(additionId, "addition", storeId, object(object(reservations[additionId]).ingredients), orderId, null));
  }
  await insertStock(connection, stock);
  if (status !== "cancelled" && payment !== "failed" && typeof window.slotId === "string") {
    const slot: SlotRow = { order_id: orderId, store_id: storeId, slot_id: window.slotId, starts_at: string(window.slotStartsAt) ?? null, active };
    await connection.query("INSERT INTO ordering_entity_slot_occupations(order_id,store_id,slot_id,starts_at,active) VALUES($1,$2,$3,$4,$5)", [orderId, storeId, slot.slot_id, slot.starts_at, active]);
    await slotDelta(connection, slot, 1);
  }
  if (!order.simulatedCard && status !== "cancelled") for (const coupon of array(object(quote.promotions).coupons)) {
    const couponId = string(coupon.id); if (!couponId) continue;
    const row: CouponRow = { order_id: orderId, coupon_id: couponId, store_id: storeId, customer_id: customerId, state: status === "pending_payment" ? "reserved" : "consumed" };
    await connection.query("INSERT INTO ordering_entity_coupon_uses(order_id,coupon_id,store_id,customer_id,state) VALUES($1,$2,$3,$4,$5)", [orderId, couponId, storeId, customerId, row.state]);
    await couponDelta(connection, row, 1);
  }
}

export async function projectGroup(connection: OrderingSql, groupId: string, group: JsonDocument | undefined, groupReservations: JsonDocument) {
  const previousStock = (await connection.query<StockRow>("DELETE FROM ordering_entity_stock_reservations WHERE group_id=$1 RETURNING *", [groupId])).rows;
  for (const row of previousStock) await stockDelta(connection, row, -1);
  await connection.query("DELETE FROM ordering_entity_provider_targets WHERE kind='group' AND entity_id=$1", [groupId]);
  await connection.query("DELETE FROM ordering_entity_group_orders WHERE group_id=$1", [groupId]);
  await connection.query("DELETE FROM ordering_entity_group_members WHERE group_id=$1", [groupId]);
  await connection.query("DELETE FROM ordering_entity_group_creations WHERE group_id=$1", [groupId]);
  if (!group) { await connection.query("DELETE FROM ordering_entity_group_index WHERE id=$1", [groupId]); return; }
  await observe(connection, "group", groupId, String(group.revision));
  const shares = array(group.payments).map(payment => [payment.id, payment.status, payment.refundAttempt]);
  if (shares.length) await observe(connection, "shares", groupId, JSON.stringify(shares));
  const payments = array(group.payments); const storeId = string(group.storeId) ?? "";
  for (const person of array(group.participants)) {
    const principals = [string(person.actorId) ?? (person.host ? string(group.hostId) : undefined), string(person.capabilityHash)].flatMap((value, index) => value ? [`${index === 0 ? "actor" : "guest"}:${value}`] : []);
    for (const principal of principals) {
      if (!["submitted", "cancelled"].includes(String(group.status))) await connection.query("INSERT INTO ordering_entity_group_members(group_id,store_id,principal) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", [groupId, storeId, principal]);
      if (person.host && typeof group.creationKey === "string") await connection.query("INSERT INTO ordering_entity_group_creations(group_id,store_id,principal,request_key) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", [groupId, storeId, principal, group.creationKey]);
    }
  }
  await connection.query(`INSERT INTO ordering_entity_group_index(id,store_id,host_id,status,order_id,visible) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(id) DO UPDATE SET store_id=EXCLUDED.store_id,host_id=EXCLUDED.host_id,status=EXCLUDED.status,order_id=EXCLUDED.order_id,visible=EXCLUDED.visible`, [groupId, storeId, string(group.hostId) ?? null, string(group.status) ?? "", string(group.orderId) ?? null, Boolean(group.orderId) || payments.some(payment => payment.status === "paid" || Boolean(payment.refundKey))]);
  const orderIds = new Set([string(group.orderId), ...(Array.isArray(group.previousOrderIds) ? group.previousOrderIds.map(value => string(value)) : [])].filter((value): value is string => value !== undefined));
  for (const orderId of orderIds) await connection.query("INSERT INTO ordering_entity_group_orders(group_id,order_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [groupId, orderId]);
  const stock: StockRow[] = [];
  for (const payment of payments) {
    const paymentId = string(payment.id); const providerId = string(payment.providerId);
    if (providerId && paymentId) await connection.query("INSERT INTO ordering_entity_provider_targets(provider_id,kind,entity_id,related_id) VALUES($1,'group',$2,$3) ON CONFLICT DO NOTHING", [providerId, groupId, paymentId]);
    if (paymentId && groupReservations[paymentId]) stock.push(...recipeRows(paymentId, "group-payment", storeId, object(object(groupReservations[paymentId]).recipe), null, groupId));
  }
  await insertStock(connection, stock);
}

export async function projectMovement(connection: OrderingSql, before: JsonDocument | undefined, after: JsonDocument | undefined) {
  for (const [movement, sign] of [[before, -1], [after, 1]] as const) if (movement) {
    const storeId = string(movement.storeId); const customerId = string(movement.customerId); if (!storeId || !customerId) continue;
    const points = number(movement.points); let balance = 0; let held = 0;
    if (movement.kind === "earn" && movement.status === "posted") balance = points;
    if (movement.kind === "reward" && movement.status === "spent") balance = -points;
    if (movement.kind === "reward" && movement.status === "reserved") held = points;
    const values = [storeId, customerId, balance * sign, held * sign];
    const updated = await connection.query("UPDATE ordering_entity_wallet_totals SET balance_points=balance_points+$3,held_points=held_points+$4 WHERE store_id=$1 AND customer_id=$2", values);
    if (!updated.rowCount) await connection.query("INSERT INTO ordering_entity_wallet_totals(store_id,customer_id,balance_points,held_points) VALUES($1,$2,$3,$4)", values);
  }
}

export async function rebuildProjections(connection: OrderingSql, snapshot: JsonDocument) {
  await importOrderingProjections(connection, snapshot);
}

export const recipientHash = (value: string) => createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
export const emailQueueId = (orderId: string, recipient: string) => createHash("sha256").update(JSON.stringify([orderId, recipient])).digest("hex");
export async function projectEmail(connection: OrderingSql, message: JsonDocument) {
  const id = string(message.id); const orderId = string(message.orderId); const recipient = string(message.recipient); if (!id || !orderId || !recipient) return;
  const digest = recipientHash(recipient); const position = number(message.queuePosition ?? message.sequence); const queueId = emailQueueId(orderId, digest);
  const previous = (await connection.query<{ status: string }>("SELECT status FROM ordering_entity_email_index WHERE id=$1", [id])).rows[0];
  const membershipChange = !previous || (previous.status === "sent") !== (message.status === "sent");
  await connection.query(`INSERT INTO ordering_entity_email_index(id,order_id,recipient_hash,store_id,status,position) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,position=EXCLUDED.position`, [id, orderId, digest, string(message.storeId) ?? "", string(message.status) ?? "", position]);
  const headId = (await connection.query<{ id: string }>("SELECT id FROM ordering_entity_email_index WHERE order_id=$1 AND recipient_hash=$2 AND status<>'sent' ORDER BY position,id LIMIT 1", [orderId, digest])).rows[0]?.id ?? null;
  await connection.query(`INSERT INTO ordering_entity_queues(kind,id,head_id,next_position,membership_generation) VALUES('email',$1,$2,$3,1)
    ON CONFLICT(kind,id) DO UPDATE SET head_id=EXCLUDED.head_id,next_position=GREATEST(ordering_entity_queues.next_position,EXCLUDED.next_position),
      membership_generation=ordering_entity_queues.membership_generation+$4`, [queueId, headId, position + 1, membershipChange ? 1 : 0]);
}
export async function projectPush(connection: OrderingSql, message: JsonDocument, importing = false) {
  const id = string(message.id); const subscriptionId = string(message.subscriptionId); if (!id || !subscriptionId) return;
  if (message.status === "sent" || message.status === "skipped") await observe(connection, "push", id, message.status);
  const previous = (await connection.query<{ status: string; position: string }>("SELECT status,position FROM ordering_entity_push_index WHERE id=$1", [id])).rows[0];
  const membershipChange = !previous || (previous.status === "pending") !== (message.status === "pending");
  await connection.query("INSERT INTO ordering_entity_queues(kind,id,next_position,membership_generation) VALUES('push',$1,1,0) ON CONFLICT DO NOTHING", [subscriptionId]);
  const position = previous ? Number(previous.position) : Number((await connection.query<{ position: string }>("UPDATE ordering_entity_queues SET next_position=next_position+1 WHERE kind='push' AND id=$1 RETURNING next_position-1 AS position", [subscriptionId])).rows[0].position);
  if (!Number.isSafeInteger(position)) throw new Error("Posizione della coda notifiche non valida.");
  await connection.query(`INSERT INTO ordering_entity_push_index(id,subscription_id,order_id,status,created_at,position) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status`, [id, subscriptionId, string(message.orderId) ?? "", string(message.status) ?? "", string(message.createdAt) ?? "", position]);
  if (!previous && !importing) await connection.query("UPDATE ordering_entity_records SET document=jsonb_set(document,'{value,queuePosition}',to_jsonb($2::bigint)) WHERE namespace='ordering-orderPush-messages' AND id=$1", [id, position]);
  const headId = (await connection.query<{ id: string }>("SELECT id FROM ordering_entity_push_index WHERE subscription_id=$1 AND status='pending' ORDER BY position,id LIMIT 1", [subscriptionId])).rows[0]?.id ?? null;
  await connection.query(`INSERT INTO ordering_entity_queues(kind,id,head_id,membership_generation) VALUES('push',$1,$2,1)
    ON CONFLICT(kind,id) DO UPDATE SET head_id=EXCLUDED.head_id,
      membership_generation=ordering_entity_queues.membership_generation+$3`, [subscriptionId, headId, membershipChange ? 1 : 0]);
}
export async function projectSubscription(connection: OrderingSql, subscription: JsonDocument) {
  const id = string(subscription.id); const endpoint = string(object(subscription.subscription).endpoint); if (!id || !endpoint) return;
  const endpointHash = createHash("sha256").update(endpoint).digest("hex");
  await connection.query(`INSERT INTO ordering_entity_subscription_index(id,endpoint_hash,session_id,customer_id,store_id,origin,active) VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT(id) DO UPDATE SET endpoint_hash=EXCLUDED.endpoint_hash,session_id=EXCLUDED.session_id,customer_id=EXCLUDED.customer_id,store_id=EXCLUDED.store_id,origin=EXCLUDED.origin,active=EXCLUDED.active`, [id, endpointHash, string(subscription.sessionId) ?? "", string(subscription.customerId) ?? "", string(subscription.storeId) ?? "", string(subscription.origin) ?? "", subscription.active === true]);
}
