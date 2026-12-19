import { createHash } from "node:crypto";
import type { CustomerOfMonthOffer, GroupSharePayment, GroupSnapshot, IndividualActor, IndividualCart, IndividualLine, IndividualProduct, IndividualStore, PublicStorePromotion, PurchasableStorePromotion, StorePromotion, StorePromotionContent } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-error";
import { canonicalEntityDocument } from "../persistence";
import { referencesGoldenProduct } from "../customer-classification";
import { isMcpStoreWork } from "../mcp/write-context";

export interface MonthlyStoreOffer {
  customerId: string;
  promotion: PurchasableStorePromotion & { startsAt: string; endsAt: string };
}
export interface OfferCollection {
  storeId: string;
  items: StorePromotion[];
  homeOrder: string[];
  requests: Record<string, { fingerprint: string; id: string }>;
  monthlyAwards?: Record<string, MonthlyStoreOffer>;
}
export interface OfferActivationRecord {
  id: string; storeId: string; principals: string[]; promotion: PurchasableStorePromotion;
  products: IndividualProduct[]; fingerprint: string; line: IndividualLine;
  groupId?: string; participantId?: string; orderId?: string;
}
export interface OfferOrderingState extends OrderingState {
  storeOffers?: Record<string, OfferCollection>;
  offerActivations?: Record<string, OfferActivationRecord>;
}
interface OfferUsageGroup {
  id: string;
  storeId: string;
  status: GroupSnapshot["status"];
  orderId?: string;
  frozen?: unknown;
  checkoutCompleted?: boolean;
  payments?: Pick<GroupSharePayment, "participantId" | "status">[];
  participants: { id: string; actorId?: string; capabilityHash?: string; lines: IndividualLine[] }[];
}
export const offerHash = (value: unknown) => createHash("sha256").update(canonicalEntityDocument({ value })).digest("hex");
export function offerPrincipals(access: { actor: IndividualActor | null; capability?: string }): string[] {
  return [...(access.actor ? [`actor:${access.actor.id}`] : []), ...(access.capability ? [`guest:${createHash("sha256").update(access.capability).digest("hex")}`] : [])];
}
const trustedPrincipals = new WeakMap<IndividualCart, string[]>();
export function attachOfferPrincipals(cart: IndividualCart, principals: string[]): void { trustedPrincipals.set(cart, principals); }
export function cartOfferPrincipals(cart: IndividualCart): string[] { return trustedPrincipals.get(cart) ?? []; }
export function offerCollection(state: OfferOrderingState, storeId: string): OfferCollection {
  return state.storeOffers?.[storeId] ?? { storeId, items: [], homeOrder: [], requests: {} };
}
export function publicOffer(item: StorePromotion): PublicStorePromotion {
  if (!item.published) throw new OrderingError("not_found", "Promozione non disponibile.");
  const content = structuredClone(item.published);
  const identity = { id: item.id, storeId: item.storeId, revision: Number.parseInt(offerHash(content).slice(0, 13), 16) };
  if (content.kind !== "category") return { ...content, ...identity };
  if (!content.categoryId) throw new OrderingError("not_found", "Promozione non disponibile.");
  return { ...content, ...identity, categoryId: content.categoryId };
}
export function activeOffer(item: StorePromotion, at: Date): boolean {
  const content = item.published;
  return Boolean(content && !item.suspended && (!content.startsAt || Date.parse(content.startsAt) <= at.getTime()) && (!content.endsAt || Date.parse(content.endsAt) > at.getTime()));
}
export const isMonthlyOfferId = (id: string) => id.startsWith("monthly-");
export const monthlyOfferActivationId = (storeId: string, awardId: string) => offerHash(["customer-of-month", storeId, awardId]);

export function activePublicOffer(item: StorePromotion, at: Date): boolean {
  return item.published?.audience !== "monthly-award" && activeOffer(item, at);
}

export function monthlyStoreOfferView(state: OfferOrderingState, award: MonthlyStoreOffer, at: Date): CustomerOfMonthOffer {
  const { id, storeId, title, startsAt, endsAt } = award.promotion;
  const activation = state.offerActivations?.[monthlyOfferActivationId(storeId, id)];
  return {
    id,
    title,
    endsAt,
    available: activation ? !activation.orderId : Date.parse(startsAt) <= at.getTime() && at.getTime() < Date.parse(endsAt),
    activationId: activation?.id ?? null
  };
}

/** Snapshot an eligible model into a private grant in the caller's authoritative transaction. */
export function grantMonthlyStoreOffer(state: OfferOrderingState, input: {
  storeId: string; templateId: string; customerId: string; awardId: string; startsAt: string; endsAt: string;
}): CustomerOfMonthOffer | null {
  const { storeId, templateId, customerId, awardId, startsAt, endsAt } = input;
  const instant = new Date(startsAt);
  const data = offerCollection(state, storeId);
  const existing = data.monthlyAwards?.[awardId];
  if (existing) return existing.customerId === customerId ? monthlyStoreOfferView(state, existing, instant) : null;
  const template = data.items.find(item => item.id === templateId);
  if (!isMonthlyOfferId(awardId) || !template || template.published?.audience !== "monthly-award" || !activeOffer(template, instant)) return null;
  const products = state.stores[storeId]?.products;
  if (!products?.some(product => product.id === template.published?.productId && product.available && !referencesGoldenProduct(product, products))) return null;
  const publication = { ...structuredClone(template.published), startsAt, endsAt, inHome: false };
  const promotion = publicOffer({ ...template, id: awardId, published: publication });
  if (promotion.kind === "category") return null;
  const award: MonthlyStoreOffer = { customerId, promotion: { ...promotion, startsAt, endsAt } };
  (data.monthlyAwards ??= {})[awardId] = award;
  return monthlyStoreOfferView(state, award, instant);
}
export function promotionTargetsMenu(content: StorePromotionContent, catalog: Pick<IndividualStore, "menu" | "products">): boolean {
  const { products, menu } = catalog;
  if (content.kind !== "category") {
    return products.some(product => product.id === content.productId && product.available && !referencesGoldenProduct(product, products));
  }
  const section = menu?.sections.find(candidate => candidate.id === content.categoryId && candidate.hidden !== true);
  return Boolean(section && products.some(product => section.productIds.includes(product.id) && !referencesGoldenProduct(product, products)));
}

export function visiblePromotion(item: StorePromotion, catalog: IndividualStore, at: Date): boolean {
  return activePublicOffer(item, at) && Boolean(item.published && (item.published.kind !== "category" || promotionTargetsMenu(item.published, catalog)));
}

export function promotionBasePrice(base: number, offer: PurchasableStorePromotion["offer"]): number {
  if (offer.kind === "price") return Math.min(base, offer.value);
  return Math.max(0, base - (offer.kind === "fixed" ? offer.value : Number(BigInt(base) * BigInt(offer.value) / 10000n)));
}
export function activationIn(state: OfferOrderingState, storeId: string, line: IndividualLine): OfferActivationRecord | undefined {
  if (!line.promotionActivationId) return undefined;
  const grant = state.offerActivations?.[line.promotionActivationId];
  if (!grant || grant.storeId !== storeId || grant.promotion.productId !== line.productId || line.quantity !== 1) throw new OrderingError("invalid_input", "Attivazione promozionale non valida.");
  return grant;
}
/** Price/configuration are frozen; availability still comes from the current catalog. */
export function activatedProducts(state: OfferOrderingState, storeId: string, line: IndividualLine, current: IndividualProduct[]): IndividualProduct[] {
  const grant = activationIn(state, storeId, line);
  if (!grant) return current;
  return grant.products.map(snapshot => {
    const live = current.find(product => product.id === snapshot.id);
    return { ...structuredClone(snapshot), available: Boolean(live?.available), options: snapshot.options.map(option => ({ ...structuredClone(option),
      available: option.available !== false && Boolean(live?.options.some(item => item.id === option.id && item.available !== false)) })) };
  });
}
export function validateOfferLines(state: OfferOrderingState, storeId: string, lines: IndividualLine[], principals: readonly string[], groupId?: string, orderId?: string): void {
  const seen = new Set<string>();
  for (const line of lines) {
    const grant = activationIn(state, storeId, line); if (!grant) continue;
    if (seen.has(grant.id)) throw new OrderingError("invalid_input", "Ogni aggiunta richiede una nuova attivazione.");
    seen.add(grant.id);
    if (grant.orderId && grant.orderId !== orderId) throw new OrderingError("invalid_transition", "La promozione è già stata usata in un ordine.");
    if (grant.groupId && grant.groupId !== groupId) throw new OrderingError("forbidden", "La promozione appartiene a un altro carrello.");
    if (!grant.principals.some(principal => principals.includes(principal))) throw new OrderingError("forbidden", "La promozione appartiene a un altro cliente.");
  }
}
/** Menu publication atomically suspends invalid references; existing activations remain durable. */
export function suspendInvalidOffers(state: OfferOrderingState, storeId: string): void {
  const catalog = state.stores[storeId];
  for (const item of state.storeOffers?.[storeId]?.items ?? []) if (item.published && !item.suspended && !promotionTargetsMenu(item.published, catalog)) {
    item.suspended = true; item.revision++;
  }
}

export function offerPublicationImpact(state: OfferOrderingState, storeId: string, draftId: string, catalog: Pick<IndividualStore, "menu" | "products">) {
  const affected = (state.storeOffers?.[storeId]?.items ?? []).filter(item => item.published && !item.suspended && !promotionTargetsMenu(item.published, catalog));
  if (isMcpStoreWork(storeId) && affected.some(item => item.published?.audience === "monthly-award")) {
    throw new OrderingError("forbidden", "Completa la modifica del menu nel pannello.");
  }
  return { promotions: affected.map(item => ({ id: item.id, title: item.published!.title })),
    promotionRevision: offerHash([draftId, affected.map(item => [item.id, item.revision]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))]) };
}

/** Run in the canonical repository transaction, after intentional writes and before commit. */
export function reconcileOfferUsage(state: OfferOrderingState, previousOrderIds: ReadonlySet<string>): void {
  const groups = (state as OfferOrderingState & { groups?: Record<string, OfferUsageGroup> }).groups;
  for (const grant of Object.values(state.offerActivations ?? {})) {
    const order = grant.orderId ? state.orders[grant.orderId] : undefined;
    // Pending checkout holds the grant. Only a confirmed cancellation before submission
    // releases it; an uncertain provider response and a refund after submission do not.
    if (order?.status === "cancelled" && !order.submittedAt) delete grant.orderId;
    const group = grant.groupId ? groups?.[grant.groupId] : undefined;
    if (grant.promotion.audience !== "monthly-award" || grant.orderId || !group || group.status === "submitted" || group.frozen && !group.checkoutCompleted) continue;
    const stillInGroup = group.participants.some(person => person.lines.some(line => line.promotionActivationId === grant.id));
    const paymentHeld = group.payments?.some(payment => payment.participantId === grant.participantId && payment.status !== "failed" && payment.status !== "refunded");
    // Keep the award bound while the old contribution can still be spent.
    if (!stillInGroup && !paymentHeld) { delete grant.groupId; delete grant.participantId; }
  }
  for (const group of Object.values(groups ?? {})) {
    if (group.status === "cancelled") continue;
    const seen = new Set<string>();
    for (const person of group.participants) {
      const principals = [...(person.actorId ? [`actor:${person.actorId}`] : []), ...(person.capabilityHash ? [`guest:${person.capabilityHash}`] : [])];
      const reservedOrderId = group.orderId ?? Object.values(state.orders).find(order => order.settlement?.groupId === group.id && order.status !== "cancelled")?.id;
      validateOfferLines(state, group.storeId, person.lines, principals, group.id, reservedOrderId);
      for (const line of person.lines) {
        const grant = activationIn(state, group.storeId, line); if (!grant) continue;
        if (seen.has(grant.id)) throw new OrderingError("invalid_input", "Attivazione duplicata nel gruppo."); seen.add(grant.id);
        if (grant.participantId && grant.participantId !== person.id) throw new OrderingError("forbidden", "L’offerta appartiene a un altro partecipante.");
        grant.groupId = group.id; grant.participantId = person.id;
      }
    }
  }
  for (const order of Object.values(state.orders)) {
    if (order.simulatedCard || previousOrderIds.has(order.id)) continue;
    const seen = new Set<string>();
    for (const line of order.cart.lines) {
      const grant = activationIn(state, order.storeId, line); if (!grant) continue;
      if (seen.has(grant.id) || grant.orderId && grant.orderId !== order.id) throw new OrderingError("invalid_transition", "Attivazione già utilizzata."); seen.add(grant.id);
      grant.orderId = order.id;
    }
  }
}
