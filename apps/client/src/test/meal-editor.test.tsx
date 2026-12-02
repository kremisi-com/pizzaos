import { beforeEach, expect, it, vi } from "vitest";
import { materializeSandwich, type IndividualLine, type IndividualProduct, type IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, domWithin, renderDom } from "@pizzaos/testing";
import { MenuLineEditor, OperationalMenu } from "../features/menu";
import { appendMenuLine } from "../features/menu/live-menu-model";
import { copyIndividualCart, isIndividualCart, readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";

const base: IndividualProduct = { id: "panino", productType: "sandwich", name: "Panino", description: "", priceCents: 900, available: true,
  ingredients: { pane: 1, pomodoro: 1 }, allergens: [], options: [], foodIngredients: [{ id: "pane", name: "Pane" }, { id: "pomodoro", name: "Pomodoro" }], baseIngredientIds: ["pane", "pomodoro"] };
const water: IndividualProduct = { ...base, id: "acqua", productType: "product", name: "Acqua", ingredients: {}, foodIngredients: [], baseIngredientIds: [] };
const meal: IndividualProduct = { ...water, id: "menu", productType: "meal", name: "Menu pranzo", priceCents: 1200,
  meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: "panino", priceCents: 0 }] },
    { id: "bibita", name: "Bibita", alternatives: [{ productId: "acqua", priceCents: -50 }] }] } };
const store: IndividualStore = { id: "sede", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [], slots: [], deliveryBands: [], products: [base, water, meal] };
beforeEach(cleanupDom);

it("customizes a sandwich with removals and common extras without pizza dimensions or terminology", () => {
  const sandwich = materializeSandwich(base, [{ id: "pane", name: "Pane", stock: null }, { id: "pomodoro", name: "Pomodoro", stock: null },
    { id: "formaggio", name: "Formaggio", stock: 10, extra: { enabled: true, priceCents: 200, dose: 1 } }]);
  const onSave = vi.fn();
  renderDom(<MenuLineEditor store={{ ...store, products: [sandwich] }} product={sandwich} avoid={[]} onSave={onSave} />);
  domFireEvent.click(domScreen.getByRole("button", { name: "Personalizza Panino" }));
  domFireEvent.click(domScreen.getByRole("button", { name: /^Ingredienti/ }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Pomodoro incluso" }));
  domFireEvent.click(domScreen.getByRole("button", { name: /^Extra/ }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Formaggio escluso" }));
  domFireEvent.change(domScreen.getByLabelText("Messaggio opzionale"), { target: { value: "Tostato" } });
  expect(domScreen.queryByText("Impasto")).toBeNull();
  expect(domScreen.queryByText("Formato")).toBeNull();
  expect(domScreen.queryByText(/pizza/i)).toBeNull();
  domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ productId: base.id, notes: "Tostato", selections: [
    { optionId: sandwich.options.find(option => option.removesIngredientIds?.includes("pomodoro"))!.id, quantity: 1 },
    { optionId: sandwich.options.find(option => option.name === "Formaggio")!.id, quantity: 1 }
  ] }));
});

it("preserves different Menu compositions in cart identity, storage and editing", () => {
  const first: IndividualLine = { productId: "menu", quantity: 1, optionIds: [], notes: "", mealSelections: [
    { stepId: "portata", productId: "panino", removedIngredientIds: ["pomodoro"], notes: "Caldo" },
    { stepId: "bibita", productId: "acqua", removedIngredientIds: [], notes: "" }
  ] };
  const next = { ...first, mealSelections: first.mealSelections!.map(item => ({ ...item, notes: "Diversa" })) };
  expect(appendMenuLine([first], next)).toHaveLength(2);
  const cart = { storeId: "sede", mode: "pickup" as const, slotId: null, notes: "", lines: [first] };
  expect(copyIndividualCart(cart)).toEqual(cart);
  expect(isIndividualCart(cart)).toBe(true);
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } };
  const now = new Date("2026-11-26T10:00:00Z");
  writeIndividualDraft(storage, cart, now);
  expect(readIndividualDraft(storage, now)).toEqual(cart);
  expect(appendMenuLine([first], { ...first, mealSelections: first.mealSelections!.map((item, index) => index === 0 ? { ...item, removedIngredientIds: [] } : item) })).toHaveLength(2);
  expect(appendMenuLine([first], { ...first, mealSelections: first.mealSelections!.map((item, index) => index === 0 ? { ...item, productId: "altro-panino" } : item) })).toHaveLength(2);
  expect(appendMenuLine([first], structuredClone(first))).toMatchObject([{ quantity: 2 }]);
  const onSave = vi.fn();
  renderDom(<MenuLineEditor store={store} product={meal} line={first} avoid={[]} onSave={onSave} />);
  domFireEvent.click(domScreen.getByRole("button", { name: "Modifica Menu pranzo" }));
  domFireEvent.click(domScreen.getByRole("button", { name: /Aggiorna scelta/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: first.mealSelections }));
});



function parent() { return domWithin(domScreen.getByRole("dialog", { name: meal.name })); }
function child(name: string) { return domWithin(domScreen.getByRole("dialog", { name })); }
function header(name: string) { return parent().getByRole("button", { name: new RegExp(`^${name} `) }); }
function show(name: string) { const button = header(name); if (button.getAttribute("aria-expanded") !== "true") domFireEvent.click(button); }
function choose(step: string, name: string) {
  show(step);
  domFireEvent.click(domWithin(parent().getByRole("radiogroup", { name: step })).getByRole("radio", { name: new RegExp(`^${name}`) }));
  expect(domScreen.queryByRole("dialog", { name })).toBeNull();
  domFireEvent.click(parent().getByRole("button", { name: new RegExp(`^personalizza scelta: ${step} — ${name}$`, "i") }));
  return child(name);
}
function notes(name: string) { return child(name).getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ }); }
function confirmChild(name: string) { domFireEvent.click(child(name).getByRole("button", { name: /Aggiungi al menu/i })); }
function closeChild(name: string) { domFireEvent.click(child(name).getByRole("button", { name: /Chiudi/ })); }
function removeTomato(name: string) {
  if (!child(name).queryByRole("button", { name: "Pomodoro incluso" })) domFireEvent.click(child(name).getByRole("button", { name: /^Ingredienti/ }));
  domFireEvent.click(child(name).getByRole("button", { name: "Pomodoro incluso" }));
}
function menuView(products = store.products, product = meal, line?: IndividualLine) {
  const onSave = vi.fn();
  const view = renderDom(<MenuLineEditor store={{ ...store, products }} product={product} line={line} avoid={[]} onSave={onSave} />);
  domFireEvent.click(domScreen.getByRole("button", { name: `${line ? "Modifica" : "Personalizza"} ${product.name}` }));
  return { onSave, view };
}
function savedLine(): IndividualLine { return { productId: meal.id, quantity: 2, optionIds: [], notes: "Nota finale", mealSelections: [
  { stepId: "portata", productId: base.id, removedIngredientIds: ["pomodoro"], notes: "Ben caldo" },
  { stepId: "bibita", productId: water.id, removedIngredientIds: [], notes: "Fredda" }
] }; }

it("seleziona direttamente e personalizza solo dal comando esplicito", () => {
  const { onSave } = menuView();
  const outer = domScreen.getByRole("dialog", { name: meal.name });
  const mainHeader = header("Portata"); const drinkHeader = header("Bibita");
  domFireEvent.change(parent().getByLabelText("Messaggio opzionale"), { target: { value: "Da dividere" } });
  choose("Portata", "Panino");
  expect(outer.isConnected).toBe(true);
  expect(mainHeader.getAttribute("aria-expanded")).toBe("false");
  expect(drinkHeader.getAttribute("aria-expanded")).toBe("true");
  expect(onSave).not.toHaveBeenCalled();
  removeTomato("Panino");
  domFireEvent.change(notes("Panino"), { target: { value: "Ben caldo" } });
  for (const name of ["Impasto", "Formato", "Extra", "Abbinamenti consigliati", "Quantità"]) expect(child("Panino").queryByRole("heading", { name })).toBeNull();
  expect(child("Panino").queryByRole("spinbutton")).toBeNull();
  expect((notes("Panino") as HTMLTextAreaElement).maxLength).toBe(1000);
  confirmChild("Panino");
  expect(onSave).not.toHaveBeenCalled();
  expect(header("Portata").getAttribute("aria-expanded")).toBe("false");
  expect(header("Bibita").getAttribute("aria-expanded")).toBe("true");
  choose("Bibita", "Acqua");
  expect(drinkHeader.getAttribute("aria-expanded")).toBe("false");
  expect(child("Acqua").queryByRole("button", { name: /incluso|escluso/ })).toBeNull();
  domFireEvent.change(notes("Acqua"), { target: { value: "Fredda" } }); confirmChild("Acqua");
  expect(onSave).not.toHaveBeenCalled();
  expect((parent().getByLabelText("Messaggio opzionale") as HTMLTextAreaElement).value).toBe("Da dividere");
  expect((parent().getByLabelText("Messaggio opzionale") as HTMLTextAreaElement).maxLength).toBe(500);
  domFireEvent.click(parent().getByRole("button", { name: /11,50.*Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledOnce();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ notes: "Da dividere", mealSelections: [
    { stepId: "portata", productId: "panino", removedIngredientIds: ["pomodoro"], notes: "Ben caldo" },
    { stepId: "bibita", productId: "acqua", removedIngredientIds: [], notes: "Fredda" }
  ] }));
});

it("richiude l'ultima fase dopo la scelta mantenendo riepilogo, focus e possibilità di riaprirla", () => {
  const { onSave } = menuView();
  domFireEvent.click(parent().getByRole("radio", { name: /^Panino/ }));
  const lastHeader = header("Bibita");
  domFireEvent.click(parent().getByRole("radio", { name: /^Acqua/ }));
  expect(lastHeader.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(lastHeader);
  expect(parent().getByRole("button", { name: /personalizza scelta: Bibita — Acqua/i })).toBeTruthy();
  expect((parent().getByRole("button", { name: /Aggiungi al carrello/ }) as HTMLButtonElement).disabled).toBe(false);
  expect(onSave).not.toHaveBeenCalled();
  domFireEvent.click(lastHeader);
  expect(lastHeader.getAttribute("aria-expanded")).toBe("true");
  expect((parent().getByRole("radio", { name: /^Acqua/ }) as HTMLInputElement).checked).toBe(true);
});

it.each(["chiusura", "Escape"])("annulla la personalizzazione con %s conservando la scelta", method => {
  const { onSave } = menuView(); choose("Portata", "Panino"); removeTomato("Panino");
  domFireEvent.change(notes("Panino"), { target: { value: "Da scartare" } });
  if (method === "Escape") {
    const dialog = domScreen.getByRole("dialog", { name: "Panino" });
    domFireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
    domFireEvent(dialog, new Event("cancel", { cancelable: true }));
  } else closeChild("Panino");
  expect(domScreen.queryByRole("dialog", { name: "Panino" })).toBeNull();
  show("Portata");
  expect((parent().getByRole("radio", { name: /^Panino/ }) as HTMLInputElement).checked).toBe(true);
  expect((parent().getByRole("button", { name: /Aggiungi al carrello/ }) as HTMLButtonElement).disabled).toBe(true);
  choose("Portata", "Panino"); expect((notes("Panino") as HTMLTextAreaElement).value).toBe("");
  removeTomato("Panino"); closeChild("Panino"); expect(onSave).not.toHaveBeenCalled();
});

it("personalizza scelta riapre anche una fase chiusa e annulla conserva i valori", () => {
  const line = savedLine(); const original = structuredClone(line);
  const { onSave } = menuView(store.products, meal, line);
  if (header("Portata").getAttribute("aria-expanded") === "true") domFireEvent.click(header("Portata"));
  const mainHeader = header("Portata");
  expect(parent().getAllByRole("button").every(button => !button.parentElement?.closest("button"))).toBe(true);
  domFireEvent.click(parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i }));
  expect((notes("Panino") as HTMLTextAreaElement).value).toBe("Ben caldo");
  expect(mainHeader.getAttribute("aria-expanded")).toBe("false");
  domFireEvent.change(notes("Panino"), { target: { value: "Da scartare" } }); closeChild("Panino");
  domFireEvent.click(parent().getAllByRole("button", { name: /^Personalizza scelta/i })[0]);
  expect((notes("Panino") as HTMLTextAreaElement).value).toBe("Ben caldo");
  if (!child("Panino").queryByRole("button", { name: "Pomodoro escluso" })) domFireEvent.click(child("Panino").getByRole("button", { name: /^Ingredienti/ }));
  expect(child("Panino").getByRole("button", { name: "Pomodoro escluso" })).toBeTruthy();
  domFireEvent.change(notes("Panino"), { target: { value: "Aggiornata" } }); confirmChild("Panino");
  expect(header("Bibita").getAttribute("aria-expanded")).toBe("false");
  expect(onSave).not.toHaveBeenCalled(); domFireEvent.click(parent().getByRole("button", { name: /Aggiorna scelta/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Nota finale", mealSelections: [{ ...line.mealSelections![0], notes: "Aggiornata" }, line.mealSelections![1]] }));
  expect(line).toEqual(original);
});

it("sostituisce direttamente azzerando note e rimozioni della sola fase", () => {
  const alternate = { ...base, id: "altro", name: "Altro panino" };
  const configured = { ...meal, meal: { steps: meal.meal!.steps.map((step, index) => index === 0 ? { ...step, alternatives: [...step.alternatives, { productId: alternate.id, priceCents: 50 }] } : step) } };
  const line = savedLine(); const { onSave } = menuView([base, water, alternate, configured], configured, line);
  show("Portata");
  domFireEvent.click(parent().getByRole("radio", { name: /^Altro panino/ }));
  expect(domScreen.queryByRole("dialog", { name: "Altro panino" })).toBeNull();
  expect(header("Portata").getAttribute("aria-expanded")).toBe("true");
  domFireEvent.click(parent().getByRole("button", { name: /Aggiorna scelta/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Nota finale", mealSelections: [
    { stepId: "portata", productId: "altro", removedIngredientIds: [], notes: "" }, line.mealSelections![1]
  ] }));
});

it("isola lo stesso prodotto in due fasi senza mutare catalogo e altre righe", () => {
  const configured = { ...meal, meal: { steps: meal.meal!.steps.map(step => ({ ...step, alternatives: [{ productId: base.id, priceCents: 0 }] })) } };
  const untouched = savedLine(); const original = structuredClone({ base, untouched });
  const { onSave } = menuView([base, configured], configured);
  choose("Portata", "Panino"); removeTomato("Panino"); confirmChild("Panino");
  choose("Bibita", "Panino"); expect((notes("Panino") as HTMLTextAreaElement).value).toBe("");
  domFireEvent.change(notes("Panino"), { target: { value: "Fredda" } }); confirmChild("Panino");
  domFireEvent.click(parent().getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [
    { stepId: "portata", productId: base.id, removedIngredientIds: ["pomodoro"], notes: "" },
    { stepId: "bibita", productId: base.id, removedIngredientIds: [], notes: "Fredda" }
  ] })); expect({ base, untouched }).toEqual(original);
});

it.each([0, 50, -50])("mostra la variazione %i senza listino figlio o Incluso come prezzo", cents => {
  const configured = { ...meal, meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: base.id, priceCents: cents }] }] } };
  const { onSave } = menuView([base, configured], configured);
  const alternatives = domWithin(parent().getByRole("radiogroup", { name: "Portata" }));
  expect(alternatives.queryByText("Incluso", { exact: true })).toBeNull();
  if (cents) expect(alternatives.getAllByText(new RegExp(`${cents > 0 ? "[+]" : "[-−]"}.*0,50`)).length).toBeGreaterThan(0);
  choose("Portata", "Panino");
  expect(child("Panino").queryAllByText("Incluso", { exact: true }).every(node => node.closest("button")?.hasAttribute("aria-pressed") === true)).toBe(true);
  if (cents) expect(child("Panino").getAllByText(new RegExp(`${cents > 0 ? "[+]" : "[-−]"}.*0,50`)).length).toBeGreaterThan(0);
  confirmChild("Panino");
  expect(parent().getByRole("button", { name: new RegExp(`${cents === 50 ? "12,50" : cents === -50 ? "11,50" : "12,00"}.*Aggiungi al carrello`) })).toBeTruthy();
  expect(onSave).not.toHaveBeenCalled();
});

it("recupera fasi obsolete con conferma esplicita senza mutare la riga", () => {
  const line: IndividualLine = { productId: meal.id, quantity: 2, optionIds: [], notes: "Nota finale", mealSelections: [{ stepId: "fase-rimossa", productId: base.id, removedIngredientIds: [], notes: "" }] };
  const { onSave } = menuView(store.products, meal, line);
  expect(domScreen.getAllByRole("status").some(node => /scelte del Menu non sono/.test(node.textContent ?? ""))).toBe(true);
  choose("Portata", "Panino"); confirmChild("Panino"); choose("Bibita", "Acqua"); confirmChild("Acqua");
  domFireEvent.click(parent().getByRole("button", { name: "Conferma modifica" }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Nota finale", mealSelections: [
    { stepId: "portata", productId: base.id, removedIngredientIds: [], notes: "" }, { stepId: "bibita", productId: water.id, removedIngredientIds: [], notes: "" }
  ] })); expect(line.mealSelections![0].stepId).toBe("fase-rimossa");
});

it("conserva le fasi quando aggiunge un abbinamento del Menu completo", () => {
  const drink = { ...water, id: "birra", name: "Birra" }; const hidden = { ...water, id: "dolce", name: "Dolce" };
  const configured = { ...meal, pairingProductIds: [drink.id] }; const onAdd = vi.fn();
  renderDom(<OperationalMenu store={{ ...store, products: [{ ...base, pairingProductIds: [hidden.id] }, water, drink, hidden, configured] }} preferences={{ avoid: [], busy: false, message: "", authenticated: false, available: true, retry: vi.fn(), save: vi.fn() }} onAdd={onAdd} />);
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Menu pranzo" }));
  choose("Portata", "Panino"); expect(child("Panino").queryByRole("region", { name: "Abbinamenti consigliati" })).toBeNull();
  confirmChild("Panino"); choose("Bibita", "Acqua"); confirmChild("Acqua"); expect(onAdd).not.toHaveBeenCalled();
  domFireEvent.change(parent().getByLabelText("Messaggio opzionale"), { target: { value: "Nota finale" } });
  const pairing = parent().getByRole("region", { name: "Abbinamenti consigliati" });
  expect(header("Bibita").compareDocumentPosition(pairing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(pairing.compareDocumentPosition(parent().getByLabelText("Messaggio opzionale")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(domWithin(pairing).queryByText("Dolce")).toBeNull();
  domFireEvent.click(domWithin(pairing).getByRole("button", { name: "Aggiungi Birra al carrello" }));
  expect(onAdd).toHaveBeenCalledWith({ productId: "birra", quantity: 1, optionIds: [], notes: "" });
  expect((parent().getByLabelText("Messaggio opzionale") as HTMLTextAreaElement).value).toBe("Nota finale");
  domFireEvent.click(parent().getByRole("button", { name: /[0-9].*Aggiungi al carrello/ }));
  expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ productId: meal.id, notes: "Nota finale", mealSelections: expect.any(Array) }));
});

it("chiudere il Menu dopo una conferma figlia non salva note o selezioni", () => {
  const line = savedLine(); const original = structuredClone(line); const { onSave } = menuView(store.products, meal, line);
  domFireEvent.click(parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i }));
  domFireEvent.change(notes("Panino"), { target: { value: "Nuova nota figlia" } }); confirmChild("Panino");
  domFireEvent.change(parent().getByLabelText("Messaggio opzionale"), { target: { value: "Nuova nota" } });
  domFireEvent.click(parent().getByRole("button", { name: "Chiudi personalizzazione" }));
  expect(onSave).not.toHaveBeenCalled(); expect(line).toEqual(original); expect(domScreen.queryByRole("dialog")).toBeNull();
});


it.each(["prodotto rimosso", "prodotto indisponibile", "alternativa rimossa", "fase rimossa"])("impedisce una conferma obsoleta con figlio aperto: %s", change => {
  const line = savedLine(); const original = structuredClone(line); const { onSave, view } = menuView(store.products, meal, line);
  domFireEvent.click(parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i }));
  domFireEvent.change(notes("Panino"), { target: { value: "Bozza da non confermare" } });
  const current: IndividualProduct = change === "fase rimossa" ? { ...meal, meal: { steps: [meal.meal!.steps[1]] } }
    : change === "alternativa rimossa" ? { ...meal, meal: { steps: [{ ...meal.meal!.steps[0], alternatives: [] }, meal.meal!.steps[1]] } } : meal;
  const products = [water, current, ...(change === "prodotto rimosso" ? [] : [{ ...base, available: change !== "prodotto indisponibile" }])];
  view.rerender(<MenuLineEditor store={{ ...store, products }} product={current} line={line} avoid={[]} onSave={onSave} />);
  const openChild = domScreen.queryByRole("dialog", { name: "Panino" });
  if (openChild) {
    const confirm = domWithin(openChild).queryByRole("button", { name: /Aggiungi al menu/i });
    expect(!confirm || (confirm as HTMLButtonElement).disabled).toBe(true);
    domFireEvent.click(domWithin(openChild).getByRole("button", { name: /Chiudi/ }));
  }
  expect(onSave).not.toHaveBeenCalled();
  expect(line).toEqual(original);
  expect(parent().getByRole("button", { name: /^personalizza scelta: Bibita — Acqua$/i })).toBeTruthy();
  const notices = [...parent().queryAllByRole("alert"), ...parent().queryAllByRole("status")];
  expect(notices.some(node => /rimo|eliminat|cambiat|disponibil|scelte/i.test(node.textContent ?? ""))).toBe(true);
  const save = parent().getByRole("button", { name: /Conferma modifica|Aggiorna scelta/ }) as HTMLButtonElement;
  if (change === "fase rimossa") {
    expect(save.disabled).toBe(false); domFireEvent.click(save);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Nota finale", mealSelections: [line.mealSelections![1]] }));
  } else expect(save.disabled).toBe(true);
});

it("richiede correzione esplicita quando un ingrediente rimosso non è più ammesso con figlio aperto", () => {
  const line = savedLine(); const { onSave, view } = menuView(store.products, meal, line);
  domFireEvent.click(parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i }));
  const current = { ...base, ingredients: { pane: 1 }, baseIngredientIds: ["pane"], foodIngredients: [{ id: "pane", name: "Pane" }] };
  view.rerender(<MenuLineEditor store={{ ...store, products: [current, water, meal] }} product={meal} line={line} avoid={[]} onSave={onSave} />);
  const notices = [...domScreen.queryAllByRole("alert"), ...domScreen.queryAllByRole("status")];
  expect(notices.some(node => /rimo|ingredient|cambiat|corregg/i.test(node.textContent ?? ""))).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
  const openChild = domScreen.queryByRole("dialog", { name: "Panino" });
  if (openChild) {
    const confirm = domWithin(openChild).getByRole("button", { name: /Aggiungi al menu/i }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
    domFireEvent.click(confirm);
  }
  expect(onSave).not.toHaveBeenCalled();
  expect(line.mealSelections![0].removedIngredientIds).toEqual(["pomodoro"]);
  domFireEvent.click(parent().getByRole("button", { name: /Conferma modifica|Aggiorna scelta/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Nota finale", mealSelections: [
    { ...line.mealSelections![0], removedIngredientIds: [] }, line.mealSelections![1]
  ] }));
});

it("disabilita la conferma figlia se l'ordinazione viene chiusa durante la bozza", () => {
  const { onSave, view } = menuView(); choose("Portata", "Panino");
  view.rerender(<MenuLineEditor store={{ ...store, acceptingOrders: false }} product={meal} avoid={[]} onSave={onSave} />);
  const dialog = domScreen.queryByRole("dialog", { name: "Panino" });
  if (dialog) {
    const confirm = domWithin(dialog).getByRole("button", { name: /Aggiungi al menu/i }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true); domFireEvent.click(confirm);
  }
  expect(onSave).not.toHaveBeenCalled();
});


it("porta il focus alla fase successiva dopo conferma e al nome dopo annulla", async () => {
  const { onSave } = menuView();
  const outer = domScreen.getByRole("dialog", { name: meal.name });
  const choice = parent().getByRole("radio", { name: /^Panino/ });
  choice.focus();
  domFireEvent.click(choice);
  expect(domScreen.queryByRole("dialog", { name: "Panino" })).toBeNull();
  await domWaitFor(() => expect(document.activeElement).toBe(header("Bibita")));
  const name = parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i });
  name.focus();
  domFireEvent.click(name);
  const close = child("Panino").getByRole("button", { name: /Chiudi/ });
  close.focus();
  domFireEvent.click(close);
  await domWaitFor(() => expect(document.activeElement).toBe(parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i })));
  expect(outer.isConnected).toBe(true);
  expect(domScreen.getByRole("dialog", { name: meal.name })).toBe(outer);
  expect(domScreen.queryByRole("dialog", { name: "Panino" })).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
});

it("restituisce il focus a una fase corrente se il catalogo elimina quella della scheda aperta", async () => {
  const line = savedLine();
  const { onSave, view } = menuView(store.products, meal, line);
  const name = parent().getByRole("button", { name: /^personalizza scelta: Portata — Panino$/i });
  name.focus();
  domFireEvent.click(name);
  const current = { ...meal, meal: { steps: [meal.meal!.steps[1]] } };
  view.rerender(<MenuLineEditor store={{ ...store, products: [base, water, current] }} product={current} line={line} avoid={[]} onSave={onSave} />);
  const openChild = domScreen.queryByRole("dialog", { name: "Panino" });
  if (openChild) {
    const close = domWithin(openChild).getByRole("button", { name: /Chiudi/ });
    close.focus();
    domFireEvent.click(close);
  }
  await domWaitFor(() => expect(document.activeElement).toBe(header("Bibita")));
  expect(document.activeElement?.isConnected).toBe(true);
  expect(domScreen.getByRole("dialog", { name: meal.name }).contains(document.activeElement)).toBe(true);
  expect(onSave).not.toHaveBeenCalled();
});

it("mostra ingredienti soltanto per pizze e panini e aggiorna le rimozioni nel riepilogo", () => {
  const ordinary = { ...water, ingredients: { acqua: 1 }, baseIngredientIds: ["acqua"], foodIngredients: [{ id: "acqua", name: "Acqua naturale" }] };
  menuView([base, ordinary, meal]);
  const alternatives = domWithin(parent().getByRole("radiogroup", { name: "Portata" }));
  expect(alternatives.getByText("Pane, Pomodoro")).toBeTruthy();
  choose("Portata", "Panino"); removeTomato("Panino"); confirmChild("Panino");
  const summary = parent().getByRole("button", { name: /personalizza scelta: Portata/i }).parentElement!;
  expect(domWithin(summary).getByText("Pane", { exact: true })).toBeTruthy();
  expect(domWithin(summary).queryByText(/Pomodoro/)).toBeNull();
  expect(parent().queryByText("Acqua naturale")).toBeNull();
  expect(parent().queryByRole("button", { name: "Panino" })).toBeNull();
});

it("mostra l'impasto consigliato effettivo della pizza e non inventa un impasto per il panino", () => {
  const pizza: IndividualProduct = { ...base, id: "pizza", name: "Pizza", productType: "pizza",
    pizza: { kind: "taste", sourceId: "pizza", recommendedDoughOptionId: "integrale", defaultSelections: [{ optionId: "classico", quantity: 1 }] },
    options: ["classico", "integrale"].map(id => ({ id, name: id === "integrale" ? "Integrale" : "Classico", priceCents: 0, ingredients: {}, pizza: { kind: "dough", sourceId: id } })),
    groups: [{ id: "impasto", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["classico", "integrale"] }] };
  const configured = { ...meal, meal: { steps: [{ ...meal.meal!.steps[0], alternatives: [{ productId: pizza.id, priceCents: 0 }, { productId: base.id, priceCents: 0 }] }] } };
  menuView([pizza, base, configured], configured);
  expect(parent().getByText("Impasto: Integrale")).toBeTruthy();
  expect(parent().queryByText("Impasto: Classico")).toBeNull();
  domFireEvent.click(parent().getByRole("radio", { name: /^Pizza/ }));
  const summary = parent().getByRole("button", { name: /personalizza scelta: Portata/i }).parentElement!;
  expect(domWithin(summary).getByText("Impasto: Integrale")).toBeTruthy();
  expect(domScreen.queryByRole("dialog", { name: "Pizza" })).toBeNull();
});
