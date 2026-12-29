import { createHash } from "node:crypto";
import type { CustomerCoupon, IndividualActor, PromotionCoupon } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import { readOrdering } from "../ordering-read";
import type { CustomerCouponGateway } from "./contract";
import { withinProfilingPeriod } from "./marketing-calendar";

interface CouponState extends OrderingState {
  analytics?: { entries: Record<string, { status: "completed" | "cancelled"; occurredAt: string }> };
  promotions?: { programs: Record<string, unknown>; coupons: Record<string, PromotionCoupon[]>; terms: Record<string, unknown>; movements: unknown[] };
}
function completed(state: CouponState, storeId: string, at: Date) {
  const found = new Map<string, { customerId: string; orderId: string; completedAt: string }>();
  for (const order of Object.values(state.orders)) {
    if (order.operator || order.simulatedCard) continue;
    const entry = state.analytics?.entries[order.id];
    if (order.storeId !== storeId || order.status !== "completed" || entry?.status !== "completed" || !withinProfilingPeriod(entry.occurredAt, at)) continue;
    const current = found.get(order.customerId);
    if (!current || entry.occurredAt > current.completedAt || entry.occurredAt === current.completedAt && order.id > current.orderId) found.set(order.customerId, { customerId: order.customerId, orderId: order.id, completedAt: entry.occurredAt });
  }
  return [...found.values()];
}
function personal(coupon: PromotionCoupon): CustomerCoupon {
  return { id: coupon.id, code: coupon.code, kind: coupon.kind, value: coupon.value, startsAt: coupon.startsAt, endsAt: coupon.endsAt, minimumCents: coupon.minimumCents, productIds: [...coupon.productIds], personal: true, available: coupon.active };
}

export function automaticCouponIn(state: CouponState, input: {
  storeId: string; couponId: string; customerId: string; requestId: string; startsAt: string; endsAt: string;
  expectedLastCompletedOrderId?: string;
}): CustomerCoupon | null {
  const { storeId, couponId, customerId, requestId, startsAt, endsAt } = input;
  const digest = createHash("sha256").update(JSON.stringify([storeId, customerId, requestId])).digest("hex");
  const id = `automatic-${digest}`;
  const list = state.promotions?.coupons[storeId] ?? [];
  const existing = list.find(coupon => coupon.id === id);
  if (existing) return personal(existing);
  if (input.expectedLastCompletedOrderId && completed(state, storeId, new Date(startsAt)).find(row => row.customerId === customerId)?.orderId !== input.expectedLastCompletedOrderId) {
    throw new OrderingError("revision_conflict", "Il cliente ha completato un nuovo ordine.");
  }
  const template = list.find(coupon => coupon.id === couponId);
  const instant = Date.parse(startsAt);
  if (!template || !template.active || template.customerIds?.length || template.startsAt && Date.parse(template.startsAt) > instant || template.endsAt && Date.parse(template.endsAt) <= instant) return null;
  const clone: PromotionCoupon = { ...structuredClone(template), id, code: `${template.code.slice(0, 25)}_${digest.slice(0, 16).toUpperCase()}`,
    public: false, customerIds: [customerId], revision: 0, globalLimit: 1, perCustomerLimit: 1, startsAt, endsAt };
  if (!state.promotions) throw new OrderingError("service_unavailable", "Promozioni temporaneamente non disponibili.");
  state.promotions.coupons[storeId] = [...list, clone];
  return personal(clone);
}
export function createCustomerCouponGateway(options: { repository: OrderingRepository; superadminEmails: string[]; now?: () => Date }): CustomerCouponGateway {
  const now = options.now ?? (() => new Date());
  function operator(state: OrderingState, actor: IndividualActor, storeId: string) {
    if (!state.stores[storeId]) throw new OrderingError("not_found", "Sede non trovata.");
    if (!options.superadminEmails.some(email => email.toLowerCase() === actor.email.toLowerCase()) && !state.memberships.some(item => item.storeId === storeId && item.email.toLowerCase() === actor.email.toLowerCase())) throw new OrderingError("forbidden", "Non hai accesso a questa sede.");
  }
  return {
    async lastCompleted(storeId) {
      const instant = now();
      return readOrdering(options.repository, state => completed(state as CouponState, storeId, instant), { kind: "promotions", operation: "completions", storeId, at: instant.toISOString() });
    },
    async assignAutomatic(input) {
      const { storeId, couponId, customerId, requestId, validityDays } = input;
      if (!Number.isSafeInteger(validityDays) || validityDays <= 0 || !Number.isFinite(new Date(now().getTime() + validityDays * 86400000).getTime())) throw new OrderingError("invalid_input", "Durata coupon non valida.");
      return options.repository.transact((state: CouponState) => {
        if (!state.stores[storeId]) throw new OrderingError("not_found", "Sede non trovata.");
        const instant = now();
        return automaticCouponIn(state, { storeId, couponId, customerId, requestId, startsAt: instant.toISOString(),
          endsAt: new Date(instant.getTime() + validityDays * 86400000).toISOString(), expectedLastCompletedOrderId: input.expectedLastCompletedOrderId });
      }, { kind: "promotions", operation: "automatic-coupon", storeId, customerId, couponId, marketingChannel: input.channel, profiling: !!input.expectedLastCompletedOrderId, at: now().toISOString() });
    },
    async list(actor, storeId) {
      return readOrdering(options.repository, (state: CouponState) => {
        if (!state.stores[storeId]) throw new OrderingError("not_found", "Sede non trovata.");
        const values = state.promotions?.coupons[storeId] ?? [];
        return values.filter(coupon => coupon.customerIds?.includes(actor.id) || coupon.public && !coupon.customerIds?.length).map((coupon): CustomerCoupon => {
          const scope = state.__context?.benefitsByStore?.[storeId] ?? state.__context?.benefits;
          const usage = scope?.couponUsage[coupon.id];
          const orders = Object.values(state.orders).filter(order => !order.simulatedCard && order.storeId === storeId && order.status !== "cancelled" && order.quote.promotions?.coupons.some(item => item.id === coupon.id));
          const global = usage ? usage.reserved + usage.consumed : orders.length;
          const personal = usage ? usage.personalReserved + usage.personalConsumed : orders.filter(order => order.customerId === actor.id).length;
          return { id: coupon.id, code: coupon.code, kind: coupon.kind, value: coupon.value, startsAt: coupon.startsAt, endsAt: coupon.endsAt, minimumCents: coupon.minimumCents, productIds: [...coupon.productIds], personal: Boolean(coupon.customerIds?.includes(actor.id)), available: !(scope?.erasurePending && coupon.customerIds?.includes(actor.id)) && coupon.active && (!coupon.startsAt || Date.parse(coupon.startsAt) <= now().getTime()) && (!coupon.endsAt || Date.parse(coupon.endsAt) > now().getTime()) && (coupon.globalLimit === null || global < coupon.globalLimit) && (coupon.perCustomerLimit === null || personal < coupon.perCustomerLimit) };
        });
      }, { kind: "promotions", operation: "wallet", storeId, customerId: actor.id, actorId: actor.id, actorEmail: actor.email, at: now().toISOString() });
    },
    async assign(actor, storeId, couponId, customerId, requestId, window, birthday) {
      const digest = createHash("sha256").update(JSON.stringify([storeId, customerId, requestId])).digest("hex"); const id = `assigned-${digest}`;
      await options.repository.transact((state: CouponState) => {
        operator(state, actor, storeId);
        const list = state.promotions?.coupons[storeId] ?? [];
        const current = list.find(coupon => coupon.id === id); if (current) return;
        const template = list.find(coupon => coupon.id === couponId);
        if (!template || !template.active) throw new OrderingError("coupon_unavailable", "Il coupon non è disponibile.");
        const clone: PromotionCoupon = { ...structuredClone(template), id, code: `${template.code.slice(0, 25)}_${digest.slice(0, 16).toUpperCase()}`, public: false, customerIds: [customerId], revision: 0, ...(window ?? {}) };
        if (!state.promotions) throw new OrderingError("service_unavailable", "Promozioni temporaneamente non disponibili.");
        state.promotions.coupons[storeId] = [...list, clone];
      }, { kind: "promotions", operation: "save-coupon", storeId, couponId, ...(birthday ? { birthday, customerId } : {}), actorId: actor.id, actorEmail: actor.email, at: now().toISOString() });
    }
  };
}
