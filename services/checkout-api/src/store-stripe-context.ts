import type { IndividualCheckoutResult } from "@pizzaos/domain";
import type { OrderingState, ProviderPayment } from "./ordering-contract";
import { OrderingError } from "./ordering-error";

export function cardAvailability(state: OrderingState, storeId: string) {
  const accounts = state.__context?.stripeAccounts;
  if (!accounts) return undefined;
  const accountId = Object.hasOwn(accounts, storeId) ? accounts[storeId] : null;
  return accountId ? { available: true as const, accountId } : { available: false as const };
}

export function requireStoreCard(state: OrderingState, storeId: string): string | undefined {
  const availability = cardAvailability(state, storeId);
  if (!availability) return undefined;
  if (!availability.available) {
    throw new OrderingError("invalid_transition", "Il pagamento con carta è temporaneamente indisponibile per questa sede.");
  }
  return availability.accountId;
}

export function paymentConfirmation(
  payment: ProviderPayment, stripeAccount?: string
): Omit<IndividualCheckoutResult, "order"> {
  if (!payment.clientSecret) return {};
  return {
    clientSecret: payment.clientSecret,
    ...(stripeAccount ? { stripeAccount } : {}),
    ...(payment.authenticationRequired ? { authenticationRequired: true } : {})
  };
}
