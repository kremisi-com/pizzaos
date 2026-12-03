import { catalogStepRules, isCatalogAlternative, isCatalogBundle, materializeSandwich, productType, type IndividualIngredient, type IndividualProduct, type MealSelection, type MealStep, type MenuDraft, type MenuWorkspace } from "@pizzaos/domain";

type Invalid = (message: string) => never;
function isMenuRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
const types = new Set(["pizza", "sandwich", "product", "box", "meal"]);
const id = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= 200 && !["__proto__", "constructor", "prototype"].includes(value);
const only = (value: Record<string, unknown>, fields: string[]) => Object.keys(value).every(key => fields.includes(key));

export function validateMealSelections(value: unknown, invalid: Invalid): asserts value is MealSelection[] {
  if (!Array.isArray(value) || value.length > 100) invalid("Scelte della composizione non valide.");
  const seen = new Set<string>();
  for (const item of value) {
    if (!isMenuRecord(item) || !only(item, ["stepId", "productId", "removedIngredientIds", "notes", "quantity", "doughOptionId"])
      || !id(item.stepId) || !id(item.productId) || seen.has(JSON.stringify([item.stepId, item.productId]))
      || item.doughOptionId !== undefined && !id(item.doughOptionId)
      || item.quantity !== undefined && (typeof item.quantity !== "number" || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100)
      || !Array.isArray(item.removedIngredientIds) || item.removedIngredientIds.length > 100
      || item.removedIngredientIds.some(entry => !id(entry))
      || new Set(item.removedIngredientIds).size !== item.removedIngredientIds.length
      || typeof item.notes !== "string" || item.notes.length > 1000) invalid("Controlla prodotti, quantità e note della composizione.");
    seen.add(JSON.stringify([item.stepId, item.productId]));
  }
}

/** Check both supplied projections and source pizza identities before regenerating products. */
export function validateImmutableProductTypes(draft: MenuDraft, current: MenuWorkspace, invalid: Invalid): void {
  const previous = current.drafts.find(item => item.id === draft.id);
  const sources = previous ? [previous] : [current.published, ...current.drafts];
  const known = new Map<string, IndividualProduct>();
  for (const source of sources) for (const product of source.products) if (!known.has(product.id)) known.set(product.id, product);
  const knownPizzaIds = new Set(sources.flatMap(source => source.pizzaCatalog ? [...source.pizzaCatalog.tastes, ...source.pizzaCatalog.formulas].map(entry => entry.id) : []));
  const catalog = draft.pizzaCatalog;
  if (catalog !== undefined && (!isMenuRecord(catalog) || !Array.isArray(catalog.tastes) || !Array.isArray(catalog.formulas))) invalid("Catalogo pizza non valido.");
  const entries = catalog ? [...catalog.tastes, ...catalog.formulas] : [];
  if (entries.some(entry => !isMenuRecord(entry) || !id(entry.id))) invalid("Catalogo pizza non valido.");
  const pizzaIds = new Set(entries.map(entry => entry.id));
  for (const product of draft.products) {
    if (!isMenuRecord(product)) invalid("Prodotto del menu non valido.");
    if (product.productType !== undefined && !types.has(product.productType)
      || product.groups !== undefined && (!Array.isArray(product.groups) || product.groups.some(group => !isMenuRecord(group)))) invalid("Tipo o gruppi del prodotto non validi.");
    if (productType(product) !== "sandwich" && (product.sandwich !== undefined
      || Array.isArray(product.options) && product.options.some(option => isMenuRecord(option) && option.sandwich !== undefined))) {
      invalid("Le scelte pane appartengono soltanto ai panini.");
    }
    const original = known.get(product.id);
    if (original && productType(original) !== productType(product)) invalid("Il tipo del prodotto è definitivo. Crea un nuovo prodotto per usare un altro tipo.");
    if (knownPizzaIds.has(product.id) && productType(product) !== "pizza") invalid("Il tipo del prodotto è definitivo. Crea un nuovo prodotto per usare un altro tipo.");
    if (original && pizzaIds.has(product.id) && productType(original) !== "pizza") invalid("Il tipo del prodotto è definitivo. Crea una nuova pizza.");
  }
  for (const pizzaId of pizzaIds) {
    const original = known.get(pizzaId);
    if (original && productType(original) !== "pizza") invalid("Il tipo del prodotto è definitivo. Crea una nuova pizza.");
  }
  if (previous) {
    const present = new Set([...draft.products.map(product => product.id), ...pizzaIds]);
    for (const product of previous.products) if (!present.has(product.id) && draft.products.some(item => isMenuRecord(item.meal)
      && (Array.isArray(item.meal.steps) && item.meal.steps.some(step => isMenuRecord(step) && Array.isArray(step.alternatives)
        && step.alternatives.some(alternative => isMenuRecord(alternative) && alternative.productId === product.id))
        || Array.isArray(item.meal.included) && item.meal.included.some(included => isMenuRecord(included) && included.productId === product.id)))) {
      invalid("Rimuovi prima il prodotto dalle fasi del Menu e dai contenuti delle Box che lo utilizzano.");
    }
  }
}

export function normalizeProductTypes(draft: MenuDraft, inventory: readonly IndividualIngredient[]): MenuDraft {
  return { ...draft, products: draft.products.map(product => productType(product) === "sandwich"
    ? materializeSandwich(product, inventory, draft.sandwichBreadCatalog, draft.pizzaCatalog)
    : { ...product, productType: productType(product) }) };
}

export function validateProductType(product: IndividualProduct, products: readonly IndividualProduct[], invalid: Invalid, publishing: boolean): void {
  if (product.productType !== undefined && !types.has(product.productType)) invalid("Tipo prodotto non valido.");
  const type = productType(product);
  if (type !== "sandwich" && (product.sandwich !== undefined || product.options.some(option => option.sandwich !== undefined))) invalid("Le scelte pane appartengono soltanto ai panini.");
  if (type === "pizza" && !product.pizza) invalid("Una pizza deve appartenere al catalogo pizza.");
  if (type !== "pizza" && product.pizza) invalid("Il tipo prodotto non corrisponde alla sua configurazione.");
  if (!isCatalogBundle(product)) {
    if (product.meal !== undefined) invalid("La composizione di catalogo è disponibile soltanto per Menu e Box.");
    return;
  }
  if (product.meal === undefined) {
    if (!publishing) return;
    invalid(type === "box" ? "Riconfigura la Box dai prodotti del catalogo prima di pubblicare." : "Aggiungi almeno una fase al Menu prima di pubblicare.");
  }
  if (Object.keys(product.ingredients).length || product.options.length || product.groups?.length || product.extraOffer) invalid("Menu e Box contengono prodotti del catalogo: non aggiungere ricette o opzioni proprie.");
  if (!isMenuRecord(product.meal) || !only(product.meal, ["steps", "included"]) || !Array.isArray(product.meal.steps) || product.meal.steps.length > 30) invalid("Gruppi della composizione non validi.");
  if (product.meal.included !== undefined && !Array.isArray(product.meal.included)) invalid("Contenuto fisso della Box non valido.");
  const included = product.meal.included ?? [];
  if (!Array.isArray(included) || included.length > 100 || type !== "box" && included.length > 0) invalid("Contenuto fisso della Box non valido.");
  const fixed = new Set<string>();
  for (const item of included) {
    if (!isMenuRecord(item) || !only(item, ["productId"]) || !id(item.productId) || fixed.has(item.productId)) invalid("Controlla i prodotti sempre inclusi nella Box.");
    fixed.add(item.productId);
    const child = products.find(candidate => candidate.id === item.productId);
    if (publishing && (!child || child.id === product.id || !isCatalogAlternative(child))) invalid("La Box deve includere prodotti presenti nel menu: Pizza con ricetta, Panino o Prodotto.");
  }
  if (publishing && !product.meal.steps.length && !included.length) invalid(type === "box" ? "Aggiungi almeno un prodotto incluso o un gruppo alla Box prima di pubblicare." : "Aggiungi almeno una fase al Menu prima di pubblicare.");
  const seen = new Set<string>();
  let minimum = BigInt(product.priceCents);
  let maximum = BigInt(product.priceCents);
  for (const step of product.meal.steps) {
    if (!isMenuRecord(step) || !only(step, ["id", "name", "alternatives", "min", "max", "allowRepeat"]) || !id(step.id) || step.id.startsWith("included:") || seen.has(step.id)
      || typeof step.name !== "string" || step.name.length > 200 || publishing && !step.name.trim()
      || !Array.isArray(step.alternatives) || step.alternatives.length > 100) invalid("Controlla nome e alternative di ogni gruppo.");
    seen.add(step.id);
    const rules = catalogStepRules(product, step);
    if (step.min !== undefined && (typeof step.min !== "number" || !Number.isSafeInteger(step.min))
      || step.max !== undefined && (typeof step.max !== "number" || !Number.isSafeInteger(step.max))
      || step.allowRepeat !== undefined && typeof step.allowRepeat !== "boolean"
      || rules.min < 0 || rules.max < 1 || rules.min > rules.max || rules.max > 100
      || type === "meal" && (step.min !== undefined && step.min !== 1 || step.max !== undefined && step.max !== 1 || step.allowRepeat === true)) invalid(`«${step.name}»: controlla quantità e ripetizioni del gruppo.`);
    if (publishing && !step.alternatives.length) invalid(`«${step.name}»: scegli almeno un prodotto prima di pubblicare.`);
    if (publishing && !rules.allowRepeat && rules.max > step.alternatives.length) invalid(`«${step.name}»: le alternative non bastano per la quantità massima senza ripetizioni.`);
    const references = new Set<string>();
    for (const alternative of step.alternatives) {
      if (!isMenuRecord(alternative) || !only(alternative, ["productId", "priceCents"]) || !id(alternative.productId) || references.has(alternative.productId) || !Number.isSafeInteger(alternative.priceCents)) invalid("Alternative o variazioni prezzo del Menu non valide.");
      references.add(alternative.productId);
      const child = products.find(item => item.id === alternative.productId);
      if (publishing && (!child || child.id === product.id || !isCatalogAlternative(child))) invalid(`«${step.name}»: scegli Pizza con ricetta, Panino o Prodotto presenti nel menu.`);
    }
    if (step.alternatives.length) {
      const bounds = adjustmentBounds(step, rules);
      minimum += bounds.minimum;
      maximum += bounds.maximum;
    }
  }
  if (publishing && (minimum < 0n || maximum > BigInt(Number.MAX_SAFE_INTEGER))) invalid("Le variazioni della composizione producono un totale negativo o non valido.");
}

/** Evaluate every allowed cardinality; optional choices and repeats can change the extreme price. */
function adjustmentBounds(step: MealStep, rules: { min: number; max: number; allowRepeat: boolean }) {
  const prices = step.alternatives.map(item => item.priceCents).sort((left, right) => left - right);
  let minimum: bigint | undefined;
  let maximum: bigint | undefined;
  for (let count = rules.min; count <= rules.max; count += 1) {
    const low = rules.allowRepeat ? BigInt(count) * BigInt(prices[0]!) : prices.slice(0, count).reduce((total, cents) => total + BigInt(cents), 0n);
    const high = rules.allowRepeat ? BigInt(count) * BigInt(prices[prices.length - 1]!) : prices.slice(Math.max(0, prices.length - count)).reduce((total, cents) => total + BigInt(cents), 0n);
    minimum = minimum === undefined || low < minimum ? low : minimum;
    maximum = maximum === undefined || high > maximum ? high : maximum;
  }
  return { minimum: minimum ?? 0n, maximum: maximum ?? 0n };
}
