import type { CustomerMembershipService } from "./contract";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
/** Call only after the runtime has verified Stripe's signature on the original bytes. */
export async function reconcileCustomerMembershipWebhook(service: CustomerMembershipService, event: unknown): Promise<boolean> {
  const envelope = object(event);
  const source = object(object(envelope.data).object);
  const metadata = object(source.metadata);
  const inherited = object(object(source.subscription_details).metadata);
  const values = metadata.pizzaosKind === "customer-membership" ? metadata : inherited;
  if (values.pizzaosKind !== "customer-membership" || typeof values.customerId !== "string" || typeof values.storeId !== "string") return false;
  const result = await service.reconcileJob(values.customerId, values.storeId, {
    account: typeof envelope.account === "string" ? envelope.account : undefined,
    membershipId: typeof values.membershipId === "string" ? values.membershipId : undefined
  });
  if (result.status === "blocked") throw new Error("Aggiornamento del piano non completato.");
  return true;
}
