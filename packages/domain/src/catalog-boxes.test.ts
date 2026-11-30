import { describe, expect, it } from "vitest";
import { catalogStepRules, isCatalogAlternative, isCatalogBundle, resolveMealComposition, type IndividualProduct, type MealSelection } from "@pizzaos/domain";

function product(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", available: true, priceCents: 9900, allergens: [], ingredients: {}, options: [], productType: "product", ...changes };
}
const children = [
  product("chiara", { ingredients: { chiara: 1, etichetta: null }, allergens: ["Glutine"], foodIngredients: [{ id: "chiara", name: "Chiara", food: { contains: ["Glutine"], mayContain: [] } }] }),
  product("ambrata", { ingredients: { ambrata: 1, etichetta: 2 } }),
  product("apribottiglie", { ingredients: { apribottiglie: 1 } }),
  product("panino", { productType: "sandwich", ingredients: { pane: 1, formaggio: 2 } })
];
function box(): IndividualProduct {
  return product("box", { productType: "box", priceCents: 1000, meal: {
    included: [{ productId: "apribottiglie" }], steps: [{ id: "birre", name: "Birre", min: 3, max: 3, allowRepeat: true,
      alternatives: [{ productId: "chiara", priceCents: 50 }, { productId: "ambrata", priceCents: 0 }] }]
  } });
}
function pick(productId: string, quantity = 1, stepId = "birre"): MealSelection {
  return { productId, quantity, stepId, removedIngredientIds: [], notes: "" };
}
const valid = [pick("chiara", 2), pick("ambrata")];

describe("Box da catalogo: contratto dominio", () => {
  it("moltiplica variazioni e ricette, conserva null e fotografa il contenuto fisso", () => {
    const input = { box: box(), selections: valid, children }; const before = structuredClone(input);
    const result = resolveMealComposition(input.box, input.selections, input.children);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1100);
    expect(result.recipe).toEqual({ chiara: 2, ambrata: 1, etichetta: null, apribottiglie: 1 });
    expect(result.composition.contains).toContain("Glutine");
    expect(result.composition.mealSteps).toEqual(expect.arrayContaining([
      expect.objectContaining({ stepId: "birre", productId: "chiara", quantity: 2, priceCents: 50 }),
      expect.objectContaining({ stepId: "included:apribottiglie", name: "Sempre incluso nella box", productId: "apribottiglie", quantity: 1, priceCents: 0 })
    ]));
    expect(input).toEqual(before);
  });
  it.each([0, -1, 1.5, 101, Number.NaN, Number.POSITIVE_INFINITY])("rifiuta quantità %s", quantity => {
    expect(resolveMealComposition(box(), [pick("chiara", quantity), pick("ambrata")], children).valid).toBe(false);
  });
  it.each([
    [pick("chiara", 2)], [pick("chiara", 2), pick("chiara")],
    [pick("chiara", 2), pick("ambrata", 1, "inesistente")], [pick("chiara", 2), pick("estranea")]
  ])("rifiuta conteggio incompleto, duplicati e riferimenti estranei: %j", (...selections) => {
    expect(resolveMealComposition(box(), selections, children).valid).toBe(false);
  });
  it("ripetizioni disabilitate e Menu continuano a consentire una sola unità per alternativa", () => {
    const parent = box(); parent.meal!.steps[0].allowRepeat = false;
    expect(resolveMealComposition(parent, valid, children).valid).toBe(false);
    parent.productType = "meal";
    expect(resolveMealComposition(parent, valid, children).valid).toBe(false);
  });
  it("un gruppo facoltativo vuoto resta valido mentre un incluso indisponibile blocca la Box", () => {
    const parent = box(); parent.meal!.steps = [{ id: "opzionale", name: "Opzionale", min: 0, max: 2, allowRepeat: true, alternatives: [] }];
    expect(resolveMealComposition(parent, [], children).valid).toBe(true);
    expect(resolveMealComposition(parent, [], children.map(child => ({ ...child, available: child.id !== "apribottiglie" }))).valid).toBe(false);
    parent.meal = { steps: [], included: [] };
    expect(resolveMealComposition(parent, [], children).valid).toBe(false);
  });
  it("mantiene indipendenti le personalizzazioni dello stesso prodotto in gruppi diversi", () => {
    const parent = box(); parent.meal = { steps: ["pranzo", "cena"].map(id => ({ id, name: id, min: 2, max: 2, allowRepeat: true, alternatives: [{ productId: "panino", priceCents: 0 }] })) };
    const result = resolveMealComposition(parent, [
      { ...pick("panino", 2, "pranzo"), removedIngredientIds: ["formaggio"], notes: "Senza formaggio" },
      { ...pick("panino", 2, "cena"), notes: "Completo" }
    ], children);
    expect(result.valid).toBe(true); expect(result.recipe).toEqual({ pane: 4, formaggio: 4 });
    expect(result.composition.mealSteps).toMatchObject([{ notes: "Senza formaggio", quantity: 2 }, { notes: "Completo", quantity: 2 }]);
  });
  it.each([-1001, 0.5, Number.MAX_SAFE_INTEGER])("rifiuta totale negativo, frazionario o overflow con variazione %s", priceCents => {
    const parent = box(); parent.meal!.steps[0].alternatives[0].priceCents = priceCents;
    expect(resolveMealComposition(parent, valid, children).valid).toBe(false);
  });
  it("espone classificazione pubblica e regole predefinite anche per una Box legacy", () => {
    expect(isCatalogBundle(box())).toBe(true);
    expect(isCatalogBundle(product("legacy", { productType: "box" }))).toBe(true);
    expect(catalogStepRules(box(), { id: "s", name: "S", alternatives: [] })).toEqual({ min: 1, max: 1, allowRepeat: false });
    expect(isCatalogAlternative(children[0]!)).toBe(true);
    expect(isCatalogAlternative(box())).toBe(false);
    expect(isCatalogAlternative(product("menu", { productType: "meal" }))).toBe(false);
  });
  it("somma esattamente variazioni opposte anche oltre la precisione intermedia Number", () => {
    const parent = box(); parent.priceCents = 9007199254740990;
    parent.meal = { steps: [{ id: "plus", name: "Plus", alternatives: [{ productId: "chiara", priceCents: 3 }] },
      { id: "minus", name: "Minus", alternatives: [{ productId: "chiara", priceCents: -3 }] }] };
    const result = resolveMealComposition(parent, [pick("chiara", 1, "plus"), pick("chiara", 1, "minus")], children);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(9007199254740990);
  });
  it.each(["incluso", "scelta"] as const)("conserva gli allergeni espliciti di un Prodotto ordinario %s senza ricetta", kind => {
    const child = product("confezionato", { allergens: ["Latte"], food: { contains: ["Latte"], mayContain: ["Frutta a guscio"] } });
    const parent = box(); parent.meal = kind === "incluso" ? { steps: [], included: [{ productId: child.id }] }
      : { steps: [{ id: "birre", name: "Birre", alternatives: [{ productId: child.id, priceCents: 0 }] }] };
    const result = resolveMealComposition(parent, kind === "incluso" ? [] : [pick(child.id)], [child]);
    expect(result.valid).toBe(true); expect(result.composition.contains).toContain("Latte");
    expect(result.composition.mayContain).toContain("Frutta a guscio");
    expect(result.composition.mealSteps![0].composition).toMatchObject({ contains: ["Latte"], mayContain: ["Frutta a guscio"] });
  });
  it("ricalcola gli allergeni rimossi da un Panino anche quando il prodotto dichiara Latte", () => {
    const child = product("panino", { productType: "sandwich", ingredients: { pane: 1, formaggio: 1 }, allergens: ["Latte"],
      food: { contains: ["Latte"], mayContain: [] }, foodIngredients: [
        { id: "pane", name: "Pane", food: { contains: ["Glutine"], mayContain: [] } },
        { id: "formaggio", name: "Formaggio", food: { contains: ["Latte"], mayContain: [] } }
      ] });
    const parent = box(); parent.meal = { steps: [{ id: "birre", name: "Birre", alternatives: [{ productId: child.id, priceCents: 0 }] }] };
    const result = resolveMealComposition(parent, [{ ...pick(child.id), removedIngredientIds: ["formaggio"] }], [child]);
    expect(result.valid).toBe(true); expect(result.composition.contains).toEqual(["Glutine"]);
  });
});
