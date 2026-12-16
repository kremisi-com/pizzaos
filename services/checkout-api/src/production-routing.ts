import { productType, sandwichUsesOven, type IndividualStore, type OperationalSettings } from "@pizzaos/domain";

export function departmentFor(store: IndividualStore, settings: OperationalSettings, id: string, snapshot?:boolean) {
  const explicit = settings.products[id];
  if (explicit) return explicit;
  const matches = new Set(
    store.menu?.sections.filter((s) => s.productIds.includes(id)).flatMap((s) => settings.categories[s.id] ?? []),
  );
  if (matches.size === 1) return [...matches][0];
  const product = store.products.find((p) => p.id === id);
  const type = product && productType(product);
  const oven = settings.departments.find((d) => d.oven);
  if (oven && (snapshot??(type === "pizza" || (type === "sandwich" && sandwichUsesOven(store.menu?.sandwichBreadCatalog)))))
    return oven.id;
  return settings.defaultDepartmentId;
}
