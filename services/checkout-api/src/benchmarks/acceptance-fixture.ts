import type { GroupParticipant, GroupSnapshot, IndividualActor, IndividualOrder, IndividualStore, OperationalEmailDelivery, UpdateScope } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import type { DeliveryData } from "../delivery/delivery-service";
import { digest } from "../realtime/projection";

interface SyntheticGroup {
  id: string; name: string; storeId: string; hostId: string; revision: number; status: GroupSnapshot["status"];
  inviteToken: string; inviteHash: string; canonicalKey: string;
  participants: (GroupParticipant & { actorId?: string; capabilityHash?: string })[];
  payments: []; checkoutCompleted: boolean;
}
interface SyntheticEmail extends OperationalEmailDelivery {
  storeId: string; key: string; sequence: number; subject: string; text: string; messageId: string;
  claim: null; leaseUntil: null;
}
export interface AcceptanceSnapshot extends OrderingState {
  groups: Record<string, SyntheticGroup>;
  groupContexts: Record<string, string | null>;
  operationalEmails: { messages: SyntheticEmail[]; revisions: Record<string, number>; sequence: number };
  delivery: DeliveryData;
}
export interface AcceptanceSession {
  role: "operator" | "rider" | "customer" | "guest";
  actor: IndividualActor | null;
  capability?: string;
  scopes: UpdateScope[];
}
export const ACCEPTANCE_DATE = "2026-11-30T12:00:00.000Z";
const storeIds = ["benchmark-store-a", "benchmark-store-b"] as const;
const actor = (index: number): IndividualActor => ({ id: String(201 + index), email: `benchmark-${index}@example.test`, name: `Persona sintetica ${index}` });
const guestCapability = (index: number) => `benchmark-guest-${index}-000000000000000000000000`;

/** Synthetic terminal history: no Stripe intents, SMTP backlog, deadlines or Workflow starts. */
export function createAcceptanceSnapshot(): AcceptanceSnapshot {
  const stores: Record<string, IndividualStore> = Object.fromEntries(storeIds.map((id, index) => [id, {
    id, name: `Sede sintetica ${index + 1}`, latitude: 45 + index / 100, longitude: 9 + index / 100,
    acceptingOrders: true, timeZone: "Europe/Rome", deliveryBands: [{ upToKm: 10, feeCents: 200, minimumCents: 800 }],
    ingredients: [{ id: "base", name: "Ingrediente sintetico", stock: null }],
    products: [{ id: "product", productType: "product", name: "Prodotto sintetico", description: "Fixture benchmark", priceCents: 800, available: true, allergens: [], ingredients: { base: 1 }, options: [] }],
    slots: [{ id: `slot-${index}`, startsAt: "2026-11-30T18:00:00.000Z", endsAt: "2026-11-30T19:00:00.000Z", capacity: 2000 }]
  } satisfies IndividualStore]));
  const orders: Record<string, IndividualOrder> = {};
  for (let index = 0; index < 1000; index++) {
    const storeId = storeIds[index % 2]; const customer = actor(4 + index % 12); const id = `benchmark-order-${index}`;
    orders[id] = { id, storeId, customerId: customer.id,
      cart: { storeId, lines: [{ productId: "product", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: `slot-${index % 2}`, notes: "" },
      quote: { fingerprint: digest([id, 800]), subtotalCents: 800, deliveryCents: 0, totalCents: 800, slotId: `slot-${index % 2}`, slotStartsAt: "2026-11-30T18:00:00.000Z", lines: [{ productId: "product", name: "Prodotto sintetico", quantity: 1, unitCents: 800, optionIds: [], notes: "" }] },
      contact: { name: customer.name, email: customer.email, phone: "+390000000000" },
      status: "cancelled", payment: "refunded", method: "cash", notes: "", createdAt: ACCEPTANCE_DATE, submittedAt: ACCEPTANCE_DATE,
      acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: true, unavailableProductIds: [], providerIntentId: null, refundId: null, refundAttempt: 0, revision: 5 };
  }
  const groups: Record<string, SyntheticGroup> = {};
  for (let index = 0; index < 100; index++) {
    const id = `benchmark-group-${index}`; const host = actor(4 + index % 12); const inviteToken = `benchmark-invite-${index}`;
    groups[id] = { id, name: `Raccolta sintetica ${index}`, storeId: storeIds[index % 2], hostId: host.id, revision: 3,
      status: "cancelled", inviteToken, inviteHash: digest(inviteToken), canonicalKey: `benchmark-canonical-${index}`, payments: [], checkoutCompleted: true,
      participants: [{ id: `host-${index}`, actorId: host.id, name: host.name, host: true, lines: [] },
        ...(index < 4 ? [{ id: `guest-${index}`, capabilityHash: digest(guestCapability(index)), name: `Ospite sintetico ${index}`, host: false, lines: [] }] : [])] };
  }
  const events = ["received", "accepted", "ready", "cancelled", "refund_succeeded"] as const;
  const messages: SyntheticEmail[] = Array.from({ length: 5000 }, (_, index) => {
    const order = orders[`benchmark-order-${Math.floor(index / 5)}`]; const event = events[index % 5];
    return { id: `benchmark-email-${index}`, storeId: order.storeId, orderId: order.id, recipient: order.contact.email,
      event, key: JSON.stringify([order.id, event, ""]), sequence: index + 1, subject: "Aggiornamento sintetico",
      text: `Messaggio sintetico di benchmark per ${order.id}. Nessun invio autorizzato.`, messageId: `<benchmark-${index}@example.test>`,
      status: "sent", attempts: 1, createdAt: ACCEPTANCE_DATE, updatedAt: ACCEPTANCE_DATE, sentAt: ACCEPTANCE_DATE,
      nextAttemptAt: null, lastError: null, claim: null, leaseUntil: null };
  });
  return { stores, orders, memberships: storeIds.map((storeId, index) => ({ storeId, email: actor(index).email })),
    idempotency: {}, events: Object.values(orders).map((order, index) => ({ cursor: index + 1, storeId: order.storeId, orderId: order.id, revision: order.revision })), cursor: 1000,
    groups, groupContexts: {}, operationalEmails: { messages, revisions: Object.fromEntries(storeIds.map(id => [id, 2500])), sequence: 5000 },
    delivery: { riders: Object.fromEntries(storeIds.map((storeId, index) => [`benchmark-rider-${index}`, { id: `benchmark-rider-${index}`, storeId, email: actor(2 + index).email, name: actor(2 + index).name, active: true }])), assignments: {}, issues: {} } };
}

/** Twenty independent logical identities, including four cookie capability holders. */
export function createAcceptanceSessions(): AcceptanceSession[] {
  return [
    ...storeIds.map((id, index): AcceptanceSession => ({ role: "operator", actor: actor(index), scopes: [{ kind: "store", id }, { kind: "public-store", id }] })),
    ...storeIds.map((id, index): AcceptanceSession => ({ role: "rider", actor: actor(2 + index), scopes: [{ kind: "rider", id: digest(["rider", actor(2 + index).email]) }] })),
    ...Array.from({ length: 12 }, (_, index): AcceptanceSession => ({ role: "customer", actor: actor(4 + index), scopes: [{ kind: "customer", id: actor(4 + index).id }] })),
    ...Array.from({ length: 4 }, (_, index): AcceptanceSession => ({ role: "guest", actor: null, capability: guestCapability(index), scopes: [{ kind: "group", id: `benchmark-group-${index}` }, { kind: "customer", id: digest(guestCapability(index)) }] }))
  ];
}
