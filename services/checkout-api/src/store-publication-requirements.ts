import type { IndividualStore, RestaurantPublicationBlocker } from "@pizzaos/domain";

export function missingStoreRequirements(store: IndividualStore): RestaurantPublicationBlocker[] {
  const blockers: RestaurantPublicationBlocker[] = [];
  const visibleProducts = new Set(store.menu?.sections.filter(section => !section.hidden).flatMap(section => section.productIds));
  if (!store.address) blockers.push("address");
  if (!store.products.some(product => product.available && visibleProducts.has(product.id))) blockers.push("menu");
  return blockers;
}
