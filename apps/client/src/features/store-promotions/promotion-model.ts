import type { IndividualStore, PurchasableStorePromotion, StorePromotionOffer } from "@pizzaos/domain";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
export const promotionMoney = (cents: number) => euro.format(cents / 100);
export function promotionBoundaryDelay(nextChangeAt: string, serverNow?: string): number {
  const remaining = Date.parse(nextChangeAt) - (serverNow ? Date.parse(serverNow) : Date.now());
  return Math.min(2147483647, Math.max(50, remaining + 50));
}
export function promotionOfferLabel(offer: StorePromotionOffer) {
  return offer.kind === "price" ? `${promotionMoney(offer.value)} · extra e supplementi esclusi`
    : offer.kind === "percent" ? `−${new Intl.NumberFormat("it-IT").format(offer.value / 100)}% sul prezzo base`
      : `−${promotionMoney(offer.value)} sul prezzo base`;
}

/** Display-only preview using the server's frozen catalog. Checkout always revalidates the activation. */
export function promotionPreviewCatalog(catalog: IndividualStore, promotion: PurchasableStorePromotion): IndividualStore {
  return { ...catalog, products: catalog.products.map(product => product.id === promotion.productId ? { ...product, standaloneAvailable: true } : product) };
}

/** Apply only after resolving the original composition: cheaper alternatives must remain valid. */
export function promotionUnitPrice(catalog: IndividualStore, promotion: PurchasableStorePromotion, originalUnitCents: number): number {
  const base = catalog.products.find(product => product.id === promotion.productId)?.priceCents ?? 0;
  const offer = promotion.offer;
  const discount = offer.kind === "price" ? Math.max(0, base - offer.value)
    : offer.kind === "percent" ? Math.floor(base * offer.value / 10000) : Math.min(base, offer.value);
  return Math.max(0, originalUnitCents - discount);
}
