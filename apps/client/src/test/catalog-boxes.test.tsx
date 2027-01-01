import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualCart, IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { BoxConfigurationDialog } from "../features/customization";
import { MenuLineEditor } from "../features/menu";
import { appendMenuLine } from "../features/menu/live-menu-model";
import { copyIndividualCart, isIndividualCart, readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";
import { createCheckoutAttempt, readCheckoutAttempt, writeCheckoutAttempt } from "../features/individual-ordering/checkout-attempt";

afterEach(cleanupDom);
function product(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", priceCents: 9900, available: true, ingredients: {}, allergens: [], options: [], productType: "product", ...changes };
}
const children = [product("Chiara", { id: "chiara" }), product("Ambrata", { id: "ambrata" }), product("Apribottiglie", { id: "apribottiglie" })];
function box(): IndividualProduct {
  return product("Box birre", { id: "box", productType: "box", priceCents: 1000, meal: { included: [{ productId: "apribottiglie" }], steps: [
    { id: "birre", name: "Birre", min: 3, max: 3, allowRepeat: true, alternatives: [{ productId: "chiara", priceCents: 50 }, { productId: "ambrata", priceCents: 0 }] }
  ] } });
}
function store(parent = box()): IndividualStore {
  return { id: "roma", name: "Roma", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [], deliveryBands: [], slots: [], products: [...children, parent] };
}
function saved(): IndividualLine {
  return { productId: "box", quantity: 2, optionIds: [], notes: "Per cena", mealSelections: [
    { stepId: "birre", productId: "chiara", quantity: 2, removedIngredientIds: [], notes: "Fresca" },
    { stepId: "birre", productId: "ambrata", quantity: 1, removedIngredientIds: [], notes: "" }
  ] };
}
function setup(line?: IndividualLine, parent = box()) {
  const onSave = vi.fn(); const onClose = vi.fn();
  const view = renderDom(<BoxConfigurationDialog store={store(parent)} product={parent} line={line} disabled={false} avoid={[]} onSave={onSave} onClose={onClose} />);
  return { onSave, onClose, view };
}
const dialog = () => domWithin(domScreen.getByRole("dialog", { name: "Box birre" }));
function increase(name: string, times = 1) { for (let count = 0; count < times; count++) domFireEvent.click(dialog().getByRole("button", { name: `Aumenta ${name}` })); }

describe("Box da catalogo: configuratore pubblico", () => {
  it("restituisce il focus al pulsante che ha aperto il configuratore", () => {
    const trigger = document.createElement("button");
    document.body.append(trigger);
    try {
      trigger.focus();
      const { view } = setup();
      expect(document.activeElement).toBe(domScreen.getByRole("dialog").querySelector("button"));
      view.unmount();
      expect(document.activeElement).toBe(trigger);
    } finally { trigger.remove(); }
  });

  it("conta quantità ripetute, mostra il totale e salva solo alla conferma finale", () => {
    const { onSave } = setup();
    expect((dialog().getByRole("button", { name: /Aggiungi al carrello/ }) as HTMLButtonElement).disabled).toBe(true);
    increase("Chiara", 2); expect(onSave).not.toHaveBeenCalled();
    expect((dialog().getByRole("button", { name: /Aggiungi al carrello/ }) as HTMLButtonElement).disabled).toBe(true);
    increase("Ambrata");
    const save = dialog().getByRole("button", { name: /Aggiungi al carrello/ });
    expect(save.textContent).toMatch(/11,00/);
    domFireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ productId: "box", quantity: 1, mealSelections: [
      { stepId: "birre", productId: "chiara", quantity: 2, removedIngredientIds: [], notes: "" },
      { stepId: "birre", productId: "ambrata", quantity: 1, removedIngredientIds: [], notes: "" }
    ] }));
  });
  it("usa pillole Aggiungi/Incluso accessibili senza ripetizioni e permette di omettere un gruppo facoltativo", () => {
    const parent = box(); parent.meal!.steps[0] = { ...parent.meal!.steps[0], min: 0, max: 2, allowRepeat: false };
    const { onSave } = setup(undefined, parent);
    expect(dialog().queryByRole("button", { name: "Aumenta Chiara" })).toBeNull();
    const choice = dialog().getByRole("checkbox", { name: /^Chiara/ }) as HTMLInputElement;
    expect(choice.checked).toBe(false);
    expect(choice.parentElement?.textContent).toBe("Aggiungi");
    domFireEvent.click(choice);
    expect(choice.checked).toBe(true);
    expect(choice.parentElement?.textContent).toBe("Incluso");
    expect(onSave).not.toHaveBeenCalled();
    domFireEvent.click(choice);
    expect(choice.checked).toBe(false);
    expect(choice.parentElement?.textContent).toBe("Aggiungi");
    domFireEvent.click(dialog().getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [] }));
  });
  it("mantiene il limite delle scelte distinte e consente di rimuovere quella selezionata", () => {
    const parent = box(); parent.meal!.steps[0] = { ...parent.meal!.steps[0], min: 1, max: 1, allowRepeat: false };
    const { onSave } = setup(undefined, parent);
    const chiara = dialog().getByRole("checkbox", { name: "Chiara" }) as HTMLInputElement;
    const ambrata = dialog().getByRole("checkbox", { name: "Ambrata" }) as HTMLInputElement;
    domFireEvent.click(chiara);
    expect(chiara.disabled).toBe(false);
    expect(ambrata.disabled).toBe(true);
    domFireEvent.click(chiara);
    expect(ambrata.disabled).toBe(false);
    domFireEvent.click(ambrata);
    domFireEvent.click(dialog().getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [
      { stepId: "birre", productId: "ambrata", quantity: 1, removedIngredientIds: [], notes: "" }
    ] }));
  });
  it("annulla modifiche senza salvare o mutare la riga iniziale", () => {
    const line = saved(); const before = structuredClone(line); const { onSave, onClose } = setup(line);
    domFireEvent.click(dialog().getByRole("button", { name: "Diminuisci Chiara" }));
    increase("Ambrata");
    domFireEvent.change(dialog().getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ }), { target: { value: "Nota provvisoria" } });
    domFireEvent.click(dialog().getByRole("button", { name: "Chiudi personalizzazione" }));
    expect(onSave).not.toHaveBeenCalled(); expect(onClose).toHaveBeenCalledOnce(); expect(line).toEqual(before);
  });
  it("recupera alternative obsolete conservando gruppi validi, quantità riga e note fino a conferma", () => {
    const line = saved(); const before = structuredClone(line); line.mealSelections![1].productId = "eliminata";
    const { onSave } = setup(line);
    const notices = [...dialog().queryAllByRole("alert"), ...dialog().queryAllByRole("status")];
    expect(notices.some(node => /scelte|cambiat|disponibil|corregg|rimoss/i.test(node.textContent ?? ""))).toBe(true);
    expect(onSave).not.toHaveBeenCalled(); increase("Ambrata");
    domFireEvent.click(dialog().getByRole("button", { name: "Conferma modifica" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Per cena", mealSelections: before.mealSelections }));
    expect(line.mealSelections![1].productId).toBe("eliminata");
  });
  it("instrada il confine MenuLineEditor verso la Box e mantiene le quantità in modifica", () => {
    const onSave = vi.fn(); const line = saved(); const parent = box();
    renderDom(<MenuLineEditor store={store(parent)} product={parent} line={line} avoid={[]} onSave={onSave} />);
    domFireEvent.click(domScreen.getByRole("button", { name: "Modifica Box birre" }));
    expect(dialog().getByRole("button", { name: "Aumenta Chiara" })).toBeTruthy();
    domFireEvent.click(dialog().getByRole("button", { name: /Aggiorna scelta/ }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Per cena", mealSelections: line.mealSelections }));
  });
  it("personalizza una scelta ripetuta senza applicarla allo stesso prodotto in un altro gruppo", () => {
    const sandwich = product("Panino", { id: "panino", productType: "sandwich", ingredients: { pane: 1, pomodoro: 1 },
      baseIngredientIds: ["pane", "pomodoro"], foodIngredients: [{ id: "pane", name: "Pane" }, { id: "pomodoro", name: "Pomodoro" }] });
    const parent = box(); parent.meal = { steps: ["Pranzo", "Cena"].map(name => ({ id: name, name, min: 2, max: 2, allowRepeat: true,
      alternatives: [{ productId: "panino", priceCents: 0 }] })) };
    const line: IndividualLine = { productId: "box", quantity: 2, optionIds: [], notes: "Per cena", mealSelections: [
      { stepId: "Pranzo", productId: "panino", quantity: 2, removedIngredientIds: [], notes: "" },
      { stepId: "Cena", productId: "panino", quantity: 2, removedIngredientIds: [], notes: "Completo" }
    ] };
    const onSave = vi.fn();
    renderDom(<BoxConfigurationDialog store={{ ...store(parent), products: [sandwich, parent] }} product={parent} line={line} disabled={false} avoid={[]} onSave={onSave} onClose={vi.fn()} edit />);
    domFireEvent.click(dialog().getByRole("button", { name: "Personalizza Scelta: Pranzo — Panino" }));
    const child = domWithin(domScreen.getByRole("dialog", { name: "Panino" }));
    domFireEvent.click(child.getByRole("button", { name: /^Ingredienti/ }));
    domFireEvent.click(child.getByRole("button", { name: "Pomodoro incluso" }));
    domFireEvent.change(child.getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ }), { target: { value: "Tostato" } });
    expect(child.queryByRole("spinbutton")).toBeNull();
    expect(child.queryByRole("heading", { name: "Extra" })).toBeNull();
    domFireEvent.click(child.getByRole("button", { name: /Aggiungi alla box/ }));
    expect(onSave).not.toHaveBeenCalled();
    domFireEvent.click(dialog().getByRole("button", { name: /Aggiorna scelta/ }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Per cena", mealSelections: [
      { ...line.mealSelections![0], removedIngredientIds: ["pomodoro"], notes: "Tostato" }, line.mealSelections![1]
    ] }));
  });
  it("rifiuta una personalizzazione aperta quando il catalogo elimina l'alternativa", () => {
    const parent = box(); const line = saved(); const original = structuredClone(line); const onSave = vi.fn(); const onClose = vi.fn();
    const view = renderDom(<BoxConfigurationDialog store={store(parent)} product={parent} line={line} disabled={false} avoid={[]} onSave={onSave} onClose={onClose} edit />);
    domFireEvent.click(dialog().getByRole("button", { name: "Personalizza Scelta: Birre — Chiara" }));
    const next = structuredClone(parent); next.meal!.steps[0].alternatives = [{ productId: "ambrata", priceCents: 0 }];
    view.rerender(<BoxConfigurationDialog store={store(next)} product={next} line={line} disabled={false} avoid={[]} onSave={onSave} onClose={onClose} edit />);
    const child = domScreen.queryByRole("dialog", { name: "Chiara" });
    if (child) {
      const save = domWithin(child).queryByRole("button", { name: /Aggiungi alla box/ });
      expect(!save || (save as HTMLButtonElement).disabled).toBe(true);
    }
    expect(onSave).not.toHaveBeenCalled(); expect(line).toEqual(original);
    const notices = [...dialog().queryAllByRole("alert"), ...dialog().queryAllByRole("status")];
    expect(notices.some(node => /scelte|cambiat|disponibil|corregg|rimoss/i.test(node.textContent ?? ""))).toBe(true);
    expect((dialog().getByRole("button", { name: /Conferma modifica|Aggiorna scelta/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Box da catalogo: carrello e storage", () => {
  function storage() { const values = new Map<string, string>(); return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } }; }
  const now = new Date("2026-11-30T10:00:00Z");
  function cart(): IndividualCart { return { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [saved()] }; }
  it("preserva quantità in copia, recupero draft e tentativo checkout e non condivide oggetti", () => {
    const target = storage(); const input = cart(); const copy = copyIndividualCart(input);
    expect(copy).toEqual(input); expect(copy.lines[0].mealSelections).not.toBe(input.lines[0].mealSelections);
    writeIndividualDraft(target, input, now); expect(readIndividualDraft(target, now)).toEqual(input);
    const attempt = createCheckoutAttempt("cliente", { cart: input, fingerprint: "box-quote", phone: "3331234567", method: "cash", idempotencyKey: "box-attempt" });
    writeCheckoutAttempt(target, attempt); expect(readCheckoutAttempt(target)?.input?.cart).toEqual(input);
  });
  it("non accorpa composizioni diverse per quantità e accorpa copie identiche", () => {
    const first = saved(); const different = structuredClone(first);
    different.mealSelections![0].quantity = 1; different.mealSelections![1].quantity = 2;
    expect(appendMenuLine([first], different)).toHaveLength(2);
    expect(appendMenuLine([first], structuredClone(first))).toMatchObject([{ quantity: 4, mealSelections: first.mealSelections }]);
  });
  it.each([0, -1, 1.5, 101])("rifiuta draft con quantità selezione %s", quantity => {
    const input = cart(); input.lines[0].mealSelections![0].quantity = quantity;
    expect(isIndividualCart(input)).toBe(false);
  });
});
