import { withProductDoses } from "./product-dose";
import { materializeSandwich, productType, syncPizzaInventory, type IndividualProduct, type IndividualStore } from "@pizzaos/domain";

/** Apply current inventory to the published composition, without changing order snapshots. */
export function inventoryExtraProducts(store: IndividualStore): IndividualProduct[] {
  const configured = store.ingredients.filter(item => item.extra?.enabled && item.extra.priceCents !== null);
  const products = store.menu?.pizzaCatalog ? syncPizzaInventory({ ...store.menu, products: store.products }, configured).products : store.products;
  return withProductDoses(store, products.map(product => productType(product) === "sandwich"
    ? materializeSandwich(product, store.ingredients.map(item => ({ ...item, extra: item.extra && { ...item.extra,
      enabled: item.extra.enabled && item.extra.priceCents !== null } })), store.menu?.sandwichBreadCatalog, store.menu?.pizzaCatalog)
    : { ...product, productType: productType(product) }));
}
