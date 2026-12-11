import type { OrderingPayments } from "../ordering-contract";
import type { MembershipProvider } from "../customer-memberships/contract";
import type { TipProvider } from "../delivery-tips/service";
import type { PlatformIntegrationService } from "./index";

/** Creation admission is durable; all reads, cancellation and refunds bypass suspension. */
export function guardOrderingPayments(provider: OrderingPayments, integrations: PlatformIntegrationService): OrderingPayments {
  return { ...provider, async create(input) {
    await integrations.admit("stripe", `order:${input.stripeAccount ?? "platform"}:${input.key}`);
    return provider.create(input);
  } };
}
export function guardMembershipProvider(provider: MembershipProvider, integrations: PlatformIntegrationService): MembershipProvider {
  return { ...provider, async create(input) {
    await integrations.admit("stripe", `membership:${input.customerId}:${input.storeId}:${input.requestId}`);
    return provider.create(input);
  } };
}
export function guardTipProvider(provider: TipProvider, integrations: PlatformIntegrationService): TipProvider {
  return { ...provider, async create(input) {
    await integrations.admit("stripe", `tip:${input.account}:${input.tipId}`);
    return provider.create(input);
  } };
}
