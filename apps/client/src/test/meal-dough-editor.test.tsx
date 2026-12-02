import { afterEach, expect, it, vi } from "vitest";
import type { IndividualCart, IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { MenuLineEditor } from "../features/menu";
import { appendMenuLine } from "../features/menu/live-menu-model";
import { copyIndividualCart, isIndividualCart, readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";

afterEach(cleanupDom);
function fixture(box = false, unavailable = false) {
  const pizza: IndividualProduct = { id: "pizza", name: "Pizza", description: "", productType: "pizza", priceCents: 800, available: true, ingredients: {}, allergens: [],
    pizza: { kind: "taste", sourceId: "pizza", recommendedDoughOptionId: "integrale", defaultSelections: [{ optionId: "classico", quantity: 1 }] },
    options: [
      { id: "classico", name: "Classico", priceCents: 0, ingredients: {}, pizza: { kind: "dough", sourceId: "classico" } },
      { id: "integrale", name: "Integrale", priceCents: 100, ingredients: {}, available: !unavailable, pizza: { kind: "dough", sourceId: "integrale" } },
      { id: "speciale", name: "Speciale", priceCents: 250, ingredients: {}, food: { contains: ["Sesamo"], mayContain: [] }, pizza: { kind: "dough", sourceId: "speciale" } }
    ], groups: [{ id: "impasto", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["classico", "integrale", "speciale"] }] };
  const menu: IndividualProduct = { id: "menu", name: box ? "Box pizza" : "Menu pizza", description: "", productType: box ? "box" : "meal", priceCents: 1000, available: true, ingredients: {}, allergens: [], options: [],
    meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: pizza.id, priceCents: 50 }], ...(box ? { min: 2, max: 2, allowRepeat: true } : {}) }] } };
  const store: IndividualStore = { id: "sede", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [], slots: [], deliveryBands: [], products: [pizza, menu] };
  return { pizza, menu, store };
}
function setup(box = false, unavailable = false, line?: IndividualLine) {
  const data = fixture(box, unavailable); const onSave = vi.fn();
  const view = renderDom(<MenuLineEditor store={data.store} product={data.menu} line={line} avoid={[]} onSave={onSave} />);
  domFireEvent.click(domScreen.getByRole("button", { name: `${line ? "Modifica" : "Personalizza"} ${data.menu.name}` }));
  const parent = () => domWithin(domScreen.getByRole("dialog", { name: data.menu.name }));
  return { ...data, onSave, view, parent };
}
function personalize(parent: ReturnType<typeof domWithin>) {
  domFireEvent.click(parent.getByRole("button", { name: /personalizza scelta/i }));
  return domWithin(domScreen.getByRole("dialog", { name: "Pizza" }));
}
function chooseSpecial(detail: ReturnType<typeof domWithin>) {
  const toggle = detail.getByRole("button", { name: /^Impasto/ });
  if (toggle.getAttribute("aria-expanded") !== "true") domFireEvent.click(toggle);
  const special = detail.getByRole("radio", { name: /^Speciale/ });
  expect(special.closest("label")?.textContent).toContain("+1,50");
  domFireEvent.click(special);
}

it("mostra il supplemento rispetto al consigliato, annulla e conferma la scelta fino al carrello", () => {
  const { parent, onSave } = setup();
  domFireEvent.click(parent().getByRole("radio", { name: /^Pizza/ }));
  let detail = personalize(parent());
  chooseSpecial(detail);
  expect(detail.getByRole("button", { name: "Contiene Sesamo" })).toBeTruthy();
  domFireEvent.click(detail.getByRole("button", { name: /Chiudi personalizzazione/ }));
  expect(parent().getByTestId("customization-total-value").textContent).toContain("10,50");
  detail = personalize(parent());
  chooseSpecial(detail);
  domFireEvent.click(detail.getByRole("button", { name: "Aggiungi al menu" }));
  expect(parent().getByTestId("customization-total-value").textContent).toContain("12,00");
  expect(parent().getAllByText(/Impasto: Speciale.*1,50/).length).toBeGreaterThan(0);
  domFireEvent.click(parent().getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [expect.objectContaining({ doughOptionId: "speciale" })] }));
});

it("richiede un impasto esplicito quando l'incluso è esaurito", () => {
  const { parent, onSave } = setup(false, true);
  const pizza = parent().getByRole("radio", { name: /^Pizza/ });
  expect((pizza as HTMLInputElement).disabled).toBe(false);
  domFireEvent.click(pizza);
  expect((parent().getByRole("button", { name: /Aggiungi al carrello/ }) as HTMLButtonElement).disabled).toBe(true);
  const detail = personalize(parent());
  expect(detail.getByText(/Scegli un impasto disponibile/)).toBeTruthy();
  expect((detail.getByRole("button", { name: "Aggiungi al menu" }) as HTMLButtonElement).disabled).toBe(true);
  chooseSpecial(detail);
  domFireEvent.click(detail.getByRole("button", { name: "Aggiungi al menu" }));
  domFireEvent.click(parent().getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [expect.objectContaining({ doughOptionId: "speciale" })] }));
});

it("moltiplica il supplemento per le unità ripetute della Box", () => {
  const { parent, onSave } = setup(true);
  domFireEvent.click(parent().getByRole("button", { name: "Aumenta Pizza" }));
  domFireEvent.click(parent().getByRole("button", { name: "Aumenta Pizza" }));
  const detail = personalize(parent()); chooseSpecial(detail);
  domFireEvent.click(detail.getByRole("button", { name: "Aggiungi alla box" }));
  expect(parent().getByTestId("customization-total-value").textContent).toContain("14,00");
  domFireEvent.click(parent().getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [expect.objectContaining({ quantity: 2, doughOptionId: "speciale" })] }));
});

it("mantiene un impasto salvato divenuto invalido fino alla correzione senza perdere note o quantità", () => {
  const line: IndividualLine = { productId: "menu", quantity: 2, optionIds: [], notes: "Tagliato", mealSelections: [{ stepId: "portata", productId: "pizza", removedIngredientIds: [], notes: "Ben cotta", doughOptionId: "rimosso" }] };
  const before = structuredClone(line); const { parent, onSave } = setup(false, false, line);
  expect((parent().getByRole("button", { name: /Aggiorna scelta/ }) as HTMLButtonElement).disabled).toBe(true);
  const detail = personalize(parent());
  expect((detail.getByRole("textbox", { name: "Note per la cucina" }) as HTMLTextAreaElement).value).toBe("Ben cotta");
  chooseSpecial(detail); domFireEvent.click(detail.getByRole("button", { name: "Aggiungi al menu" }));
  domFireEvent.click(parent().getByRole("button", { name: /Aggiorna scelta/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Tagliato", mealSelections: [expect.objectContaining({ notes: "Ben cotta", doughOptionId: "speciale" })] }));
  expect(line).toEqual(before);
});

it("conserva l'impasto nel draft e distingue righe con impasti diversi", () => {
  const line: IndividualLine = { productId: "menu", quantity: 1, optionIds: [], notes: "", mealSelections: [{ stepId: "portata", productId: "pizza", removedIngredientIds: [], notes: "", doughOptionId: "speciale" }] };
  const cart: IndividualCart = { storeId: "sede", mode: "pickup", slotId: null, notes: "", lines: [line] };
  expect(copyIndividualCart(cart)).toEqual(cart); expect(isIndividualCart(cart)).toBe(true);
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
  writeIndividualDraft(storage, cart); expect(readIndividualDraft(storage)).toEqual(cart);
  expect(appendMenuLine([line], { ...line, mealSelections: [{ ...line.mealSelections![0], doughOptionId: "classico" }] })).toHaveLength(2);
  expect(appendMenuLine([line], structuredClone(line))).toMatchObject([{ quantity: 2 }]);
  expect(isIndividualCart({ ...cart, lines: [{ ...line, mealSelections: [{ ...line.mealSelections![0], doughOptionId: 2 }] }] })).toBe(false);
});
