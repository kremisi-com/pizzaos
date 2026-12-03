import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { IndividualIngredient, IndividualProduct } from "@pizzaos/domain";
import { MenuPreview } from "../features/catalog/components/menu-preview";
import { previewShortages } from "../features/catalog/preview-availability";

afterEach(cleanup);
const ingredients: IndividualIngredient[] = [
  { id: "bread", name: "Bocconcini", stock: 0 },
  { id: "boat", name: "Barchetta pronta", stock: 0 },
  { id: "extra", name: "Extra facoltativo", stock: 0 },
];
const product = (id: string, recipe: IndividualProduct["ingredients"]): IndividualProduct => ({
  id, name: id, description: "", priceCents: 500, available: true, ingredients: recipe, options: [], allergens: [],
});
const children = [product("Bocconcini", { bread: null }), product("Barchetta", { boat: 1 })];
const meal: IndividualProduct = { ...product("Menu Classico", {}), productType: "meal", meal: {
  steps: [{ id: "starter", name: "Antipastino", alternatives: children.map(child => ({ productId: child.id, priceCents: 0 })) }],
} };

it("mostra Esaurito sotto Mostra fasi e rivela le cause solo aprendo il dettaglio", () => {
  render(<MenuPreview storeId="sede" menu={{ id: "menu", name: "Menu", products: [meal, ...children],
    sections: [{ id: "test", name: "Elementi di test", productIds: [meal.id] }] }} ingredients={ingredients} />);
  const disclosure = screen.getByText("Esaurito", { selector: "summary" });
  const details = disclosure.parentElement!;
  expect(details).not.toHaveAttribute("open");
  expect(details.previousElementSibling).toContainElement(screen.getByText("Mostra fasi"));
  fireEvent.click(disclosure);
  expect(details).toHaveAttribute("open");
  expect(within(details).getByText("Fase Antipastino: nessuna alternativa disponibile.")).toBeVisible();
  expect(within(details).getByText("Magazzino: Bocconcini · Scorta 0")).toBeVisible();
  expect(within(details).getByText("Magazzino: Barchetta pronta · Scorta 0")).toBeVisible();
  fireEvent.click(disclosure);
  expect(details).not.toHaveAttribute("open");
});

it("non dichiara esaurita una fase con almeno un'alternativa disponibile", () => {
  expect(previewShortages(meal, children, ingredients.map(item => item.id === "boat" ? { ...item, stock: 1 } : item))).toEqual([]);
});

it("nei dettagli segnala solo le alternative esaurite anche se la fase resta componibile", () => {
  const menu = { id: "menu", name: "Menu", products: [meal, ...children],
    sections: [{ id: "test", name: "Elementi di test", productIds: [meal.id] }] };
  const stock = ingredients.map(item => item.id === "boat" ? { ...item, stock: 1 } : item);
  const { rerender } = render(<MenuPreview storeId="sede" menu={menu} ingredients={stock} />);
  const phases = screen.getByText("Mostra fasi").parentElement!;
  fireEvent.click(screen.getByText("Mostra fasi"));
  expect(within(phases).getByText("Bocconcini · 0,00 €").closest("li")).toHaveTextContent("Esaurito");
  expect(within(phases).getByText("Barchetta · 0,00 €").closest("li")).not.toHaveTextContent("Esaurito");
  expect(screen.queryByText("Esaurito", { selector: "summary" })).toBeNull();
  rerender(<MenuPreview storeId="sede" menu={menu} ingredients={stock} outOfStockBehavior="allow" />);
  expect(within(phases).queryByText(/Esaurito/)).toBeNull();
});

it("ignora scorte null e gli extra facoltativi esauriti, aggiorna dopo il rifornimento", () => {
  const child = { ...children[0]!, options: [{ id: "extra", name: "Extra", priceCents: 100, ingredients: { extra: 1 } }] };
  expect(previewShortages(child, [child], ingredients)).toMatchObject([{ ingredients: [{ id: "bread" }] }]);
  expect(previewShortages(child, [child], ingredients.map(item => item.id === "bread" ? { ...item, stock: null } : item))).toEqual([]);
});

it.each([false, true])("distingue prodotti disattivati da scorte esaurite, anche nel caso misto %s", mixed => {
  const unavailable = children.map((child, index) => ({ ...child, available: mixed && index === 1 }));
  const stock = ingredients.map(item => ({ ...item, stock: mixed && item.id === "boat" ? 0 : null }));
  render(<MenuPreview storeId="sede" menu={{ id: "menu", name: "Menu", products: [meal, ...unavailable],
    sections: [{ id: "test", name: "Elementi di test", productIds: [meal.id] }] }} ingredients={stock} />);
  fireEvent.click(screen.getByText("Mostra fasi"));
  const phase = screen.getByText("Mostra fasi").parentElement!;
  expect(within(phase).getByText("Bocconcini · 0,00 €").closest("li")).toHaveTextContent("Disattivato");
  expect(within(phase).getByText("Barchetta · 0,00 €").closest("li")).toHaveTextContent(mixed ? "Esaurito" : "Disattivato");
  const summary = screen.getByText(mixed ? "Esaurito" : "Non disponibile", { selector: "summary" });
  fireEvent.click(summary);
  const causes = summary.parentElement!;
  expect(within(causes).getByText("Bocconcini: disponibilità disattivata nel menu.")).toBeVisible();
  if (mixed) {
    expect(within(causes).getByText("Barchetta: ingredienti esauriti (Barchetta pronta).")).toBeVisible();
    expect(within(causes).getByText("Magazzino: Barchetta pronta · Scorta 0")).toBeVisible();
  } else {
    expect(within(causes).getByText("Barchetta: disponibilità disattivata nel menu.")).toBeVisible();
    expect(within(causes).queryByText(/Scorta 0/)).toBeNull();
  }
});

it("rispetta la modalità ordinabile e distingue la disattivazione manuale", () => {
  expect(previewShortages(meal, children, ingredients, true)).toEqual([]);
  expect(previewShortages({ ...children[0]!, available: false }, children, ingredients, true)).toEqual([
    { label: "Disponibilità disattivata nel menu.", ingredients: [] },
  ]);
});

it("Box: controlla inclusi e cardinalità senza bloccare i gruppi facoltativi", () => {
  const box: IndividualProduct = { ...meal, productType: "box", meal: { steps: [
    { ...meal.meal!.steps[0]!, min: 0, max: 1 },
  ] } };
  expect(previewShortages(box, children, ingredients)).toEqual([]);
  expect(previewShortages({ ...box, meal: { steps: [], included: [{ productId: children[0]!.id }] } }, children, ingredients))
    .toMatchObject([{ label: "Sempre incluso: Bocconcini", ingredients: [{ id: "bread" }] }]);
  const required = { ...box, meal: { steps: [{ ...meal.meal!.steps[0]!, min: 2, max: 2, allowRepeat: false }] } };
  const oneAvailable = ingredients.map(item => item.id === "boat" ? { ...item, stock: 1 } : item);
  expect(previewShortages(required, children, oneAvailable)).toMatchObject([{ label: "Fase Antipastino: alternative disponibili insufficienti." }]);
});
