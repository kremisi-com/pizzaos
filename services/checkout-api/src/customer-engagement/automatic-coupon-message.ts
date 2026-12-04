import type { CustomerCoupon } from "@pizzaos/domain";
export function automaticCouponMessage(coupon: CustomerCoupon, timeZone = "Europe/Rome"): string {
  const money = (cents: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" }).format(cents / 100);
  const benefit = coupon.kind === "percent" ? `${coupon.value / 100}%` : money(coupon.value);
  return `Il tuo sconto è già disponibile, indipendentemente da una recensione: ${benefit}. Codice: ${coupon.code}. Un utilizzo personale.${coupon.endsAt ? ` Scadenza: ${new Date(coupon.endsAt).toLocaleString("it-IT", { timeZone })}.` : ""}${coupon.minimumCents ? ` Ordine minimo: ${money(coupon.minimumCents)}.` : ""}${coupon.productIds.length ? " Valido sui prodotti ammessi indicati nel coupon nel tuo profilo." : " Valido sui prodotti, consegna esclusa."}`;
}
