import { createHash } from "node:crypto";
import type { UpdateScopeKind, UpdateTopic } from "@pizzaos/domain";

export interface RevisionValue { scopeKind: UpdateScopeKind; scopeId: string; topic: UpdateTopic; value: string; }
export interface RealtimeGrant { subjectKind: "actor" | "guest"; subjectId: string; scopeKind: UpdateScopeKind; scopeId: string; topic: UpdateTopic; }
export interface RealtimeProjection { revisions: RevisionValue[]; grants: RealtimeGrant[]; }
type Document = Readonly<Record<string, unknown>>;
export function document(value: unknown): Document { return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Document : {}; }
export function documents(value: unknown): Document[] { return Array.isArray(value) ? value.map(document) : Object.values(document(value)).map(document); }
export function publicOffersProjection(offers: Document) {
  const items = documents(offers.items).filter(item => item.published && !item.suspended && document(item.published).audience !== "monthly-award")
    .map(item => ({ id: item.id, published: item.published }));
  const ids = new Set(items.map(item => item.id));
  const order = Array.isArray(offers.homeOrder) ? offers.homeOrder.filter(id => ids.has(id)) : [];
  return { items, order };
}
function text(value: unknown): string { return typeof value === "string" ? value : ""; }
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
export function digest(value: unknown): string { return createHash("sha256").update(stable(value)).digest("hex"); }
const storeTopics: UpdateTopic[] = ["catalog", "configuration", "orders", "groups", "promotions", "emails", "deliveries", "access", "analytics"];

/** Pure projection of the final committed domain state. Only hashes and opaque scope identifiers leave this boundary. */
export function deriveRealtimeProjection(snapshot: Document): RealtimeProjection {
  const revisions: RevisionValue[] = [];
  const grants: RealtimeGrant[] = [];
  const stores = document(snapshot.stores);
  const orders = documents(snapshot.orders);
  const groups = documents(snapshot.groups);
  const delivery = document(snapshot.delivery);
  const riders = documents(delivery.riders);
  const assignments = document(delivery.assignments);
  const promotions = document(snapshot.promotions);
  const emails = documents(document(snapshot.operationalEmails).messages);
  const journal = documents(document(snapshot.analytics).entries);
  const actorIds = new Set<string>();
  const guestIds = new Set<string>();
  const signal = (scopeKind: UpdateScopeKind, scopeId: string, topic: UpdateTopic, value: unknown) => {
    if (scopeId) revisions.push({ scopeKind, scopeId, topic, value: digest(value) });
  };
  const grant = (subjectKind: RealtimeGrant["subjectKind"], subjectId: string, scopeKind: UpdateScopeKind, scopeId: string, topic: UpdateTopic) => {
    if (subjectId && scopeId) grants.push({ subjectKind, subjectId, scopeKind, scopeId, topic });
  };
  for (const order of orders) if (!order.operator && text(order.customerId)) actorIds.add(text(order.customerId));
  for (const group of groups) {
    const id = text(group.id);
    signal("group", id, "groups", group);
    if (text(group.hostId)) actorIds.add(text(group.hostId));
    for (const member of documents(group.participants)) {
      const actorId = text(member.actorId) || (member.host ? text(group.hostId) : "");
      const guestId = text(member.capabilityHash);
      if (actorId) { actorIds.add(actorId); grant("actor", `id:${actorId}`, "group", id, "groups"); }
      if (guestId) { guestIds.add(guestId); grant("guest", guestId, "group", id, "groups"); }
    }
  }
  for (const [storeId, value] of Object.entries(stores)) {
    const store = document(value);
    const ownOrders = orders.filter(order => order.storeId === storeId);
    const couponUsage = ownOrders.flatMap(order => order.status === "cancelled" ? []
      : documents(document(document(order.quote).promotions).coupons).map(coupon => [order.id, order.customerId, coupon.id, order.status === "pending_payment" ? "reserved" : "consumed"]));
    const ownGroups = groups.filter(group => group.storeId === storeId);
    const ownRiders = riders.filter(rider => rider.storeId === storeId);
    const ownAssignments = Object.entries(assignments).filter(([orderId]) => ownOrders.some(order => order.id === orderId));
    const publicFields = ["id", "name", "logoImageId", "logoBackgroundColor", "clientPalette", "logoCrop", "headerImageId", "publicInformation", "address", "contactPhone", "contactEmail", "acceptingOrders", "latitude", "longitude", "timeZone", "deliveryBands", "ingredients", "products", "slots", "menu", "orderSchedule", "outOfStockBehavior", "orderingSubdomain"];
    const publicStore = Object.fromEntries([...publicFields, "siteVisibility"].map(key => [key, store[key]]));
    const reservations = document(snapshot.reservations);
    const offers = document(document(snapshot.storeOffers)[storeId]);
    signal("public-store", storeId, "catalog", { store: publicStore, offers: publicOffersProjection(offers), program: document(promotions.programs)[storeId], coupons: document(promotions.coupons)[storeId], couponUsage,
      occupiedSlots: ownOrders.filter(order => order.status !== "cancelled" && order.payment !== "failed" && document(order.quote).slotId).map(order => [order.id, document(order.quote).slotId]),
      stockReservations: ownOrders.flatMap(order => [
        ...(!order.reservationReleased && order.status !== "completed" && order.status !== "cancelled" && reservations[text(order.id)] ? [[order.id, reservations[text(order.id)]]] : []),
        ...documents(order.additions).filter(addition => !addition.applied && !addition.reservationReleased && reservations[text(addition.id)]).map(addition => [addition.id, reservations[text(addition.id)]])
      ]),
      groups: documents(snapshot.groupReservations).filter(item => item.storeId === storeId), calendars: document(snapshot.protectedOrderCalendars)[storeId] });
    signal("store", storeId, "catalog", { store, drafts: document(snapshot.menuDrafts)[storeId] });
    signal("store", storeId, "configuration", store);
    signal("store", storeId, "orders", ownOrders);
    signal("store", storeId, "groups", ownGroups);
    signal("store", storeId, "promotions", { offers, program: document(promotions.programs)[storeId], coupons: document(promotions.coupons)[storeId], usage: couponUsage, movements: documents(promotions.movements).filter(item => item.storeId === storeId) });
    signal("store", storeId, "emails", emails.filter(item => item.storeId === storeId));
    signal("store", storeId, "deliveries", { riders: ownRiders, assignments: ownAssignments, issues: document(delivery.issues), orders: ownOrders.map(order => [order.id, order.status, order.revision]) });
    signal("store", storeId, "access", { memberships: documents(snapshot.memberships).filter(item => item.storeId === storeId), riders: ownRiders });
    signal("store", storeId, "analytics", journal.filter(item => item.storeId === storeId));
    for (const member of documents(snapshot.memberships).filter(item => item.storeId === storeId)) {
      const email = text(member.email).trim().toLowerCase();
      if (email) for (const topic of storeTopics) grant("actor", `email:${email}`, "store", storeId, topic);
    }
  }
  for (const actorId of actorIds) {
    const ownOrders = orders.filter(order => !order.operator && order.customerId === actorId);
    const ownGroups = groups.filter(group => group.hostId === actorId || documents(group.participants).some(member => member.actorId === actorId));
    signal("customer", actorId, "orders", ownOrders);
    signal("customer", actorId, "groups", ownGroups);
    signal("customer", actorId, "context", { groups: ownGroups.map(group => [group.id, group.status, group.revision, group.participants]), contexts: Object.keys(stores).map(storeId => document(snapshot.groupContexts)[digest([`actor:${actorId}`, storeId])]), orders: ownOrders.filter(order => order.status === "pending_payment").map(order => [order.id, order.status, order.payment]) });
    const offers = Object.values(document(snapshot.storeOffers)).flatMap(offer => documents(document(offer).monthlyAwards)).filter(offer => offer.customerId === actorId);
    signal("customer", actorId, "wallet", { movements: documents(promotions.movements).filter(item => item.customerId === actorId), terms: documents(promotions.terms).filter(item => item.customerId === actorId), programs: promotions.programs, offers });
    for (const topic of ["orders", "groups", "context", "wallet"] as const) grant("actor", `id:${actorId}`, "customer", actorId, topic);
  }
  for (const guestId of guestIds) {
    const ownGroups = groups.filter(group => documents(group.participants).some(member => member.capabilityHash === guestId));
    signal("customer", guestId, "context", { groups: ownGroups.map(group => [group.id, group.status, group.revision]), contexts: Object.keys(stores).map(storeId => document(snapshot.groupContexts)[digest([`guest:${guestId}`, storeId])]) });
    grant("guest", guestId, "customer", guestId, "context");
  }
  // The rider's stream identifier is opaque; verified email remains inside SQL grants.
  for (const rider of riders) {
    const email = text(rider.email).trim().toLowerCase();
    if (!email) continue;
    const scopeId = digest(["rider", email]);
    const ownRiders = riders.filter(item => text(item.email).trim().toLowerCase() === email);
    const riderIds = new Set(ownRiders.filter(item => item.active === true).map(item => text(item.id)));
    const ownAssignments = Object.entries(assignments).filter(([, item]) => riderIds.has(text(document(item).riderId)));
    const orderIds = new Set(ownAssignments.map(([id]) => id));
    signal("rider", scopeId, "deliveries", { assignments: ownAssignments, orders: orders.filter(order => orderIds.has(text(order.id))), issues: Object.entries(document(delivery.issues)).filter(([id]) => orderIds.has(id)) });
    signal("rider", scopeId, "access", ownRiders);
    // Access revision survives deactivation, but deliveries disappear from the authorized query.
    grant("actor", `email:${email}`, "rider", scopeId, "access");
    if (riderIds.size) grant("actor", `email:${email}`, "rider", scopeId, "deliveries");
  }
  const key = (value: RevisionValue | RealtimeGrant) => stable(value);
  return { revisions: [...new Map(revisions.map(row => [`${row.scopeKind}:${row.scopeId}:${row.topic}`, row])).values()].sort((a, b) => key(a).localeCompare(key(b))),
    grants: [...new Map(grants.map(row => [key(row), row])).values()].sort((a, b) => key(a).localeCompare(key(b))) };
}
