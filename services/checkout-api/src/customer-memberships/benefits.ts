import { createHash } from "node:crypto";
import type { CustomerMembership, IndividualOrder, IndividualQuote } from "@pizzaos/domain";
import type { OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import type { MembershipOrderingState, StoredCustomerMembership } from "./contract";

export function customerMembershipKey(customerId: string, storeId: string): string {
  return createHash("sha256").update(JSON.stringify([customerId, storeId])).digest("hex");
}
export function membershipUsage(member: StoredCustomerMembership) {
  const entries = Object.values(member.uses).filter(use => use.period === member.startsAt);
  return { usedOrders: entries.filter(use => use.status === "spent").length, heldOrders: entries.filter(use => use.status === "reserved").length };
}
export function membershipView(member: StoredCustomerMembership, now: Date): CustomerMembership {
  const status = member.status === "active" && member.endsAt && Date.parse(member.endsAt) <= now.getTime() ? member.plan.recurring && !member.cancelAtPeriodEnd ? "past_due" : "expired" : member.status;
  return { id: member.id, plan: structuredClone(member.plan), status, startsAt: member.startsAt, endsAt: member.endsAt,
    cancelAtPeriodEnd: member.cancelAtPeriodEnd,
    ...(member.refundRequestId && status !== "refunded" && !member.refundFailed ? { refundPending: true } : {}),
    ...(member.refundFailed && status !== "refunded" ? { refundFailed: true } : {}), ...membershipUsage(member) };
}
/** Price membership before all other benefits. Never mutates or reserves an entitlement. */
export function customerMembershipBenefit(state: OrderingState, storeId: string, customerId: string | undefined, quote: IndividualQuote, now: Date) {
  if (!customerId) return null;
  const member = (state as MembershipOrderingState).customerMemberships?.[customerMembershipKey(customerId, storeId)];
  if (!member || membershipView(member, now).status !== "active" || !member.startsAt || !member.endsAt || Date.parse(member.startsAt) > now.getTime()) return null;
  const usage = membershipUsage(member);
  if (member.plan.orderLimit !== null && usage.usedOrders + usage.heldOrders >= member.plan.orderLimit) return null;
  const indexes = quote.lines.flatMap((line, index) => !member.plan.productIds.length || member.plan.productIds.includes(line.productId) ? [index] : []);
  const eligible = indexes.reduce((sum, index) => sum + quote.lines[index].unitCents * quote.lines[index].quantity, 0);
  const discountCents = member.plan.kind === "fixed" ? Math.min(eligible, member.plan.value) : Number(BigInt(eligible) * BigInt(member.plan.value) / 10000n);
  if (discountCents <= 0) return null;
  return { id: member.id, name: member.plan.name, period: member.startsAt, discountCents, indexes };
}
/** Runs in the same authoritative transaction that creates/changes the order. */
export function recordCustomerMembershipUses(state: OrderingState, previous: Map<string, IndividualOrder>): void {
  const ledger = (state as MembershipOrderingState).customerMemberships;
  for (const order of Object.values(state.orders)) {
    const benefit = order.quote.promotions?.membership;
    if (!benefit || order.simulatedCard) continue;
    const member = ledger?.[customerMembershipKey(order.customerId, order.storeId)];
    if (!member || member.id !== benefit.id) {
      // Old completed orders remain immutable even after the customer buys another plan.
      if (previous.has(order.id)) continue;
      throw new OrderingError("revision_conflict", "L'abbonamento è cambiato. Aggiorna il preventivo.");
    }
    const old = member.uses[order.id];
    if (!old && !previous.has(order.id) && member.plan.orderLimit !== null) {
      const current = membershipUsage(member);
      if (benefit.period !== member.startsAt || current.usedOrders + current.heldOrders >= member.plan.orderLimit) throw new OrderingError("revision_conflict", "Gli utilizzi del piano sono cambiati. Aggiorna il preventivo.");
    }
    member.uses[order.id] = { period: benefit.period, status: order.status === "cancelled" ? "released" : order.status === "pending_payment" ? "reserved" : "spent" };
  }
}
