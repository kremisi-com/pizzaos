import type { RestaurantBillingCard, RestaurantBillingStatus, RestaurantConnectStatus } from "@pizzaos/domain";

export const billingLabels: Record<RestaurantBillingStatus, string> = {
  pending: "Pagamento in attesa", active: "Attivo", grace: "Rinnovo non riuscito", suspended: "Sospeso",
  ending: "Disdetta programmata", ended: "Terminato"
};
export const stripeLabels: Record<RestaurantConnectStatus, string> = {
  not_connected: "Da collegare", action_required: "Dati richiesti", verifying: "In verifica", ready: "Attivo", restricted: "Con restrizioni"
};
export const invoiceStatuses: Record<string, string> = {
  draft: "Bozza", open: "Da pagare", paid: "Pagata", void: "Annullata", uncollectible: "Inesigibile", incomplete: "In attesa"
};

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("it-IT", { dateStyle: "medium", timeZone: "Europe/Rome" });
export function formatMoney(cents: number) { return euro.format(cents / 100); }
export function formatDate(value: string) { return date.format(new Date(value)); }
export function describeBillingCard(card: RestaurantBillingCard) {
  return `${card.brand.toUpperCase()} •••• ${card.last4} · ${String(card.expMonth).padStart(2, "0")}/${card.expYear}`;
}
export function errorMessage(failure: unknown) {
  return failure instanceof Error ? failure.message : "Operazione non riuscita. Riprova.";
}
export function openStripePage(value: string) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Indirizzo Stripe non valido.");
  window.location.assign(url.href);
}
