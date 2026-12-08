/** Stripe resource IDs are opaque and only resolvable in the creating account. */
export function stripeReference(id: string, account?: string): string {
  return account ? `${account}:${id}` : id;
}

export function splitStripeReference(reference: string): { id: string; account?: string } {
  const separator = reference.indexOf(":");
  if (separator > 0 && /^acct_[A-Za-z0-9]+$/.test(reference.slice(0, separator))) {
    return { id: reference.slice(separator + 1), account: reference.slice(0, separator) };
  }
  return { id: reference };
}
