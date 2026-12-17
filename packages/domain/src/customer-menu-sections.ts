import type { IndividualStore } from "./individual-ordering";
import type { OrderingMenuSection } from "./menu-ordering";

/** Customer grid shared by ordering and the validation of menu telemetry. */
export function customerMenuSections(store: Pick<IndividualStore, "menu" | "products">): OrderingMenuSection[] {
  const products = new Map(store.products.map(product => [product.id, product]));
  const source = store.menu?.sections ?? [{ id: "prodotti", name: "Prodotti", productIds: [...products.keys()] }];
  const sections: OrderingMenuSection[] = [];
  const formulas = new Set<string>();
  for (const section of source) {
    if (section.hidden) continue;
    const productIds = section.productIds.filter(id => {
      const product = products.get(id);
      if (!product || product.standaloneAvailable === false) return false;
      if (product.pizza?.kind !== "formula") return true;
      formulas.add(id);
      return false;
    });
    if (productIds.length) sections.push({ ...section, productIds });
  }
  if (formulas.size) {
    let id = "pizza-custom";
    for (let suffix = 2; source.some(section => !section.hidden && section.id === id); suffix++) {
      id = `pizza-custom-${suffix}`;
    }
    sections.unshift({ id, name: "Pizza custom", productIds: [...formulas] });
  }
  return sections;
}
