import { inventoryFormats, type DoughDose, compatibleUnits, convertQuantity, type IndividualIngredient, type InventoryMutation, type MeasureUnit, type MenuDraft } from "@pizzaos/domain";

/** Expected values were checked and targets assigned in applyInventoryMutation. */
export function applyUnitChange(item: IndividualIngredient, update: InventoryMutation["updates"][number], menus: MenuDraft[], invalid: (message: string) => never) {
  const { unit, stock, productDose, extra } = update.changes;
  if (!unit) return;
  if (extra) invalid("Salva il cambio di unità separatamente.");
  if (productDose || stock) {
    if (!productDose || productDose.value === null || !stock || !update.expectedName || update.expectedUnit !== unit.expected
      || unit.value === unit.expected || Object.keys(update.changes).length !== 3) invalid("Verifica unità, scorta e quantità.");
    const before = stock.expected;
    if (before === null || before === 0) {
      if (stock.value !== before) invalid("Mantieni la scorta già indicata.");
    } else if (compatibleUnits(unit.expected, unit.value)) {
      if (stock.value !== convertQuantity(before, unit.expected, unit.value)) invalid("Conversione non rappresentabile con tre decimali.");
    } else if (stock.value === null) invalid("Inserisci la scorta nella nuova unità.");
  }
  const required = productDose && !compatibleUnits(unit.expected, unit.value) ? inventoryFormats(menus, item.id) : [];
  const formats = update.formats ?? [];
  if (formats.length !== required.length || required.some(row => !formats.some(entry =>
    entry.menuId === row.menuId && entry.formatId === row.formatId && entry.expected === row.expected))) {
    invalid("Verifica le quantità degli impasti per formato.");
  }
  changeInventoryUnit(item, unit.expected, unit.value, menus, invalid, Boolean(productDose), formats);
}

export function changeInventoryUnit(item: IndividualIngredient, from: MeasureUnit, to: MeasureUnit, menus: MenuDraft[], invalid: (message: string) => never, reviewed = false, formats: DoughDose[] = []) {
  function convert(value: number | null) {
    if (value === null || !compatibleUnits(from, to)) return value;
    return convertQuantity(value, from, to) ?? invalid("Conversione non rappresentabile con tre decimali.");
  }
  function recipe(values: Record<string, number | null>) {
    if (Object.hasOwn(values, item.id)) values[item.id] = item.productDose === undefined ? convert(values[item.id]) : item.productDose;
  }
  function dough(menu: MenuDraft, formatId: string | undefined, value: number | null) {
    if (!reviewed || compatibleUnits(from, to) || value === null) return convert(value);
    return formats.find(entry => entry.menuId === menu.id && entry.formatId === formatId)?.value
      ?? invalid("Verifica le quantità degli impasti per formato.");
  }
  function format(menu: MenuDraft, id: string, component: { doughQuantity?: number | null; doughQuantities?: Record<string, number | null> }) {
    if (component.doughQuantity === undefined && !component.doughQuantities) return;
    const doses = component.doughQuantities = { ...component.doughQuantities };
    doses[item.id] = dough(menu, id, Object.hasOwn(doses, item.id) ? doses[item.id] : component.doughQuantity ?? null);
  }
  if (!reviewed) {
    item.stock = convert(item.stock);
    if (item.productDose !== undefined) item.productDose = convert(item.productDose);
  }
  if (item.extra) item.extra.dose = item.productDose === undefined ? convert(item.extra.dose) : item.productDose;
  for (const menu of menus) {
    for (const bread of menu.sandwichBreadCatalog?.breads ?? []) {
      if (bread.inventoryIngredientId === item.id) bread.dose = item.productDose === undefined ? convert(bread.dose === undefined ? 1 : bread.dose) : item.productDose;
    }
    const catalog = menu.pizzaCatalog;
    if (catalog) {
      for (const taste of catalog.tastes) for (const option of taste.customizations?.options ?? []) recipe(option.ingredients);
      for (const component of [...catalog.doughs, ...catalog.bases, ...catalog.toppings, ...catalog.formats]) recipe(component.ingredients);
      const linked = catalog.doughs.some(dough => dough.inventoryIngredientId === item.id);
      for (const entry of catalog.formats) {
        if (linked || Object.hasOwn(entry.doughQuantities ?? {}, item.id)) format(menu, entry.id, entry);
      }
    }
    for (const product of menu.products) {
      recipe(product.ingredients);
      for (const source of product.pizzaRecipeSources ?? []) recipe(source.ingredients);
      const usesDough = product.options.some(option => option.pizza?.kind === "dough" && Object.hasOwn(option.ingredients, item.id));
      for (const option of product.options) {
        if (option.sandwich && menu.sandwichBreadCatalog?.mode === "pizza") {
          if (Object.hasOwn(option.ingredients, item.id)) option.ingredients[item.id] = dough(menu, catalog?.defaults?.formatId, option.ingredients[item.id]);
        } else if (option.pizza?.kind !== "dough" || product.pizza?.inventoryMode !== "dough-format") recipe(option.ingredients);
        if (option.pizza?.kind === "format" && (usesDough || Object.hasOwn(option.pizza.doughQuantities ?? {}, item.id))) format(menu, option.pizza.sourceId, option.pizza);
      }
    }
  }
}
