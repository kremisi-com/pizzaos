import { afterEach, expect, it, vi } from "vitest";
import type { IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { LivePizzaEditor } from "../features/customization";
import { MenuLineEditor } from "../features/menu";

afterEach(cleanupDom);
function fixture(unavailable = false, single = false) {
  const panino: IndividualProduct = { id: "panino", productType: "sandwich", name: "Panino", description: "", priceCents: 800, available: true, allergens: [], ingredients: {},
    sandwich: { defaultSelections: [{ optionId: "bread:classico", quantity: 1 }] },
    options: [{ id: "bread:classico", name: "Classico", priceCents: 0, available: !unavailable, ingredients: {}, sandwich: { sourceId: "classico" } },
      ...(!single ? [{ id: "bread:speciale", name: "Speciale", priceCents: 150, available: true, ingredients: {}, sandwich: { sourceId: "speciale" }, food: { contains: ["Sesamo"], mayContain: [] } }] : [])],
    groups: [{ id: "pane", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["bread:classico", ...(!single ? ["bread:speciale"] : [])] }] };
  const menu: IndividualProduct = { id: "menu", productType: "meal", name: "Menu panino", description: "", priceCents: 1000, available: true, allergens: [], ingredients: {}, options: [],
    meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: "panino", priceCents: 50 }] }] } };
  const store: IndividualStore = { id: "sede", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true, deliveryBands: [], ingredients: [], slots: [], products: [panino, menu] };
  return { panino, menu, store };
}
function standalone(options: { unavailable?: boolean; single?: boolean; line?: IndividualLine } = {}) {
  const { panino, store } = fixture(options.unavailable, options.single); const onSave = vi.fn();
  renderDom(<LivePizzaEditor store={store} product={panino} line={options.line} disabled={false} avoid={[]} onClose={vi.fn()} onSave={onSave} />);
  return { onSave };
}
function expand() {
  const toggle = domScreen.getByRole("button", { name: /^Impasto/ });
  if (toggle.getAttribute("aria-expanded") !== "true") domFireEvent.click(toggle);
}
it("il nuovo panino ha pane standard, Impasto espandibile e nessun Formato o Base", () => {
  const { onSave } = standalone(); expand();
  expect((domScreen.getByRole("radio", { name: "Classico" }) as HTMLInputElement).checked).toBe(true);
  expect(domScreen.queryByRole("button", { name: /^Formato/ })).toBeNull();
  expect(domScreen.queryByRole("button", { name: /^Base/ })).toBeNull();
  const special = domScreen.getByRole("radio", { name: /^Speciale/ });
  expect(special.closest("label")?.textContent).toContain("+1,50");
  expect(domScreen.queryByText("Incluso")).toBeNull(); domFireEvent.click(special);
  expect(domScreen.getByRole("button", { name: "Contiene Sesamo" })).toBeTruthy();
  domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ productId: "panino", selections: [{ optionId: "bread:speciale", quantity: 1 }] }));
});
it("un solo pane utilizzabile non richiede controllo, ma resta nella composizione", () => {
  const { onSave } = standalone({ single: true });
  expect(domScreen.queryByRole("button", { name: /^Impasto/ })).toBeNull();
  domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ selections: [{ optionId: "bread:classico", quantity: 1 }] }));
});
it("una scelta rimossa richiede correzione e conserva note e quantità", () => {
  const line: IndividualLine = { productId: "panino", quantity: 3, notes: "Tagliato", optionIds: [], selections: [{ optionId: "rimosso", quantity: 1 }] };
  const before = structuredClone(line); const { onSave } = standalone({ line });
  expect((domScreen.getByRole("button", { name: /Conferma modifica/ }) as HTMLButtonElement).disabled).toBe(true);
  expand(); domFireEvent.click(domScreen.getByRole("radio", { name: /^Speciale/ }));
  domFireEvent.click(domScreen.getByRole("button", { name: /Conferma modifica/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ quantity: 3, notes: "Tagliato", selections: [{ optionId: "bread:speciale", quantity: 1 }] }));
  expect(line).toEqual(before);
});
it("Menu apre la scelta pane, annulla e conferma prezzo e identificatore", () => {
  const { store, menu } = fixture(); const onSave = vi.fn();
  renderDom(<MenuLineEditor store={store} product={menu} avoid={[]} onSave={onSave} />);
  domFireEvent.click(domScreen.getByRole("button", { name: "Personalizza Menu panino" }));
  const parent = () => domWithin(domScreen.getByRole("dialog", { name: "Menu panino" }));
  domFireEvent.click(parent().getByRole("radio", { name: /^Panino/ }));
  function personalize() {
    domFireEvent.click(parent().getByRole("button", { name: /personalizza scelta/i }));
    const detail = domWithin(domScreen.getByRole("dialog", { name: "Panino" }));
    const toggle = detail.getByRole("button", { name: /^Impasto/ });
    if (toggle.getAttribute("aria-expanded") !== "true") domFireEvent.click(toggle);
    domFireEvent.click(detail.getByRole("radio", { name: /^Speciale/ })); return detail;
  }
  let detail = personalize(); domFireEvent.click(detail.getByRole("button", { name: /Chiudi personalizzazione/ }));
  expect(parent().getByTestId("customization-total-value").textContent).toContain("10,50");
  detail = personalize(); domFireEvent.click(detail.getByRole("button", { name: "Aggiungi al menu" }));
  expect(parent().getByTestId("customization-total-value").textContent).toContain("12,00");
  domFireEvent.click(parent().getByRole("button", { name: /Aggiungi al carrello/ }));
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mealSelections: [expect.objectContaining({ doughOptionId: "bread:speciale" })] }));
});
