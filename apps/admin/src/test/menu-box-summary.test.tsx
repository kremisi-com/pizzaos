import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { IndividualProduct } from "@pizzaos/domain";
import { MenuProductForm } from "../features/catalog/components/menu-product-form";
import { MenuPreview } from "../features/catalog/components/menu-preview";

afterEach(cleanup);

it("mostra prodotti inclusi e relativi allergeni nell’anteprima della Box da catalogo", () => {
  const child: IndividualProduct = { id: "dessert", name: "Dessert", description: "", priceCents: 600,
    available: true, ingredients: { latte: 1 }, allergens: [], options: [] };
  const box: IndividualProduct = { id: "box", productType: "box", name: "Box", description: "", priceCents: 1000,
    available: true, ingredients: {}, allergens: [], options: [], meal: { steps: [], included: [{ productId: child.id }] } };
  render(<MenuPreview storeId="roma" menu={{ id: "menu", name: "Menu", products: [box, child],
    sections: [{ id: "box", name: "Box", productIds: [box.id] }] }}
    ingredients={[{ id: "latte", name: "Latte", stock: 10, food: { contains: ["Latte"], mayContain: [] } }]} />);
  const preview = screen.getByRole("region", { name: "Anteprima menu" });
  expect(preview).toHaveTextContent("Contiene Latte");
  fireEvent.click(within(preview).getByText("Mostra contenuto box", { selector: "summary" }));
  expect(preview).toHaveTextContent("Sempre incluso nella box: Dessert");
  expect(preview).not.toHaveTextContent("6,00");
});

function fixture(): IndividualProduct {
  return { id: "box", productType: "box", name: "Box birre", description: "", priceCents: 1650,
    available: true, ingredients: { opener: 1 }, allergens: [],
    groups: [
      { id: "beer", name: "Birre", kind: "selection", min: 3, max: 3, allowRepeat: true, optionIds: ["lager", "amber"] },
      { id: "snacks", name: "Stuzzichini", kind: "selection", min: 0, max: 2, allowRepeat: false, optionIds: ["snack"] }
    ], options: [
      { id: "lager", name: "Chiara", ingredients: { lager: 1 }, priceCents: 100 },
      { id: "amber", name: "Ambrata", ingredients: { amber: 1 }, priceCents: 0 },
      { id: "snack", name: "Patatine", ingredients: {}, priceCents: 0 }
    ], pairingProductIds: ["dip"] };
}

function setup(initial = fixture()) {
  const change = vi.fn();
  const dip: IndividualProduct = { id: "dip", name: "Salsa consigliata", description: "", priceCents: 300,
    ingredients: {}, allergens: [], options: [], available: true };
  function Harness() {
    const [product, setProduct] = useState(initial);
    return <MenuProductForm storeId="roma" product={product} index={0} products={[product, dip]} sections={[]}
      ingredients={[{ id: "opener", name: "Apribottiglie", stock: 10 }, { id: "lager", name: "Birra chiara", stock: 10 }, { id: "amber", name: "Birra ambrata", stock: 10 }]}
      onChange={next => { change(next); setProduct(previous => ({ ...previous, ...next })); }}
      onClose={vi.fn()} onMove={vi.fn()} onRemove={vi.fn()} onUpload={vi.fn()} />;
  }
  render(<Harness />);
  return { change };
}

it("riepiloga base e supplementi per unità senza inventare un totale o includere gli abbinamenti", () => {
  const { change } = setup();
  const summary = screen.getByRole("region", { name: "Riepilogo box" });
  expect(summary).toHaveTextContent(/16,50/);
  expect(summary).toHaveTextContent("Apribottiglie");
  expect(summary).toHaveTextContent("Birre");
  expect(summary).toHaveTextContent(/3/);
  expect(summary).toHaveTextContent(/ripeti|ripetizion|stessa scelta/i);
  expect(summary).toHaveTextContent(/\+1,00/);
  expect(summary).toHaveTextContent(/per unità/i);
  expect(summary).toHaveTextContent("Stuzzichini");
  expect(summary).toHaveTextContent(/0.*2/);
  expect(summary).not.toHaveTextContent(/17,50|19,50/);
  expect(summary).not.toHaveTextContent("Salsa consigliata");
  expect(summary).not.toHaveTextContent(/pubblicat[ao]/i);
  expect(change).not.toHaveBeenCalled();
});

it("aggiorna il riepilogo dalla bozza locale mentre il prezzo viene modificato", () => {
  setup();
  const input = screen.getByLabelText("Prezzo base in euro");
  fireEvent.change(input, { target: { value: "20" } });
  const summary = screen.getByRole("region", { name: "Riepilogo box" });
  expect(summary).toHaveTextContent(/20,00/);
  expect(summary).not.toHaveTextContent(/16,50/);
});

it("distingue una Box senza supplementi da una con alternative a pagamento", () => {
  const initial = fixture();
  setup({ ...initial, options: initial.options.map(option => ({ ...option, priceCents: 0 })) });
  expect(screen.getByRole("region", { name: "Riepilogo box" })).toHaveTextContent(/nessun supplemento|senza supplementi|supplementi.*0,00/i);
});

it("segnala ingredienti, dosi e alternative irrisolte senza fabbricare dati mancanti", () => {
  const initial = fixture();
  setup({ ...initial, ingredients: { opener: null, unknown: 1 }, groups: [
    { ...initial.groups![0], optionIds: ["lager", "missing"] }
  ] });
  const summary = screen.getByRole("region", { name: "Riepilogo box" });
  expect(summary).toHaveTextContent(/da verificare|mancant|non trovat/i);
  expect(summary).toHaveTextContent(/quantità|dose/i);
  expect(within(summary).queryByText(/1\s*[×x]\s*Apribottiglie/i)).toBeNull();
  expect(summary).not.toHaveTextContent("undefined");
  expect(summary).not.toHaveTextContent("NaN");
});
