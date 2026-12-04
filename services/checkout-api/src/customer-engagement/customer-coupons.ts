import { createHash } from "node:crypto";
import type { CustomerCoupon, IndividualActor, PromotionCoupon } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import { readOrdering } from "../ordering-read";
import type { CustomerCouponGateway } from "./contract";

interface CouponState extends OrderingState { promotions?: { programs: Record<string, unknown>; coupons: Record<string, PromotionCoupon[]>; terms: Record<string, unknown>; movements: unknown[] }; }
export function createCustomerCouponGateway(options: { repository: OrderingRepository; superadminEmails: string[]; now?: () => Date }): CustomerCouponGateway {
  const now = options.now ?? (() => new Date());
  function operator(state: OrderingState, actor: IndividualActor, storeId: string) {
    if (!state.stores[storeId]) throw new OrderingError("not_found", "Sede non trovata.");
    if (!options.superadminEmails.some(email => email.toLowerCase() === actor.email.toLowerCase()) && !state.memberships.some(item => item.storeId === storeId && item.email.toLowerCase() === actor.email.toLowerCase())) throw new OrderingError("forbidden", "Non hai accesso a questa sede.");
  }
  return {
    async list(actor, storeId) {
      return readOrdering(options.repository, (state: CouponState) => {
        if (!state.stores[storeId]) throw new OrderingError("not_found", "Sede non trovata.");
        const values = state.promotions?.coupons[storeId] ?? [];
        return values.filter(coupon => coupon.customerIds?.includes(actor.id) || coupon.public && !coupon.customerIds?.length).map((coupon): CustomerCoupon => {
          const scope = state.__context?.benefitsByStore?.[storeId] ?? state.__context?.benefits;
          const usage = scope?.couponUsage[coupon.id];
          const orders = Object.values(state.orders).filter(order => order.storeId === storeId && order.status !== "cancelled" && order.quote.promotions?.coupons.some(item => item.id === coupon.id));
          const global = usage ? usage.reserved + usage.consumed : orders.length;
          const personal = usage ? usage.personalReserved + usage.personalConsumed : orders.filter(order => order.customerId === actor.id).length;
          return { id: coupon.id, code: coupon.code, kind: coupon.kind, value: coupon.value, startsAt: coupon.startsAt, endsAt: coupon.endsAt, minimumCents: coupon.minimumCents, productIds: [...coupon.productIds], personal: Boolean(coupon.customerIds?.includes(actor.id)), available: coupon.active && (!coupon.startsAt || Date.parse(coupon.startsAt) <= now().getTime()) && (!coupon.endsAt || Date.parse(coupon.endsAt) > now().getTime()) && (coupon.globalLimit === null || global < coupon.globalLimit) && (coupon.perCustomerLimit === null || personal < coupon.perCustomerLimit) };
        });
      }, { kind: "promotions", operation: "wallet", storeId, customerId: actor.id, actorId: actor.id, actorEmail: actor.email, at: now().toISOString() });
    },
    async assign(actor, storeId, couponId, customerId, requestId, window) {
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
      }, { kind: "promotions", operation: "save-coupon", storeId, couponId, actorId: actor.id, actorEmail: actor.email, at: now().toISOString() });
    }
  };
}
