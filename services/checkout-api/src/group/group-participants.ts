import { timingSafeEqual } from "node:crypto";
import type { GroupCheckout, GroupFulfillment, GroupOperationalOrder, GroupParticipant, GroupSharePayment, GroupSnapshot, IndividualActor, IndividualCart } from "@pizzaos/domain";
import type { GroupCanonicalContext, OrderingState } from "../ordering-contract";
import type { PriceWindow } from "../cart-prices";
import { hash } from "../group-fingerprint";
import { fail } from "./group-validation";

export interface GroupAccess { actor: IndividualActor | null; capability?: string; networkKey?: string; }
export interface Member extends GroupParticipant { actorId?: string; capabilityHash?: string; exitPaymentId?: string; }
export interface Charge extends GroupSharePayment {
  actor: IndividualActor; compositionHash?: string; key: string; clientKey: string; kind: "share" | "balance";
  recipe: Record<string, number>; quotedLines: NonNullable<GroupParticipant["quotedLines"]>;
  orderId?: string; productCents?: number; providerId?: string; reservedAt?: string; expiresAt?: string; refundId?: string; refundKey?: string; refundAttempt?: number;
  stripeAccount?: string;
}
interface Frozen { inputDigest?: string; input: GroupCheckout; cart: IndividualCart; actor: IndividualActor; pricing: GroupCanonicalContext; }
export interface RecordGroup {
  priceWindow?: PriceWindow;
  createdAt?: string;
  id: string; name?: string; storeId: string; hostId?: string; revision: number; status: GroupSnapshot["status"];
  inviteToken: string; inviteHash: string; participants: Member[]; payments?: Charge[];
  canonicalKey: string; creationKey?: string; creationHash?: string; fulfillment?: GroupFulfillment;
  orderRefundAttempts?: Record<string, number>;
  confirmed?: { revision: number; fingerprint: string; fulfillmentHash: string };
  declinedSimulations?: { actorId: string; key: string; digest: string; orderId: string }[];
  frozen?: Frozen; orderId?: string; previousOrderIds?: string[]; checkoutCompleted?: boolean;
}
interface Transition { fingerprint: string; groupId: string; paymentIds: string[]; }
export interface GroupState extends OrderingState { groupTransfers?: Record<string, { fingerprint: string; participantId: string }>; groupJoins?: Record<string, { fingerprint: string; groupId: string; participantId: string }>; groupTransitions?: Record<string, Transition>; groupRefundRequests?: Record<string, { fingerprint: string; paymentIds: string[] }>; groups?: Record<string, RecordGroup>; groupContexts?: Record<string, string | null>; groupLimits?: Record<string, number[]>; }
export function matches(secret: string | undefined, digest: string): boolean { return typeof secret === "string" && secret.length <= 500 && digest.length === 64 && timingSafeEqual(Buffer.from(hash(secret), "hex"), Buffer.from(digest, "hex")); }
export function scope(access: GroupAccess): string { if (access.actor) return `actor:${access.actor.id}`; if (access.capability) return `guest:${hash(access.capability)}`; return fail("unauthorized", 401, "Riapri il carrello per continuare."); }
export function member(group: RecordGroup, access: GroupAccess): Member | undefined {
  const actor = access.actor;
  const actorMember = actor && group.participants.find(person => person.actorId === actor.id || (person.host && group.hostId === actor.id));
  if (actorMember) return actorMember;
  const own = group.participants.find(person => person.capabilityHash && matches(access.capability, person.capabilityHash));
  if (own?.actorId && own.actorId !== access.actor?.id) return undefined;
  return own;
}
export function requireHost(group: RecordGroup, access: GroupAccess): Member { const own = member(group, access); if (!own?.host) fail("forbidden", 403, "Solo il creatore può gestire il gruppo."); return own; }
export function editable(group: RecordGroup) { if (group.frozen || group.status === "submitted" || group.status === "cancelled") fail("checkout_pending", 409, "Il carrello è in conferma o è già stato concluso."); }
export function expected(group: RecordGroup, value: number) { if (group.revision !== value) fail("revision_conflict", 409, "Il gruppo è cambiato: aggiorna il riepilogo."); }
export function busyCharge(group: RecordGroup, participantId: string) { return group.participants.find(person => person.id === participantId)?.exitPaymentId || group.payments?.find(payment => payment.participantId === participantId && ["processing", "requires_action", "paid"].includes(payment.status)); }
export function publicPayment(payment: Charge, canRefund: boolean, own = false): GroupSharePayment { return { ...(payment.simulatedCard ? { simulatedCard: true } : {}), id: payment.id, participantId: payment.participantId, participantName: payment.participantName, amountCents: payment.amountCents, status: payment.status, method: payment.method ?? "card", ...(payment.wallet ? { wallet: payment.wallet } : {}), ...(own && payment.stripeAccount ? { stripeAccount: payment.stripeAccount } : {}), canRefund, own }; }
export function publicSnapshot(group: RecordGroup, access: GroupAccess, invitation?: string): GroupSnapshot {
  const own = member(group, access);
  const actor = access.actor;
  const historical = Boolean(actor && group.payments?.some(payment => payment.actor.id === actor.id));
  if (!own && !historical && !matches(invitation, group.inviteHash)) fail("forbidden", 403, "Invito o accesso personale non valido.");
  const payments = (group.payments ?? []).map(payment => publicPayment(payment, group.status !== "submitted" && !group.frozen && payment.actor.id === access.actor?.id && ["paid", "refund_failed"].includes(payment.status), payment.actor.id === access.actor?.id));
  const exitPayment = own?.exitPaymentId ? group.payments?.find(payment => payment.id === own.exitPaymentId) : undefined;
  return { id: group.id, name: group.name ?? "Gruppo", storeId: group.storeId, status: group.status, revision: group.revision,
    participants: group.participants.map(person => { const current = [...payments].reverse().find(payment => payment.participantId === person.id && !["refunded", "failed"].includes(payment.status)); const quoted = group.payments?.find(payment => payment.id === current?.id)?.quotedLines; return { id: person.id, name: person.name, host: person.host, lines: structuredClone(person.lines), ...(current ? { payment: current } : {}), ...(quoted?.length ? { quotedLines: structuredClone(quoted) } : {}) }; }),
    role: own?.host ? "host" : own ? "participant" : "visitor", participantId: own?.id ?? null,
    ...(own ? { inviteToken: group.inviteToken } : {}), ...(group.orderId ? { orderId: group.orderId } : {}), checkoutPending: Boolean(group.frozen && !group.checkoutCompleted),
    ...(own?.host && group.fulfillment ? { fulfillment: structuredClone(group.fulfillment) } : {}), payments,
    ...(exitPayment ? { exitStatus: exitPayment.status === "refund_failed" ? "refund_failed" as const : "refund_pending" as const } : {}) };
}
export function projection(group: RecordGroup): GroupOperationalOrder {
  const all = (group.payments ?? []).map(payment => publicPayment(payment, ["paid", "refund_failed"].includes(payment.status)));
  return { id: group.id, ...(group.createdAt ? { createdAt: group.createdAt } : {}), storeId: group.storeId, status: group.status, revision: group.revision, participants: group.participants.map(person => { const paid = group.payments?.find(payment => payment.participantId === person.id && payment.status === "paid"); return { id: person.id, name: person.name, host: person.host, lines: structuredClone(person.lines), ...(paid ? { payment: all.find(payment => payment.id === paid.id), quotedLines: structuredClone(paid.quotedLines) } : {}) }; }), payments: all, ...(group.orderId ? { orderId: group.orderId } : {}) };
}
