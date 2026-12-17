import { compatibleUnits, convertQuantity, type IndividualIngredient, type MeasureUnit, type MenuDraft } from "@pizzaos/domain";

export function changeInventoryUnit(item: IndividualIngredient, from: MeasureUnit, to: MeasureUnit, menus: MenuDraft[], invalid: (message: string) => never) {
  function convert(value: number | null) {
    if (value === null || !compatibleUnits(from, to)) return value;
    return convertQuantity(value, from, to) ?? invalid("Conversione non rappresentabile con tre decimali.");
  }
  function recipe(values: Record<string, number | null>) {
    if (Object.hasOwn(values, item.id)) values[item.id] = convert(values[item.id]);
  }
  function format(component: { doughQuantity?: number | null; doughQuantities?: Record<string, number | null> }) {
    if (component.doughQuantity === undefined && !component.doughQuantities) return;
    const doses = component.doughQuantities = { ...component.doughQuantities };
    doses[item.id] = convert(Object.hasOwn(doses, item.id) ? doses[item.id] : component.doughQuantity ?? null);
  }
  item.stock = convert(item.stock);
  if (item.extra) item.extra.dose = convert(item.extra.dose);
  for (const menu of menus) {
    for (const bread of menu.sandwichBreadCatalog?.breads ?? []) {
      if (bread.inventoryIngredientId === item.id) bread.dose = convert(bread.dose === undefined ? 1 : bread.dose);
    }
    const catalog = menu.pizzaCatalog;
    if (catalog) {
      for (const taste of catalog.tastes) for (const option of taste.customizations?.options ?? []) recipe(option.ingredients);
      for (const component of [...catalog.doughs, ...catalog.bases, ...catalog.toppings, ...catalog.formats]) recipe(component.ingredients);
      if (catalog.doughs.some(dough => dough.inventoryIngredientId === item.id)) catalog.formats.forEach(format);
    }
    for (const product of menu.products) {
      recipe(product.ingredients);
      for (const source of product.pizzaRecipeSources ?? []) recipe(source.ingredients);
      const usesDough = product.options.some(option => option.pizza?.kind === "dough" && Object.hasOwn(option.ingredients, item.id));
      for (const option of product.options) {
        if (option.pizza?.kind !== "dough" || product.pizza?.inventoryMode !== "dough-format") recipe(option.ingredients);
        if (usesDough && option.pizza?.kind === "format") format(option.pizza);
      }
    }
  }
}
