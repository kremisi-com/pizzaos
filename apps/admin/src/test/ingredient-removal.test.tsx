import { afterEach, describe, expect, it, vi } from "vitest";
import type { IngredientRemovalApi, IngredientRemovalPlan, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { IngredientRemovalDialog } from "../features/individual-ordering/components/ingredient-removal-dialog";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";
import type { ComponentProps } from "react";

const store: IndividualStore = { id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [] };
function plan(): IngredientRemovalPlan {
  return { revision: "opaque-revision", ingredient: { id: "pomodoro", name: "Pomodoro", stock: 5 },
    replacements: [{ id: "zucchine", name: "Zucchine", stock: 10 }],
    targets: [{ id: "published", menuId: "pranzo", menuName: "Pranzo", published: true, name: "Panino", productNames: ["Panino"], replacementOnly: false },
      { id: "draft", menuId: "sera", menuName: "Sera", published: false, name: "Classico", productNames: ["Margherita", "Marinara"], replacementOnly: true }] };
}
function fixture(value = plan(), mount = true) {
  const previewIngredientRemoval = vi.fn<IngredientRemovalApi["previewIngredientRemoval"]>().mockResolvedValue(value);
  const removeIngredient = vi.fn<IngredientRemovalApi["removeIngredient"]>().mockResolvedValue(store);
  const onRemoved = vi.fn(); const onClose = vi.fn();
  const render = () => renderDom(<IngredientRemovalDialog api={{ previewIngredientRemoval, removeIngredient }} storeId="roma" ingredientId="pomodoro" onRemoved={onRemoved} onClose={onClose} />);
  if (mount) render();
  return { previewIngredientRemoval, removeIngredient, onRemoved, onClose, render };
}
afterEach(cleanupDom);
const confirm = () => domScreen.getByRole<HTMLButtonElement>("button", { name: "Conferma eliminazione" });
async function choose() {
  domFireEvent.change(await domScreen.findByLabelText("Azione Panino"), { target: { value: "remove" } });
  domFireEvent.change(domScreen.getByLabelText("Azione Classico"), { target: { value: "replace" } });
  domFireEvent.change(domScreen.getByLabelText("Sostituisci in Classico"), { target: { value: "zucchine" } });
}

describe("dialog eliminazione ingrediente", () => {
  it("mostra il piano e richiede tutte le scelte senza preselezionare sostituti", async () => {
    const f = fixture();
    await domScreen.findByRole("dialog", { name: "Elimina ingrediente" });
    const ordinary = await domScreen.findByLabelText<HTMLSelectElement>("Azione Panino");
    expect(ordinary.value).toBe(""); expect(confirm().disabled).toBe(true);
    expect(domScreen.getByLabelText<HTMLSelectElement>("Azione Classico").value).toBe("");
    domFireEvent.change(ordinary, { target: { value: "remove" } });
    domFireEvent.change(domScreen.getByLabelText("Azione Classico"), { target: { value: "replace" } });
    expect(domScreen.getByLabelText<HTMLSelectElement>("Sostituisci in Classico").value).toBe("");
    expect(confirm().disabled).toBe(true);
    domFireEvent.change(domScreen.getByLabelText("Sostituisci in Classico"), { target: { value: "zucchine" } });
    expect(confirm().disabled).toBe(false);
    expect(f.previewIngredientRemoval).toHaveBeenCalledWith("roma", "pomodoro"); expect(f.removeIngredient).not.toHaveBeenCalled();
  });
  it("non offre rimozione per un collegamento impasto", async () => {
    fixture(); const action = await domScreen.findByLabelText<HTMLSelectElement>("Azione Classico");
    expect(Array.from(action.options).some(option => option.value === "remove" && !option.disabled)).toBe(false);
  });
  it.each(["button", "escape"])("annulla senza mutazioni con %s", async method => {
    const f = fixture(); await choose();
    if (method === "button") domFireEvent.click(domScreen.getByRole("button", { name: "Annulla" }));
    else {
      const dialog = domScreen.getByRole("dialog", { name: "Elimina ingrediente" });
      domFireEvent.keyDown(dialog, { key: "Escape" });
      domFireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
    }
    expect(f.onClose).toHaveBeenCalledTimes(1); expect(f.removeIngredient).not.toHaveBeenCalled(); expect(f.onRemoved).not.toHaveBeenCalled();
  });
  it("trasmette revisione e scelte esatte ed espone la sede restituita", async () => {
    const f = fixture(); await choose(); domFireEvent.click(confirm());
    await domWaitFor(() => expect(f.onRemoved).toHaveBeenCalledWith(store));
    expect(f.removeIngredient).toHaveBeenCalledWith("roma", "pomodoro", { revision: "opaque-revision", choices: [{ targetId: "published", replacementId: null }, { targetId: "draft", replacementId: "zucchine" }] });
  });
  it("offre Riprova dopo un errore di caricamento", async () => {
    const f = fixture(plan(), false); f.previewIngredientRemoval.mockRejectedValueOnce(new Error("Caricamento non riuscito")); f.render();
    domFireEvent.click(await domScreen.findByRole("button", { name: "Riprova" }));
    await domScreen.findByLabelText("Azione Panino"); expect(f.previewIngredientRemoval).toHaveBeenCalledTimes(2);
  });
  it("conserva le scelte dopo errore di conferma e consente il nuovo tentativo", async () => {
    const f = fixture(); f.removeIngredient.mockRejectedValueOnce(new Error("Salvataggio non riuscito"));
    await choose(); domFireEvent.click(confirm()); await domScreen.findByText("Salvataggio non riuscito");
    expect(domScreen.getByLabelText<HTMLSelectElement>("Azione Panino").value).toBe("remove");
    expect(domScreen.getByLabelText<HTMLSelectElement>("Sostituisci in Classico").value).toBe("zucchine");
    domFireEvent.click(confirm()); await domWaitFor(() => expect(f.onRemoved).toHaveBeenCalledTimes(1)); expect(f.removeIngredient).toHaveBeenCalledTimes(2);
  });
  it("blocca duplicati e chiusura durante la conferma", async () => {
    const f = fixture(); let finish: ((value: IndividualStore) => void) | undefined;
    f.removeIngredient.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    await choose(); const submit = confirm(); domFireEvent.click(submit); domFireEvent.click(submit);
    domFireEvent.click(domScreen.getByRole("button", { name: "Annulla" }));
    const dialog = domScreen.getByRole("dialog", { name: "Elimina ingrediente" });
    domFireEvent.keyDown(dialog, { key: "Escape" });
    domFireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
    expect(f.removeIngredient).toHaveBeenCalledTimes(1); expect(f.onClose).not.toHaveBeenCalled(); expect(submit.disabled).toBe(true);
    finish?.(store); await domWaitFor(() => expect(f.onRemoved).toHaveBeenCalledWith(store));
  });
  it("permette di ricaricare il piano dopo un conflitto senza ripetere la mutazione", async () => {
    const f = fixture();
    f.removeIngredient.mockRejectedValueOnce(Object.assign(new Error("Il menu è cambiato"), { code: "revision_conflict" }));
    await choose(); domFireEvent.click(confirm()); await domScreen.findByText("Il menu è cambiato");
    expect(domScreen.getByLabelText<HTMLSelectElement>("Azione Panino").value).toBe("remove");
    f.previewIngredientRemoval.mockResolvedValueOnce({ ...plan(), revision: "new-revision" });
    domFireEvent.click(domScreen.getByRole("button", { name: /ricarica/i }));
    await domWaitFor(() => expect(f.previewIngredientRemoval).toHaveBeenCalledTimes(2));
    expect(f.removeIngredient).toHaveBeenCalledTimes(1); expect(f.onRemoved).not.toHaveBeenCalled();
  });
  it("consente eliminazione di un ingrediente inutilizzato", async () => {
    const f = fixture({ ...plan(), targets: [] }); await domWaitFor(() => expect(confirm().disabled).toBe(false));
    domFireEvent.click(confirm()); await domWaitFor(() => expect(f.onRemoved).toHaveBeenCalledWith(store));
    expect(f.removeIngredient).toHaveBeenCalledWith("roma", "pomodoro", { revision: "opaque-revision", choices: [] });
  });
  it("spiega che l'extra automatico scompare dall'offerta e le scelte riguardano le ricette", async () => {
    const current = plan();
    fixture({ ...current, ingredient: { ...current.ingredient, extra: { enabled: true, priceCents: 150, dose: 2 } } });
    await domScreen.findByLabelText("Azione Panino");
    const dialog = domScreen.getByRole("dialog", { name: "Elimina ingrediente" });
    const notice = Array.from(dialog.querySelectorAll("p")).find(paragraph => /extra/i.test(paragraph.textContent ?? ""));
    expect(notice?.textContent).toContain("Pomodoro non sarà più proposto ai clienti");
    expect(notice?.textContent).toMatch(/ricette/i);
  });
});

function configurationFixture() {
  const initial: IndividualStore = { ...store, address: "Via Roma 1", configurationRevision: "before-removal",
    ingredients: [{ id: "pomodoro", name: "Pomodoro", stock: 5 }, { id: "zucchine", name: "Zucchine", stock: 10 }],
    products: [{ id: "panino", productType: "product", name: "Panino", description: "", priceCents: 800, available: true, allergens: [], ingredients: { pomodoro: 2 }, options: [] }] };
  const canonical: IndividualStore = { ...initial, configurationRevision: "after-removal", ingredients: [initial.ingredients[1]],
    products: [{ ...initial.products[0], ingredients: { zucchine: 2 } }] };
  const previewIngredientRemoval = vi.fn<IngredientRemovalApi["previewIngredientRemoval"]>().mockResolvedValue({ ...plan(), targets: [plan().targets[0]] });
  const removeIngredient = vi.fn<IngredientRemovalApi["removeIngredient"]>().mockResolvedValue(canonical);
  const onSave = vi.fn<ComponentProps<typeof StoreConfiguration>["onSave"]>().mockImplementation(async draft => ({ ...draft, configurationRevision: "next-save" }));
  const onIngredientRemoved = vi.fn();
  const render = () => renderDom(<StoreConfiguration store={initial} isNew={false} section="inventory" busy={false}
    onSearchAddress={async () => []} onSave={onSave} ingredientRemovalApi={{ previewIngredientRemoval, removeIngredient }} onIngredientRemoved={onIngredientRemoved} />);
  return { initial, canonical, onSave, onIngredientRemoved, previewIngredientRemoval, removeIngredient, render };
}
const removalButton = () => domScreen.getAllByRole<HTMLButtonElement>("button", { name: "Rimuovi ingrediente" })[0];

describe("integrazione eliminazione ingredienti nel Magazzino", () => {
  it("apre il dialog senza autosalvare e mantiene il risultato canonico nel salvataggio successivo", async () => {
    const f = configurationFixture(); f.render(); domFireEvent.click(removalButton());
    await domScreen.findByRole("dialog", { name: "Elimina ingrediente" });
    const action = await domScreen.findByLabelText("Azione Panino");
    domFireEvent.change(action, { target: { value: "replace" } });
    domFireEvent.change(domScreen.getByLabelText("Sostituisci in Panino"), { target: { value: "zucchine" } });
    expect(f.onSave).not.toHaveBeenCalled(); expect(f.removeIngredient).not.toHaveBeenCalled();
    domFireEvent.click(confirm());
    await domWaitFor(() => expect(f.onIngredientRemoved).toHaveBeenCalledWith(f.canonical));
    expect(domScreen.queryByLabelText("Scorta Pomodoro")).toBeNull();
    expect(domScreen.queryByRole("dialog")).toBeNull(); expect(f.onSave).not.toHaveBeenCalled();
    const stock = domScreen.getByLabelText("Scorta Zucchine");
    domFireEvent.change(stock, { target: { value: "12" } }); domFireEvent.blur(stock);
    await domWaitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    const [submitted, baseline] = f.onSave.mock.calls[0];
    expect(submitted.configurationRevision).toBe("after-removal");
    expect(submitted.products).toEqual(f.canonical.products);
    expect(submitted.ingredients.map(item => item.id)).toEqual(["zucchine"]);
    expect(submitted.ingredients[0].stock).toBe(12);
    expect(baseline).toEqual(f.canonical);
  });
  it("non apre l'eliminazione con modifiche locali o un autosalvataggio pendente", async () => {
    const f = configurationFixture(); let complete: ((value: IndividualStore) => void) | undefined;
    f.onSave.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    f.render(); const stock = domScreen.getByLabelText("Scorta Zucchine");
    domFireEvent.change(stock, { target: { value: "12" } });
    expect(removalButton().disabled).toBe(true); domFireEvent.click(removalButton());
    expect(f.previewIngredientRemoval).not.toHaveBeenCalled(); expect(f.onSave).not.toHaveBeenCalled();
    domFireEvent.blur(stock); await domWaitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(removalButton().disabled).toBe(true); domFireEvent.click(removalButton()); expect(f.previewIngredientRemoval).not.toHaveBeenCalled();
    complete?.({ ...f.onSave.mock.calls[0][0], configurationRevision: "saved-stock" });
    await domWaitFor(() => expect(removalButton().disabled).toBe(false));
    domFireEvent.click(removalButton()); await domScreen.findByRole("dialog", { name: "Elimina ingrediente" });
    expect(f.previewIngredientRemoval).toHaveBeenCalledTimes(1);
  });
  it("mantiene bloccata l'eliminazione dopo un autosalvataggio fallito fino a Riprova salvataggio riuscito", async () => {
    const f = configurationFixture(); f.onSave.mockResolvedValueOnce(false); f.render();
    const stock = domScreen.getByLabelText("Scorta Zucchine");
    domFireEvent.change(stock, { target: { value: "12" } }); domFireEvent.blur(stock);
    const retry = await domScreen.findByRole("button", { name: "Riprova salvataggio" });
    expect(removalButton().disabled).toBe(true); domFireEvent.click(removalButton());
    expect(f.previewIngredientRemoval).not.toHaveBeenCalled();
    domFireEvent.click(retry); await domWaitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    await domWaitFor(() => expect(removalButton().disabled).toBe(false));
    domFireEvent.click(removalButton()); await domScreen.findByRole("dialog", { name: "Elimina ingrediente" });
    expect(f.previewIngredientRemoval).toHaveBeenCalledTimes(1);
  });
});
