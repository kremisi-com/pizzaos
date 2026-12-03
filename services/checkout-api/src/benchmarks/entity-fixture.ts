import type { IndividualActor } from "@pizzaos/domain";
import { createAcceptanceSnapshot, type AcceptanceSnapshot } from "./acceptance-fixture";

export interface EntityBenchmarkIdentity {
  role: "operator" | "rider" | "customer" | "guest";
  storeId: string;
  actor: IndividualActor;
  capability: string;
}
/** Synthetic fixtures only. No account, contact or provider data is imported. */
export function createEntityBenchmarkFixture(storesCount: number, sessionsCount: number, multiplier: number) {
  const base = createAcceptanceSnapshot();
  const storeIds = Array.from({ length: storesCount }, (_, index) => `entity-store-${index}`);
  const identities: EntityBenchmarkIdentity[] = [];
  const operatorCount = Math.max(1, Math.floor(sessionsCount / 10));
  const riderCount = Math.max(1, Math.floor(sessionsCount / 10));
  const guestCount = Math.max(1, Math.floor(sessionsCount / 5));
  const counts = { operator: operatorCount, rider: riderCount, customer: sessionsCount - operatorCount - riderCount - guestCount, guest: guestCount };
  for (const role of ["operator", "rider", "customer", "guest"] as const) for (let index = 0; index < counts[role]; index++) {
    const id = `entity-${role}-${index}`;
    identities.push({ role, storeId: storeIds[index % storesCount], actor: { id, name: "Persona sintetica", email: `${id}@example.test` }, capability: `entity-guest-capability-${index}-000000000000000000000000` });
  }
  const customers = identities.filter(identity => identity.role === "customer");
  const template = Object.values(base.stores)[0];
  const snapshot: AcceptanceSnapshot = {
    ...base, stores: {}, orders: {}, groups: {}, groupContexts: {}, memberships: [], events: [], cursor: 0,
    operationalEmails: { messages: [], revisions: {}, sequence: 5000 * multiplier },
    delivery: { riders: {}, assignments: {}, issues: {} }
  };
  for (const storeId of storeIds) {
    snapshot.stores[storeId] = { ...structuredClone(template), id: storeId, name: "Sede sintetica",
      ingredients: [{ id: "base", name: "Ingrediente sintetico", stock: 1_000_000 }, { id: "alternative", name: "Ingrediente sintetico", stock: 1_000_000 }],
      products: [structuredClone(template.products[0]), { ...structuredClone(template.products[0]), id: "product-alt", ingredients: { alternative: 1 } }],
      slots: [{ id: "slot-primary", startsAt: "2026-11-30T18:00:00.000Z", capacity: 1_000_000 }, { id: "slot-secondary", startsAt: "2026-11-30T19:00:00.000Z", capacity: 1_000_000 }] };
    snapshot.operationalEmails.revisions[storeId] = 0;
  }
  for (const identity of identities) {
    if (identity.role === "operator") snapshot.memberships.push({ storeId: identity.storeId, email: identity.actor.email });
    if (identity.role === "rider") snapshot.delivery.riders[identity.actor.id] = { id: identity.actor.id, storeId: identity.storeId, email: identity.actor.email, name: identity.actor.name, active: true };
  }
  const orderTemplate = Object.values(base.orders)[0];
  for (let index = 0; index < 1000 * multiplier; index++) {
    const id = `entity-history-${index}`; const storeId = storeIds[index % storesCount]; const customer = customers[index % customers.length].actor;
    snapshot.orders[id] = { ...structuredClone(orderTemplate), id, storeId, customerId: customer.id,
      cart: { ...structuredClone(orderTemplate.cart), storeId }, contact: { name: customer.name, email: customer.email, phone: "+390000000000" } };
  }
  const groupTemplate = Object.values(base.groups)[0];
  for (let index = 0; index < 100 * multiplier; index++) {
    const id = `entity-history-group-${index}`;
    snapshot.groups[id] = { ...structuredClone(groupTemplate), id, storeId: storeIds[index % storesCount], canonicalKey: `entity-history-key-${index}` };
  }
  const emailTemplate = base.operationalEmails.messages[0];
  for (let index = 0; index < 5000 * multiplier; index++) {
    const order = snapshot.orders[`entity-history-${Math.floor(index / 5)}`];
    snapshot.operationalEmails.messages.push({ ...structuredClone(emailTemplate), id: `entity-history-email-${index}`, storeId: order.storeId,
      orderId: order.id, recipient: order.contact.email, key: `entity-history-email-key-${index}`, sequence: index + 1, messageId: `<entity-history-${index}@example.test>` });
    snapshot.operationalEmails.revisions[order.storeId]++;
  }
  return { snapshot, identities, storeIds, counts };
}
