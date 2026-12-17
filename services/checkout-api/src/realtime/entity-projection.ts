import type { UpdateScopeKind, UpdateTopic } from "@pizzaos/domain";
import { digest, document, documents, publicOffersProjection, stable } from "./projection";
import type { RealtimeGrant, RevisionValue } from "./projection";

export interface EntityRevisionValue extends RevisionValue { sourceKind: string; sourceId: string; }
export interface EntityRealtimeGrant extends RealtimeGrant { sourceKind: string; sourceId: string; }
export interface EntityRealtimeProjection { revisions: EntityRevisionValue[]; grants: EntityRealtimeGrant[]; }
type Row = Readonly<Record<string, unknown>>;
const text = (value: unknown) => typeof value === "string" ? value : "";
const storeTopics: readonly UpdateTopic[] = ["catalog", "configuration", "orders", "groups", "promotions", "emails", "deliveries", "access", "analytics"];
const customerTopics: readonly UpdateTopic[] = ["orders", "groups", "context", "wallet"];

/** Hash each owned source separately: a partial draft can never replace a collection hash. */
export function deriveEntityRealtimeProjection(snapshot: Row): EntityRealtimeProjection {
  const revisions: EntityRevisionValue[] = []; const grants: EntityRealtimeGrant[] = [];
  function source(sourceKind: string, sourceId: string) {
    return {
      sourceKind, sourceId,
      signal(scopeKind: UpdateScopeKind, scopeId: string, topic: UpdateTopic, value: unknown) {
        if (scopeId && sourceId) revisions.push({ sourceKind, sourceId, scopeKind, scopeId, topic, value: digest(value) });
      },
      grant(subjectKind: RealtimeGrant["subjectKind"], subjectId: string, scopeKind: UpdateScopeKind, scopeId: string, topic: UpdateTopic) {
        if (subjectId && scopeId && sourceId) grants.push({ sourceKind, sourceId, subjectKind, subjectId, scopeKind, scopeId, topic });
      }
    };
  }
  function customer(src: ReturnType<typeof source>, actorId: string) {
    if (!actorId) return;
    for (const topic of customerTopics) {
      src.grant("actor", `id:${actorId}`, "customer", actorId, topic);
      // The stable baseline makes a customer's future topics subscribable.
      source("customer-presence", digest([src.sourceKind, src.sourceId, actorId])).signal("customer", actorId, topic, true);
    }
  }
  const stores = document(snapshot.stores); const orders = documents(snapshot.orders); const groups = documents(snapshot.groups);
  for (const [storeId, entry] of Object.entries(document(snapshot.storeClassification))) {
    const workspace = document(entry);
    source("customer-classification", storeId).signal("store", storeId, "promotions", workspace);
    for (const [customerId, raw] of Object.entries(document(workspace.customers))) {
      const { blacklist, goldenlist } = document(raw);
      if (blacklist || goldenlist) source("customer-ordering-rules", digest([storeId, customerId]))
        .signal("customer", customerId, "access", { blacklist, goldenlist });
    }
  }
  for (const [storeId, value] of Object.entries(document(snapshot.storeOffers))) {
    const offers = document(value); const src = source("store-offers", storeId);
    src.signal("store", storeId, "promotions", offers);
    src.signal("public-store", storeId, "catalog", publicOffersProjection(offers));
    for (const [awardId, raw] of Object.entries(document(offers.monthlyAwards))) {
      const award = document(raw);
      const actorId = text(award.customerId);
      const grant = source("monthly-store-offer", awardId);
      customer(grant, actorId);
      grant.signal("customer", actorId, "wallet", award);
    }
  }
  const delivery = document(snapshot.delivery); const riders = document(delivery.riders);
  const assignments = document(delivery.assignments); const issues = document(delivery.issues);
  for (const [storeId, value] of Object.entries(stores)) {
    const store = document(value); const src = source("store", storeId);
    // Empty operational collections still own a subscribable scope and retain
    // its monotonic counter when an administrative reconciliation runs.
    for (const topic of storeTopics) source("store-presence", storeId).signal("store", storeId, topic, true);
    // Stock belongs to individual ingredient sources. Otherwise two completions
    // on disjoint ingredients would overwrite each other's stale store hash.
    const metadata = Object.fromEntries(Object.entries(store).filter(([key]) => key !== "ingredients"));
    const { operationalSettings: _operationalSettings, ...publicMetadata } = metadata;
    void _operationalSettings;
    src.signal("public-store", storeId, "catalog", publicMetadata);
    src.signal("store", storeId, "configuration", metadata);
    src.signal("store", storeId, "catalog", { store: metadata, drafts: document(snapshot.menuDrafts)[storeId] });
    for (const ingredient of documents(store.ingredients)) {
      const item = source("ingredient", digest([storeId, ingredient.id]));
      for (const topic of ["configuration", "catalog"] as const) item.signal("store", storeId, topic, ingredient);
      item.signal("public-store", storeId, "catalog", ingredient);
    }
    const calendar = source("calendar", storeId);
    calendar.signal("public-store", storeId, "catalog", document(snapshot.protectedOrderCalendars)[storeId] ?? {});
  }
  for (const member of documents(snapshot.memberships)) {
    const storeId = text(member.storeId); const email = text(member.email).trim().toLowerCase();
    const src = source("membership", digest([storeId, email]));
    src.signal("store", storeId, "access", member);
    for (const topic of storeTopics) src.grant("actor", `email:${email}`, "store", storeId, topic);
  }
  const reservations = document(snapshot.reservations);
  for (const order of orders) {
    const id = text(order.id); const storeId = text(order.storeId); const actorId = text(order.customerId); const src = source("order", id);
    src.signal("store", storeId, "orders", order);
    src.signal("store", storeId, "deliveries", [id, order.status, order.revision]);
    if (!order.operator) {
      src.signal("customer", actorId, "orders", order);
      src.signal("customer", actorId, "context", order.status === "pending_payment" ? [id, order.status, order.payment] : null);
      customer(src, actorId);
    }
    const quote = document(order.quote);
    const occupied = order.status !== "cancelled" && order.payment !== "failed";
    const held = !order.reservationReleased && order.status !== "completed" && order.status !== "cancelled";
    const availability = source("order-availability", id);
    availability.signal("public-store", storeId, "catalog", {
      slot: occupied ? document(order.fulfillmentWindow).slotId ?? quote.slotId : null,
      ingredients: held ? document(reservations[id]).ingredients ?? {} : {},
      additions: documents(order.additions).filter(addition => !addition.applied && !addition.reservationReleased)
        .map(addition => [addition.id, document(reservations[text(addition.id)]).ingredients ?? {}])
    });
    const coupons = documents(document(quote.promotions).coupons);
    if (coupons.length) {
      const usage = source("coupon-use", id);
      const value = order.status === "cancelled" ? null : [id, actorId, coupons.map(coupon => coupon.id), order.status === "pending_payment" ? "reserved" : "consumed"];
      usage.signal("store", storeId, "promotions", value); usage.signal("public-store", storeId, "catalog", value);
    }
    const assignment = document(assignments[id]); const rider = document(riders[text(assignment.riderId)]);
    const email = text(rider.email).trim().toLowerCase();
    if (email) src.signal("rider", digest(["rider", email]), "deliveries", { order, assignment, issue: issues[id] });
  }
  for (const group of groups) {
    const id = text(group.id); const storeId = text(group.storeId); const src = source("group", id);
    src.signal("group", id, "groups", group); src.signal("store", storeId, "groups", group);
    const actors = new Set([text(group.hostId), ...documents(group.participants).map(member => text(member.actorId))].filter(Boolean));
    for (const actorId of actors) {
      customer(src, actorId); src.signal("customer", actorId, "groups", group);
      // The public active context derives from membership. Its private pointer
      // can be repaired without an observable change and is not fully loaded
      // for other participants in a local mutation.
      src.signal("customer", actorId, "context", [id, group.status, group.revision, group.participants]);
    }
    for (const member of documents(group.participants)) {
      const actorId = text(member.actorId) || (member.host ? text(group.hostId) : ""); const guestId = text(member.capabilityHash);
      if (actorId) src.grant("actor", `id:${actorId}`, "group", id, "groups");
      if (guestId) {
        src.grant("guest", guestId, "group", id, "groups"); src.grant("guest", guestId, "customer", guestId, "context");
        src.signal("customer", guestId, "context", [id, group.status, group.revision]);
      }
    }
  }
  for (const [id, value] of Object.entries(document(snapshot.groupReservations))) {
    const reservation = document(value);
    source("group-reservation", id).signal("public-store", text(reservation.storeId), "catalog", reservation);
  }
  const promotions = document(snapshot.promotions);
  for (const [id, value] of Object.entries(document(snapshot.customerPlans))) {
    const plan = document(value); const src = source("customer-plan", id);
    src.signal("store", text(plan.storeId), "promotions", plan);
    src.signal("public-store", text(plan.storeId), "catalog", plan);
  }
  for (const [id, value] of Object.entries(document(snapshot.customerMemberships))) {
    const member = document(value); const src = source("customer-membership", id); const actorId = text(member.customerId);
    src.signal("store", text(member.storeId), "promotions", member);
    src.signal("customer", actorId, "wallet", member); customer(src, actorId);
  }
  for (const [storeId, value] of Object.entries(document(promotions.programs))) {
    const src = source("promotion-program", storeId);
    src.signal("store", storeId, "promotions", value); src.signal("public-store", storeId, "catalog", value);
  }
  for (const [storeId, value] of Object.entries(document(promotions.coupons))) for (const coupon of documents(value)) {
    const src = source("promotion-coupon", digest([storeId, coupon.id]));
    src.signal("store", storeId, "promotions", coupon); src.signal("public-store", storeId, "catalog", coupon);
    for (const actorId of Array.isArray(coupon.customerIds) ? coupon.customerIds.filter((id): id is string => typeof id === "string" && Boolean(id)) : []) {
      src.signal("customer", actorId, "wallet", coupon); customer(src, actorId);
    }
  }
  for (const movement of documents(promotions.movements)) {
    const src = source("loyalty-movement", text(movement.id)); const actorId = text(movement.customerId);
    src.signal("store", text(movement.storeId), "promotions", movement); src.signal("customer", actorId, "wallet", movement);
    customer(src, actorId);
  }
  for (const message of documents(document(snapshot.operationalEmails).messages)) {
    const visible = Object.fromEntries(Object.entries(message).filter(([key]) => ["id", "orderId", "event", "recipient", "status", "attempts", "createdAt", "updatedAt", "sentAt", "nextAttemptAt", "lastError"].includes(key)));
    source("email", text(message.id)).signal("store", text(message.storeId), "emails", visible);
  }
  for (const [orderId, entry] of Object.entries(document(document(snapshot.analytics).entries))) {
    source("analytics", orderId).signal("store", text(document(entry).storeId), "analytics", entry);
  }
  for (const [id, value] of Object.entries(riders)) {
    const rider = document(value); const email = text(rider.email).trim().toLowerCase();
    if (!email) continue;
    const scopeId = digest(["rider", email]); const src = source("rider", id);
    src.signal("rider", scopeId, "access", rider); src.signal("store", text(rider.storeId), "access", rider);
    source("rider-presence", id).signal("rider", scopeId, "deliveries", true);
    src.signal("store", text(rider.storeId), "deliveries", rider);
    src.grant("actor", `email:${email}`, "rider", scopeId, "access");
    if (rider.active === true) src.grant("actor", `email:${email}`, "rider", scopeId, "deliveries");
  }
  for (const [orderId, value] of Object.entries(assignments)) {
    const assignment = document(value); const order = orders.find(item => item.id === orderId);
    const rider = document(riders[text(assignment.riderId)]); const email = text(rider.email).trim().toLowerCase();
    const src = source("assignment", orderId); const payload = { assignment, issue: issues[orderId] };
    if (order) src.signal("store", text(order.storeId), "deliveries", payload);
    if (email) src.signal("rider", digest(["rider", email]), "deliveries", payload);
  }
  const revisionKey = (row: EntityRevisionValue) => stable([row.sourceKind, row.sourceId, row.scopeKind, row.scopeId, row.topic]);
  const grantKey = (row: EntityRealtimeGrant) => stable(row);
  return { revisions: [...new Map(revisions.map(row => [revisionKey(row), row])).values()],
    grants: [...new Map(grants.map(row => [grantKey(row), row])).values()] };
}
