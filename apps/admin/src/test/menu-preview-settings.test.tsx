import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { materializePizzaMenu } from "@pizzaos/domain";
import type { MenuDraft, PizzaComponent, PizzaFormula } from "@pizzaos/domain";
import { MenuPreview } from "../features/catalog/components/menu-preview";

const methods = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
beforeAll(() => Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
  close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } },
}));
afterEach(cleanup);
afterAll(() => {
  for (const name of ["showModal", "close"]) {
    if (methods[name]) Object.defineProperty(HTMLDialogElement.prototype, name, methods[name]);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

const component = (id: string, priceCents = 0): PizzaComponent => ({
  id, name: id, description: `Descrizione ${id}`, priceCents, available: true, ingredients: {},
});
const formula: PizzaFormula = {
  id: "custom", name: "Combinazione", description: "La tua combinazione", priceCents: 700, available: true,
  standardDoughId: "Classico", standardBaseId: "", standardFormatId: "Tonda",
  doughIds: ["Classico", "Integrale"], baseIds: [], formatIds: ["Tonda"], toppingIds: [], extraOffer: { quota: 2, percent: 30 },
};
function menu(): MenuDraft {
  return materializePizzaMenu({ id: "menu", name: "Menu di prova", products: [],
    sections: [{ id: "pizze", name: "Pizze", productIds: ["margherita", "custom"] }],
    pizzaCatalog: { doughs: [component("Classico", 100), { ...component("Integrale", 250), available: false }],
      formats: [component("Tonda")], bases: [], toppings: [],
      tastes: [{ ...formula, id: "margherita", name: "Margherita", includedToppingIds: [] }],
      formulas: [formula], defaults: { doughId: "Classico", baseId: "", formatId: "Tonda" }, customEnabled: true },
    sandwichBreadCatalog: { mode: "dedicated", standardBreadId: "Pane", breads: [
      { ...component("Pane", 100), inventoryIngredientId: "pane" },
      { ...component("Pane speciale", 200), inventoryIngredientId: "speciale" },
    ] },
  });
}
function preview(value = menu()) { return <MenuPreview menu={value} storeId="sede" ingredients={[]} />; }

it("rimuove le liste di ogni pizza e conserva gli allergeni nel dettaglio", () => {
  const { container } = render(preview());
  for (const article of container.querySelectorAll("article")) {
    expect(article.querySelector("details ul")).toBeNull();
    fireEvent.click(within(article).getByText("Dettagli e scelte"));
    expect(within(article).getByText("Allergeni")).toBeVisible();
  }
  expect(screen.getAllByRole("button", { name: "Impasti e Formati" })).toHaveLength(1);
});

it("apre riepiloghi consultabili con standard, supplementi e condizioni, poi ripristina il focus", () => {
  render(preview());
  expect(screen.queryByRole("dialog")).toBeNull();
  const trigger = screen.getByRole("button", { name: "Impasti e Formati" });
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Impasti e Formati" });
  expect(within(dialog).getByText("Classico").closest("li")).toHaveTextContent("Standard · 0,00 €");
  expect(within(dialog).getByText("Integrale").closest("li")).toHaveTextContent("1,50 € · Non disponibile");
  expect(within(dialog).getByText("Descrizione Integrale")).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Chiudi" }));
  expect(trigger).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Pane e impasti dei panini" }));
  const bread = screen.getByRole("dialog");
  expect(within(bread).getByText("Pane speciale").closest("li")).toHaveTextContent("1,00 €");
  fireEvent.click(within(bread).getByRole("button", { name: "Chiudi" }));
  fireEvent.click(screen.getByRole("button", { name: "Pizza custom" }));
  const custom = screen.getByRole("dialog");
  expect(within(custom).getByText("La tua combinazione")).toBeVisible();
  expect(custom).toHaveTextContent("7,00 €");
  expect(custom).toHaveTextContent("30% di sconto sui 2 extra più costosi");
  expect(within(custom).queryByRole("textbox")).toBeNull();
});

it("nasconde configurazioni vuote o disattivate anche se conservano dati", () => {
  const value = menu();
  const { rerender } = render(preview({ ...value, pizzaCatalog: { ...value.pizzaCatalog!, customEnabled: false },
    sandwichBreadCatalog: { ...value.sandwichBreadCatalog!, mode: "none" } }));
  expect(screen.queryByRole("button", { name: "Pizza custom" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Pane e impasti dei panini" })).toBeNull();
  rerender(preview({ ...value, pizzaCatalog: { ...value.pizzaCatalog!, doughs: [], formats: [], formulas: [] },
    sandwichBreadCatalog: { mode: "dedicated", breads: [] } }));
  expect(screen.queryByRole("button")).toBeNull();
  rerender(preview({ ...value, pizzaCatalog: undefined, sandwichBreadCatalog: { mode: "pizza", breads: [] } }));
  expect(screen.queryByRole("button")).toBeNull();
});

it("riusa gli impasti pizza per i panini e aggiorna il riepilogo al cambio del menu visualizzato", () => {
  const value = menu();
  const { rerender } = render(preview({ ...value, sandwichBreadCatalog: { mode: "pizza", breads: [] } }));
  fireEvent.click(screen.getByRole("button", { name: "Pane e impasti dei panini" }));
  expect(within(screen.getByRole("dialog")).getByText("Integrale")).toBeVisible();
  rerender(preview({ ...value, sandwichBreadCatalog: { mode: "pizza", breads: [] },
    pizzaCatalog: { ...value.pizzaCatalog!, doughs: [component("Nuovo impasto")] } }));
  expect(within(screen.getByRole("dialog")).getByText("Nuovo impasto")).toBeVisible();
  expect(within(screen.getByRole("dialog")).queryByText("Integrale")).toBeNull();
  rerender(preview({ ...value, id: "altro-menu" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
