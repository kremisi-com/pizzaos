import { isQuantity } from "@pizzaos/domain";
import { createHash } from "node:crypto";
import type { JsonDocument, JsonValue } from "../persistence";
import type { OrderingSql } from "./sql";
const object = (value: JsonValue | undefined): JsonDocument => value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
const array = (value: JsonValue | undefined): JsonDocument[] => Array.isArray(value) ? value.map(object) : [];
const text = (value: JsonValue | undefined) => typeof value === "string" ? value : "";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const integer = (value: JsonValue | undefined) => typeof value === "number" && Number.isSafeInteger(value) ? value : 0;

/** Batch projection rebuild is administrative only; runtime mutations use local deltas. */
export async function importOrderingProjections(connection: OrderingSql, snapshot: JsonDocument) {
  const orders: JsonDocument[] = []; const groups: JsonDocument[] = []; const groupOrders: JsonDocument[] = [];
  const members: JsonDocument[] = []; const creations: JsonDocument[] = []; const targets: JsonDocument[] = [];
  const stock: JsonDocument[] = []; const slots: JsonDocument[] = []; const coupons: JsonDocument[] = []; const movements: JsonDocument[] = [];
  const emails: JsonDocument[] = []; const pushes: JsonDocument[] = []; const subscriptions: JsonDocument[] = [];
  const queues = new Map<string, JsonDocument>(); const storeSequences = new Map<string, number>();
  function recipe(ownerId: string, ownerKind: string, storeId: string, value: JsonDocument, orderId: string | null, groupId: string | null) {
    for (const [ingredientId, quantity] of Object.entries(value)) if (typeof quantity === "number" && isQuantity(quantity) && quantity > 0) stock.push({ owner_id: ownerId, owner_kind: ownerKind, store_id: storeId, ingredient_id: ingredientId, quantity, order_id: orderId, group_id: groupId });
  }
  for (const [id, input] of Object.entries(object(snapshot.orders))) {
    const order = object(input); const quote = object(order.quote); const additions = array(order.additions);
    const storeId = text(order.storeId); const customerId = text(order.customerId); const status = text(order.status); const payment = text(order.payment);
    const needsWork = status === "pending_payment" || status === "awaiting_acceptance" || payment === "refund_pending"
      || status === "cancelled" && payment === "failed" && Boolean(order.providerIntentId)
      || additions.some(addition => ["processing", "requires_action", "refund_pending"].includes(text(addition.payment)));
    const window = order.fulfillmentWindow ? object(order.fulfillmentWindow) : quote;
    orders.push({ id, store_id: storeId, customer_id: customerId, status, payment, slot_id: window.slotId ?? null, slot_starts_at: window.slotStartsAt ?? null,
      created_at: order.createdAt ?? null, group_id: object(order.settlement).groupId ?? null, submitted_at: order.submittedAt ?? null, is_group: Boolean(order.settlement), needs_work: needsWork });
    if (typeof order.providerIntentId === "string" && order.providerIntentId) targets.push({ provider_id: order.providerIntentId, kind: "order", entity_id: id, related_id: "" });
    const active = !order.reservationReleased && status !== "completed" && status !== "cancelled";
    if (active) recipe(id, "order", storeId, object(object(object(snapshot.reservations)[id]).ingredients), id, null);
    for (const addition of additions) {
      if (typeof addition.providerIntentId === "string" && addition.providerIntentId) targets.push({ provider_id: addition.providerIntentId, kind: "order", entity_id: id, related_id: text(addition.id) });
      if (!addition.applied && !addition.reservationReleased) recipe(text(addition.id), "addition", storeId, object(object(object(snapshot.reservations)[text(addition.id)]).ingredients), id, null);
    }
    if (status !== "cancelled" && payment !== "failed" && typeof window.slotId === "string") slots.push({ order_id: id, store_id: storeId, slot_id: window.slotId, starts_at: window.slotStartsAt ?? null, active });
    if (status !== "cancelled") for (const coupon of array(object(quote.promotions).coupons)) if (typeof coupon.id === "string") coupons.push({ order_id: id, coupon_id: coupon.id, store_id: storeId, customer_id: customerId, state: status === "pending_payment" ? "reserved" : "consumed" });
  }
  const reservationGroups = new Map<string, string>();
  for (const [id, input] of Object.entries(object(snapshot.groups))) {
    const group = object(input); const storeId = text(group.storeId); const payments = array(group.payments);
    groups.push({ id, store_id: storeId, host_id: group.hostId ?? null, status: text(group.status), order_id: group.orderId ?? null, visible: Boolean(group.orderId) || payments.some(payment => payment.status === "paid" || Boolean(payment.refundKey)) });
    for (const orderId of new Set([group.orderId, ...(Array.isArray(group.previousOrderIds) ? group.previousOrderIds : [])])) if (typeof orderId === "string") groupOrders.push({ group_id: id, order_id: orderId });
    for (const person of array(group.participants)) {
      const actorId = text(person.actorId) || (person.host ? text(group.hostId) : ""); const guestId = text(person.capabilityHash);
      for (const principal of [...(actorId ? [`actor:${actorId}`] : []), ...(guestId ? [`guest:${guestId}`] : [])]) {
        if (!["submitted", "cancelled"].includes(text(group.status))) members.push({ group_id: id, store_id: storeId, principal });
        if (person.host && typeof group.creationKey === "string") creations.push({ group_id: id, store_id: storeId, principal, request_key: group.creationKey });
      }
    }
    for (const payment of payments) {
      reservationGroups.set(text(payment.id), id);
      if (typeof payment.providerId === "string" && payment.providerId) targets.push({ provider_id: payment.providerId, kind: "group", entity_id: id, related_id: text(payment.id) });
    }
  }
  // The legacy rule counts every group reservation, even an orphan requiring
  // later investigation. Import must never make that stock silently available.
  for (const [id, value] of Object.entries(object(snapshot.groupReservations))) {
    const reservation = object(value); recipe(id, "group-payment", text(reservation.storeId), object(reservation.recipe), null, reservationGroups.get(id) ?? null);
  }
  for (const movement of array(object(snapshot.promotions).movements)) {
    const points = integer(movement.points); let balance = 0; let held = 0;
    if (movement.kind === "earn" && movement.status === "posted") balance = points;
    if (movement.kind === "reward" && movement.status === "spent") balance = -points;
    if (movement.kind === "reward" && movement.status === "reserved") held = points;
    if (text(movement.storeId) && text(movement.customerId)) movements.push({ store_id: text(movement.storeId), customer_id: text(movement.customerId), balance_points: balance, held_points: held });
  }
  for (const message of array(object(snapshot.operationalEmails).messages)) {
    if (!text(message.id) || !text(message.orderId) || !text(message.recipient)) continue;
    const recipient = digest(text(message.recipient).trim().toLowerCase()); const queueId = digest(JSON.stringify([message.orderId, recipient]));
    const position = integer(message.queuePosition ?? message.sequence); const storeId = text(message.storeId);
    emails.push({ id: text(message.id), order_id: text(message.orderId), recipient_hash: recipient, store_id: storeId, status: text(message.status), position });
    storeSequences.set(storeId, Math.max(storeSequences.get(storeId) ?? 1, integer(message.sequence) + 1));
    const queueKey = `email:${queueId}`; const queue = queues.get(queueKey) ?? { kind: "email", id: queueId, head_id: null, next_position: 1, membership_generation: 1, head_position: Number.MAX_SAFE_INTEGER };
    queue.next_position = Math.max(Number(queue.next_position), position + 1);
    if (message.status !== "sent" && (position < Number(queue.head_position) || position === Number(queue.head_position) && text(message.id) < text(queue.head_id))) { queue.head_id = text(message.id); queue.head_position = position; }
    queues.set(queueKey, queue);
  }
  for (const message of array(object(snapshot.orderPush).messages)) {
    if (!text(message.id) || !text(message.subscriptionId)) continue;
    const queueKey = `push:${message.subscriptionId}`; const queue = queues.get(queueKey) ?? { kind: "push", id: text(message.subscriptionId), head_id: null, next_position: 1, membership_generation: 1 };
    const position = integer(message.queuePosition) || Number(queue.next_position); queue.next_position = Math.max(Number(queue.next_position), position + 1);
    pushes.push({ id: text(message.id), subscription_id: text(message.subscriptionId), order_id: text(message.orderId), status: text(message.status), created_at: text(message.createdAt), position });
    if (message.status === "pending" && queue.head_id === null) queue.head_id = text(message.id);
    queues.set(queueKey, queue);
  }
  for (const subscription of array(object(snapshot.orderPush).subscriptions)) if (text(subscription.id) && text(object(subscription.subscription).endpoint)) subscriptions.push({ id: text(subscription.id), endpoint_hash: digest(text(object(subscription.subscription).endpoint)), session_id: text(subscription.sessionId), customer_id: text(subscription.customerId), store_id: text(subscription.storeId), origin: text(subscription.origin), active: subscription.active === true });
  await connection.query(`TRUNCATE ordering_entity_order_index,ordering_entity_group_index,ordering_entity_group_orders,ordering_entity_group_members,ordering_entity_group_creations,ordering_entity_provider_targets,
    ordering_entity_stock_reservations,ordering_entity_stock_totals,ordering_entity_slot_occupations,ordering_entity_slot_totals,
    ordering_entity_coupon_uses,ordering_entity_coupon_totals,ordering_entity_wallet_totals,ordering_entity_queues,ordering_entity_email_index,ordering_entity_email_store_sequence,ordering_entity_push_index,ordering_entity_subscription_index`);
  async function insert(statement: string, values: readonly JsonDocument[]) { if (values.length) await connection.query(statement, [JSON.stringify(values)]); }
  await insert(`INSERT INTO ordering_entity_order_index SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(id text,store_id text,customer_id text,status text,payment text,slot_id text,slot_starts_at text,created_at text,group_id text,submitted_at text,is_group boolean,needs_work boolean)`, orders);
  await insert(`INSERT INTO ordering_entity_group_index SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(id text,store_id text,host_id text,status text,order_id text,visible boolean)`, groups);
  await insert(`INSERT INTO ordering_entity_group_orders SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(group_id text,order_id text) ON CONFLICT DO NOTHING`, groupOrders);
  await insert(`INSERT INTO ordering_entity_group_members SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(group_id text,store_id text,principal text) ON CONFLICT DO NOTHING`, members);
  await insert(`INSERT INTO ordering_entity_group_creations SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(group_id text,store_id text,principal text,request_key text) ON CONFLICT DO NOTHING`, creations);
  await insert(`INSERT INTO ordering_entity_provider_targets SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(provider_id text,kind text,entity_id text,related_id text) ON CONFLICT DO NOTHING`, targets);
  await insert(`INSERT INTO ordering_entity_stock_reservations SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(owner_id text,owner_kind text,store_id text,ingredient_id text,quantity numeric,order_id text,group_id text)`, stock);
  await connection.query("INSERT INTO ordering_entity_stock_totals SELECT store_id,ingredient_id,sum(quantity) FROM ordering_entity_stock_reservations GROUP BY store_id,ingredient_id");
  await insert(`INSERT INTO ordering_entity_slot_occupations SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(order_id text,store_id text,slot_id text,starts_at text,active boolean)`, slots);
  await connection.query("INSERT INTO ordering_entity_slot_totals SELECT store_id,slot_id,max(starts_at),count(*),sum(active::integer) FROM ordering_entity_slot_occupations GROUP BY store_id,slot_id");
  await insert(`INSERT INTO ordering_entity_coupon_uses SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(order_id text,coupon_id text,store_id text,customer_id text,state text)`, coupons);
  await connection.query(`INSERT INTO ordering_entity_coupon_totals SELECT store_id,coupon_id,'' AS customer_id,count(*) FILTER(WHERE state='reserved'),count(*) FILTER(WHERE state='consumed') FROM ordering_entity_coupon_uses GROUP BY store_id,coupon_id
    UNION ALL SELECT store_id,coupon_id,customer_id,count(*) FILTER(WHERE state='reserved'),count(*) FILTER(WHERE state='consumed') FROM ordering_entity_coupon_uses WHERE customer_id<>'' GROUP BY store_id,coupon_id,customer_id`);
  await insert(`INSERT INTO ordering_entity_wallet_totals SELECT store_id,customer_id,sum(balance_points),sum(held_points) FROM jsonb_to_recordset($1::jsonb) AS r(store_id text,customer_id text,balance_points bigint,held_points bigint) GROUP BY store_id,customer_id`, movements);
  await insert(`INSERT INTO ordering_entity_email_index SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(id text,order_id text,recipient_hash text,store_id text,status text,position bigint)`, emails);
  await insert(`INSERT INTO ordering_entity_email_store_sequence SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(store_id text,next_sequence bigint)`, [...storeSequences].map(([store_id, next_sequence]) => ({ store_id, next_sequence })));
  await insert(`INSERT INTO ordering_entity_push_index SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(id text,subscription_id text,order_id text,status text,created_at text,position bigint)`, pushes);
  await insert(`INSERT INTO ordering_entity_queues SELECT kind,id,head_id,next_position,membership_generation FROM jsonb_to_recordset($1::jsonb) AS r(kind text,id text,head_id text,next_position bigint,membership_generation bigint)`, [...queues.values()]);
  await insert(`INSERT INTO ordering_entity_subscription_index SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(id text,endpoint_hash text,session_id text,customer_id text,store_id text,origin text,active boolean)`, subscriptions);
}
