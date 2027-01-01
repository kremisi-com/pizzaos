// @vitest-environment node
import { describe, expect, it } from "vitest";
import { validatePizzaCatalog } from "./pizza-catalog";

const empty = { doughs: [], bases: [], formats: [], toppings: [], tastes: [], formulas: [] };
const entry = {
  id: "pizza", name: "Pizza", description: "", priceCents: 500, available: true,
  standardDoughId: "", standardBaseId: "", standardFormatId: "",
  doughIds: [], baseIds: [], formatIds: [], toppingIds: []
};

function validate(value: unknown, publishing = false) {
  validatePizzaCatalog(value, new Set(), message => { throw new Error(message); }, publishing);
}

describe("validazione catalogo pizza", () => {
  it("richiede gli standard in pubblicazione soltanto quando il menu include pizze", () => {
    const menu = { ...empty, defaults: { doughId: "", baseId: "", formatId: "" } };
    const draft = { ...menu, tastes: [{ ...entry, includedToppingIds: [] }] };
    validate(menu, true);
    validate(draft);
    expect(() => validate(draft, true)).toThrow("Verifica impasto, base e formato standard del menu.");
  });

  it("controlla gli identificativi fra gusti e formule prima delle regole specifiche", () => {
    expect(() => validate({ ...empty, tastes: [entry], formulas: [entry] })).toThrow("Gusto o formula pizza non validi.");
    expect(() => validate({ ...empty, tastes: [entry] })).toThrow("Ingredienti inclusi nel gusto non validi.");
    expect(() => validate({ ...empty, formulas: [entry] })).toThrow("Configura lo sconto extra della combinazione.");
  });

  it("rifiuta le basi nella gestione impasto e formato prima di valutare lo sconto", () => {
    const invalidOffer = { ...entry, extraOffer: { quota: "1", percent: 25 } };
    const menu = { ...empty, inventoryMode: "dough-format" };
    expect(() => validate({ ...menu, formulas: [{ ...invalidOffer, baseIds: ["base"] }] }))
      .toThrow("Rimuovi le scelte base: usa gli ingredienti della pizza.");
    expect(() => validate({ ...menu, formulas: [invalidOffer] })).toThrow("Controlla numero di extra e percentuale di sconto.");
  });
});
