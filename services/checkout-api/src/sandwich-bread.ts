import { isQuantity } from "@pizzaos/domain";
import { materializeSandwich, productType, type IndividualIngredient, type MenuDraft, type SandwichBreadCatalog } from "@pizzaos/domain";
import { isMenuRecord } from "./menu-catalog";

type Invalid = (message: string) => never;
const only = (value: Record<string, unknown>, fields: string[]) => Object.keys(value).every(key => fields.includes(key));
const id = (value: unknown): value is string => typeof value === "string" && Boolean(value.trim()) && value.length <= 120 && !["__proto__", "constructor", "prototype"].includes(value);

/** Validate source bread configuration before discarding untrusted generated projections. */
export function prepareSandwichMenu(draft: MenuDraft, inventory: readonly IndividualIngredient[], invalid: Invalid, publishing = false): MenuDraft {
  for (const product of draft.products) {
    if (!isMenuRecord(product.ingredients) || !Array.isArray(product.options)) invalid("Ricetta o opzioni del prodotto non valide.");
    if (productType(product) !== "sandwich" && (product.sandwich !== undefined
      || Array.isArray(product.options) && product.options.some(option => isMenuRecord(option) && option.sandwich !== undefined))) {
      invalid("Le scelte pane appartengono soltanto ai panini.");
    }
  }
  const value = draft.sandwichBreadCatalog;
  if (value !== undefined) {
    if (!isMenuRecord(value) || !only(value, ["mode", "breads", "standardBreadId", "usesOven"])
      || value.usesOven !== undefined && typeof value.usesOven !== "boolean"
      || !["none", "dedicated", "pizza"].includes(value.mode) || !Array.isArray(value.breads) || value.breads.length > 100
      || value.standardBreadId !== undefined && value.standardBreadId !== "" && !id(value.standardBreadId)) invalid("Configurazione pane dei panini non valida.");
    const catalog: SandwichBreadCatalog = value;
    const seen = new Set<string>();
    for (const bread of catalog.breads) {
      if (!isMenuRecord(bread) || !only(bread, ["id", "name", "description", "priceCents", "available", "inventoryIngredientId", "dose"])
        || !id(bread.id) || seen.has(bread.id) || typeof bread.name !== "string" || bread.name.length > 200
        || typeof bread.description !== "string" || bread.description.length > 1000
        || !Number.isSafeInteger(bread.priceCents) || bread.priceCents < 0 || typeof bread.available !== "boolean"
        || bread.dose != null && (!isQuantity(bread.dose) || bread.dose <= 0)
        || typeof bread.inventoryIngredientId !== "string"
        || bread.inventoryIngredientId !== "" && !inventory.some(item => item.id === bread.inventoryIngredientId)) invalid("Controlla nome, prezzo e collegamento al Magazzino dei pani.");
      seen.add(bread.id);
      if (publishing && catalog.mode === "dedicated" && (!bread.name.trim() || !bread.inventoryIngredientId)) invalid("Completa nome e collegamento al Magazzino dei pani prima di pubblicare.");
    }
    if (catalog.standardBreadId && !seen.has(catalog.standardBreadId)) invalid("Scegli un pane standard presente nell’elenco.");
    if (publishing && catalog.mode === "dedicated" && (!catalog.breads.length || !catalog.standardBreadId)) invalid("Scegli il pane standard dei panini prima di pubblicare.");
    if (catalog.mode === "pizza") {
      const pizza = draft.pizzaCatalog;
      if (publishing && (!pizza || pizza.inventoryMode !== "dough-format" || !pizza.doughs.length
        || !pizza.doughs.some(item => item.id === pizza.defaults?.doughId)
        || !pizza.formats.some(item => item.id === pizza.defaults?.formatId)
        || pizza.doughs.some(item => !item.inventoryIngredientId))) invalid("Completa impasti e formato standard delle pizze prima di pubblicare i panini.");
    }
    if (catalog.mode !== "none") {
      const ids = new Set(catalog.mode === "dedicated" ? catalog.breads.map(item => item.inventoryIngredientId)
        : draft.pizzaCatalog?.doughs.map(item => item.inventoryIngredientId) ?? []);
      for (const product of draft.products.filter(item => productType(item) === "sandwich")) {
        if (Object.keys(product.ingredients).some(ingredientId => ids.has(ingredientId))) invalid(`«${product.name}»: rimuovi il pane dalla ricetta base prima di usare la scelta comune, per evitare un doppio consumo.`);
      }
    }
  }
  return { ...draft, products: draft.products.map(product => productType(product) === "sandwich"
    ? materializeSandwich(product, inventory, value, draft.pizzaCatalog) : product) };
}
