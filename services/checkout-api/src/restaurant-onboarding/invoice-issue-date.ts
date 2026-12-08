import type Stripe from "stripe";

export function invoiceIssuedAt(invoice: Stripe.Invoice): string | null {
  if (invoice.status === "draft") return null;
  const timestamp = invoice.effective_at ?? invoice.status_transitions.finalized_at;
  return timestamp == null ? null : new Date(timestamp * 1000).toISOString();
}
