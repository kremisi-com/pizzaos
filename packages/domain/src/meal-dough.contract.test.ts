import { describe, expect, it } from "vitest";
import {
  mealChoiceAvailable, mealDoughOptions, mealIncludedDoughOptionId, resolveMealComposition,
  type IndividualOption, type IndividualProduct, type MealSelection
} from "@pizzaos/domain";

function product(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", priceCents: 9900, available: true, allergens: [], ingredients: {}, options: [], productType: "product", ...changes };
}
function dough(id: string, priceCents: number, ingredientId: string): IndividualOption {
  return { id, name: id, priceCents, available: true, ingredients: { [ingredientId]: 2 }, pizza: { kind: "dough", sourceId: id } };
}
function pizza(): IndividualProduct {
  return product("pizza", {
    productType: "pizza", ingredients: { pomodoro: 1 },
    pizza: { kind: "taste", sourceId: "pizza", recommendedDoughOptionId: "integrale", defaultSelections: [
      { optionId: "classico", quantity: 1 }, { optionId: "tonda", quantity: 1 }
    ] },
    options: [dough("classico", 0, "farina"), dough("integrale", 100, "farina-integrale"), dough("speciale", 250, "soia"),
      { id: "tonda", name: "Tonda", priceCents: 0, ingredients: {}, pizza: { kind: "format", sourceId: "tonda" } },
      dough("estraneo", 500, "estraneo")],
    groups: [
      { id: "impasti", name: "Impasti", kind: "dough", min: 1, max: 1, optionIds: ["classico", "integrale", "speciale"] },
      { id: "formati", name: "Formati", kind: "format", min: 1, max: 1, optionIds: ["tonda"] }
    ],
    foodIngredients: [
      { id: "farina", name: "Farina", food: { contains: ["Glutine"], mayContain: [] } },
      { id: "farina-integrale", name: "Farina integrale", food: { contains: ["Glutine"], mayContain: [] } },
      { id: "soia", name: "Soia", food: { contains: ["Soia"], mayContain: ["Latte"] } }
    ]
  });
}
function menu(): IndividualProduct {
  return product("menu", { productType: "meal", priceCents: 1000, meal: { steps: [
    { id: "pizza", name: "Pizza", alternatives: [{ productId: "pizza", priceCents: 50 }] }
  ] } });
}
function pick(doughOptionId?: string, stepId = "pizza", quantity = 1): MealSelection {
  return { stepId, productId: "pizza", removedIngredientIds: [], notes: "Ben cotta", quantity,
    ...(doughOptionId === undefined ? {} : { doughOptionId }) };
}
function unavailableIncluded(): IndividualProduct {
  const child = pizza();
  child.options = child.options.map(option => option.id === "integrale" ? { ...option, available: false } : option);
  return child;
}

describe("Impasti Menu e Box: contratto pubblico indipendente", () => {
  it.each(["absent", "available", "unspecified"])("produce uno snapshot pizza JSON completo anche con topping inclusi: %s", toppingState => {
    const child = pizza();
    if (toppingState !== "absent") child.pizza!.includedToppings = [{ sourceId: "pomodoro", ingredientIds: ["pomodoro"],
      ...(toppingState === "available" ? { available: true } : {}),
      food: { contains: [], mayContain: [] } }];
    const before = structuredClone(child);
    const result = resolveMealComposition(menu(), [pick()], [child]);
    expect(result.valid).toBe(true);
    expect(JSON.parse(JSON.stringify(result.composition))).toStrictEqual(result.composition);
    expect(child).toStrictEqual(before);
  });
  it("espone il consigliato incluso e supplementi non negativi, senza opzioni estranee al gruppo", () => {
    const child = pizza(); const before = structuredClone(child);
    expect(mealIncludedDoughOptionId(child)).toBe("integrale");
    expect(mealDoughOptions(child)).toEqual([
      { optionId: "classico", name: "classico", priceCents: 0, available: true },
      { optionId: "integrale", name: "integrale", priceCents: 0, available: true },
      { optionId: "speciale", name: "speciale", priceCents: 150, available: true }
    ]);
    expect(child).toEqual(before);
  });
  it("usa lo standard come incluso quando manca il consiglio", () => {
    const child = pizza(); delete child.pizza!.recommendedDoughOptionId;
    expect(mealIncludedDoughOptionId(child)).toBe("classico");
    expect(mealDoughOptions(child).find(option => option.optionId === "speciale")?.priceCents).toBe(250);
    expect(resolveMealComposition(menu(), [pick("speciale")], [child]).unitCents).toBe(1300);
  });
  it.each([["integrale", 1050, 0], ["speciale", 1200, 150], ["classico", 1050, 0]] as const)(
    "calcola %s rispetto all'incluso senza sommare il listino pizza", (id, total, supplement) => {
      const result = resolveMealComposition(menu(), [pick(id)], [pizza()]);
      expect(result.valid).toBe(true); expect(result.unitCents).toBe(total);
      expect(result.composition.mealSteps?.[0]).toMatchObject({ priceCents: 50 + supplement, notes: "Ben cotta",
        composition: { choices: expect.arrayContaining([expect.objectContaining({ optionId: id, subtotalCents: supplement })]) } });
    }
  );
  it("conserva l'automatismo per le selezioni precedenti senza impasto esplicito", () => {
    const result = resolveMealComposition(menu(), [pick()], [pizza()]);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1050);
    expect(result.recipe).toEqual({ pomodoro: 1, "farina-integrale": 2 });
  });
  it("sostituisce ricetta, allergeni e tracce con quelli dell'impasto scelto", () => {
    const result = resolveMealComposition(menu(), [pick("speciale")], [pizza()]);
    expect(result.valid).toBe(true); expect(result.recipe).toEqual({ pomodoro: 1, soia: 2 });
    expect(result.composition.contains).toContain("Soia"); expect(result.composition.contains).not.toContain("Glutine");
    expect(result.composition.mayContain).toContain("Latte");
  });
  it("moltiplica ricetta e supplemento per le ripetizioni Box mantenendo prezzo per unità nello snapshot", () => {
    const parent = menu(); parent.productType = "box";
    Object.assign(parent.meal!.steps[0]!, { min: 3, max: 3, allowRepeat: true });
    const result = resolveMealComposition(parent, [pick("speciale", "pizza", 3)], [pizza()]);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1600);
    expect(result.recipe).toEqual({ pomodoro: 3, soia: 6 });
    expect(result.composition.mealSteps?.[0]).toMatchObject({ quantity: 3, priceCents: 200 });
  });
  it("mantiene indipendenti impasti diversi dello stesso prodotto in fasi diverse", () => {
    const parent = menu(); parent.meal!.steps.push({ ...parent.meal!.steps[0]!, id: "seconda" });
    const result = resolveMealComposition(parent, [pick("classico"), pick("speciale", "seconda")], [pizza()]);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1250);
    expect(result.recipe).toEqual({ pomodoro: 2, farina: 2, soia: 2 });
  });
  it("conserva l'incluso esaurito nelle opzioni e richiede una scelta disponibile esplicita", () => {
    const child = unavailableIncluded(); const selection = pick(); const before = structuredClone(selection);
    expect(mealIncludedDoughOptionId(child)).toBe("integrale");
    expect(mealDoughOptions(child)).toContainEqual({ optionId: "integrale", name: "integrale", priceCents: 0, available: false });
    expect(mealChoiceAvailable(menu(), selection, [child])).toBe(true);
    expect(resolveMealComposition(menu(), [selection], [child]).valid).toBe(false);
    expect(resolveMealComposition(menu(), [pick("speciale")], [child]).valid).toBe(true);
    expect(selection).toEqual(before);
  });
  it("non corregge silenziosamente una scelta esplicita esaurita o rimossa", () => {
    const child = unavailableIncluded();
    expect(resolveMealComposition(menu(), [pick("integrale")], [child]).valid).toBe(false);
    child.options = child.options.filter(option => option.id !== "speciale");
    expect(resolveMealComposition(menu(), [pick("speciale")], [child]).valid).toBe(false);
  });
  it.each(["estraneo", "tonda", "mancante", ""])("rifiuta l'impasto non consentito %s", id => {
    expect(resolveMealComposition(menu(), [pick(id)], [pizza()]).valid).toBe(false);
  });
  it("rifiuta una composizione con riferimento consigliato mancante anche scegliendo un altro impasto", () => {
    const child = pizza(); child.options = child.options.filter(option => option.id !== "integrale");
    expect(resolveMealComposition(menu(), [pick("speciale")], [child]).valid).toBe(false);
  });
  it("conserva il riferimento economico incluso nascosto senza renderlo selezionabile", () => {
    const child = pizza(); child.options = child.options.filter(option => option.id !== "integrale");
    child.groups![0]!.optionIds = child.groups![0]!.optionIds.filter(id => id !== "integrale");
    child.pizza = { ...child.pizza!, mealIncludedDough: { optionId: "integrale", priceCents: 100 } };
    expect(mealIncludedDoughOptionId(child)).toBe("integrale");
    expect(mealDoughOptions(child)).toEqual([
      { optionId: "classico", name: "classico", priceCents: 0, available: true },
      { optionId: "speciale", name: "speciale", priceCents: 150, available: true }
    ]);
    expect(mealChoiceAvailable(menu(), pick(), [child])).toBe(true);
    expect(resolveMealComposition(menu(), [pick()], [child]).valid).toBe(false);
    expect(resolveMealComposition(menu(), [pick("integrale")], [child]).valid).toBe(false);
    const result = resolveMealComposition(menu(), [pick("speciale")], [child]);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1200);
  });
  it("sostituisce lo standard nascosto anche quando il riferimento predefinito non esiste più", () => {
    const child = pizza(); delete child.pizza!.recommendedDoughOptionId;
    child.options = child.options.filter(option => option.id !== "classico");
    child.groups![0]!.optionIds = child.groups![0]!.optionIds.filter(id => id !== "classico");
    child.pizza = { ...child.pizza!, mealIncludedDough: { optionId: "classico", priceCents: 0 } };
    expect(mealIncludedDoughOptionId(child)).toBe("classico");
    expect(mealDoughOptions(child).find(option => option.optionId === "speciale")?.priceCents).toBe(250);
    expect(resolveMealComposition(menu(), [pick()], [child]).valid).toBe(false);
    const result = resolveMealComposition(menu(), [pick("speciale")], [child]);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1300);
    expect(result.recipe).toEqual({ pomodoro: 1, soia: 2 });
  });
  it.each(["sandwich", "product"] as const)("non permette impasti sul tipo %s", productType => {
    const child = { ...pizza(), productType };
    expect(mealIncludedDoughOptionId(child)).toBeUndefined(); expect(mealDoughOptions(child)).toEqual([]);
    expect(resolveMealComposition(menu(), [pick("speciale")], [child]).valid).toBe(false);
  });
  it("nessun impasto disponibile rende indisponibile la scelta", () => {
    const child = pizza(); child.options = child.options.map(option => ({ ...option, available: false }));
    expect(mealChoiceAvailable(menu(), pick(), [child])).toBe(false);
    expect(resolveMealComposition(menu(), [pick("speciale")], [child]).valid).toBe(false);
  });
  it("la disponibilità di una scelta non richiede la compilazione delle altre fasi", () => {
    const parent = menu(); parent.meal!.steps.push({ id: "bevanda", name: "Bevanda", alternatives: [{ productId: "acqua", priceCents: 0 }] });
    const child = unavailableIncluded(); const water = product("acqua");
    expect(mealChoiceAvailable(parent, pick(), [child, water])).toBe(true);
    expect(mealChoiceAvailable(parent, pick(undefined, "inesistente"), [child, water])).toBe(false);
    expect(resolveMealComposition(parent, [pick("speciale")], [child, water]).valid).toBe(false);
  });
  it("la disponibilità Box considera una singola unità selezionabile prima di completare il gruppo", () => {
    const parent = menu(); parent.productType = "box";
    Object.assign(parent.meal!.steps[0]!, { min: 3, max: 3, allowRepeat: true });
    const child = unavailableIncluded();
    expect(mealChoiceAvailable(parent, pick(), [child])).toBe(true);
    expect(resolveMealComposition(parent, [pick("speciale")], [child]).valid).toBe(false);
  });
  it("il contenuto fisso Box mantiene l'impasto incluso automatico e nessun supplemento", () => {
    const parent = product("box", { productType: "box", priceCents: 1000, meal: { steps: [], included: [{ productId: "pizza" }] } });
    const result = resolveMealComposition(parent, [], [pizza()]);
    expect(result.valid).toBe(true); expect(result.unitCents).toBe(1000);
    expect(result.recipe).toEqual({ pomodoro: 1, "farina-integrale": 2 });
    expect(resolveMealComposition(parent, [], [unavailableIncluded()]).valid).toBe(false);
  });
});
