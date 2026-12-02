import { beforeEach, expect, it, vi } from "vitest";
import type { IndividualProduct, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { MenuLineEditor, OperationalMenu, useMenuPreferences } from "../features/menu";
const product: IndividualProduct = { id: "acqua", name: "Acqua", description: "Naturale", priceCents: 150, available: true, options: [], ingredients: {}, allergens: [] };
function setup(overrides: Partial<IndividualProduct> = {}, acceptingOrders = true) {
  const onAdd = vi.fn();
  const store: IndividualStore = { id: "roma", name: "Roma", latitude: 0, longitude: 0, acceptingOrders,
    deliveryBands: [], ingredients: [], slots: [], products: [{ ...product, ...overrides }] };
  function Menu() {
    const preferences = useMenuPreferences(undefined, undefined);
    return <OperationalMenu store={store} preferences={preferences} onAdd={onAdd} />;
  }
  renderDom(<Menu />);
  return onAdd;
}
beforeEach(cleanupDom);
it("opens a simple product without notes and adds the selected quantity", () => {
  const onAdd = setup({ maxAvailable: 12, ingredients: { patata: 1 }, foodIngredients: [{ id: "patata", name: "Patata" }] });
  expect(domScreen.queryByText(/Quantità max disponibile/)).toBeNull();
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Acqua" }));
  expect(domScreen.getByRole("dialog", { name: "Acqua" })).toBeTruthy();
  expect(onAdd).not.toHaveBeenCalled();
  expect(domScreen.queryByRole("textbox")).toBeNull();
  const description = domScreen.getByRole("dialog").querySelector("header p")!;
  expect(description.textContent).toBe("Naturale");
  expect(description.nextElementSibling?.textContent).toBe("Patata");
  expect(domScreen.getByRole("button", { name: "Diminuisci quantità Acqua" }).hasAttribute("disabled")).toBe(true);
  domFireEvent.click(domScreen.getByRole("button", { name: "Aumenta quantità Acqua" }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Aumenta quantità Acqua" }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Diminuisci quantità Acqua" }));
  expect(domScreen.getByRole("status", { name: "Quantità Acqua" }).textContent).toBe("2");
  expect(domScreen.getByRole("dialog").textContent).toMatch(/3,00/);
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi" }));
  expect(domScreen.queryByRole("dialog")).toBeNull();
  expect(onAdd).toHaveBeenCalledTimes(1);
  expect(onAdd).toHaveBeenCalledWith({ productId: "acqua", quantity: 2, optionIds: [], notes: "" });
});
it.each([false, true])("blocks the card for unavailable products or closed ordering (%s)", unavailable => {
  const onAdd = setup({ available: !unavailable }, unavailable);
  const button = domScreen.getByRole("button");
  expect((button as HTMLButtonElement).disabled).toBe(true);
  domFireEvent.click(button);
  expect(onAdd).not.toHaveBeenCalled();
});
it("closes the product sheet without adding a line", () => {
  const onAdd = setup();
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Acqua" }));
  domFireEvent.click(domScreen.getByRole("button", { name: "Chiudi personalizzazione" }));
  expect(domScreen.queryByRole("dialog")).toBeNull();
  expect(onAdd).not.toHaveBeenCalled();
});

it("keeps existing notes and choices while editing quantity within the line limit", () => {
  const onSave = vi.fn();
  const store: IndividualStore = { id: "roma", name: "Roma", latitude: 0, longitude: 0, acceptingOrders: true,
    deliveryBands: [], ingredients: [], slots: [], products: [product] };
  const line = { productId: product.id, quantity: 99, optionIds: [], notes: "Nota esistente" };
  renderDom(<MenuLineEditor store={store} product={product} line={line} avoid={[]} onSave={onSave} />);
  domFireEvent.click(domScreen.getByRole("button", { name: "Modifica Acqua" }));
  expect(domScreen.queryByRole("textbox")).toBeNull();
  domFireEvent.click(domScreen.getByRole("button", { name: "Aumenta quantità Acqua" }));
  expect(domScreen.getByRole("button", { name: "Aumenta quantità Acqua" }).hasAttribute("disabled")).toBe(true);
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiorna scelta" }));
  expect(onSave).toHaveBeenCalledWith({ ...line, quantity: 100 });
  expect(line.quantity).toBe(99);
});
