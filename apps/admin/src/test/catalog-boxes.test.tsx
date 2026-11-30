import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualProduct } from "@pizzaos/domain";
import { MenuProductForm } from "../features/catalog/components/menu-product-form";

afterEach(cleanup);
function child(id: string, changes: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id, name: id, description: "", available: true, priceCents: 900, ingredients: {}, allergens: [], options: [], productType: "product", ...changes };
}
function box(): IndividualProduct {
  return child("Box birre", { id: "box", productType: "box", priceCents: 1000, meal: { included: [{ productId: "apribottiglie" }], steps: [{
    id: "birre", name: "Birre", min: 3, max: 3, allowRepeat: true,
    alternatives: [{ productId: "chiara", priceCents: 50 }, { productId: "ambrata", priceCents: 0 }]
  }] } });
}
function setup(initial = box()) {
  let current = initial; const changed = vi.fn();
  const products = [child("chiara"), child("ambrata"), child("apribottiglie"), child("panino", { productType: "sandwich" }), child("altro-menu", { productType: "meal", meal: { steps: [] } }), child("altra-box", { productType: "box", meal: { steps: [], included: [] } })];
  const original = structuredClone(products);
  function Harness() {
    const [product, setProduct] = useState(initial);
    return <MenuProductForm storeId="roma" index={0} product={product} products={[...products, product]} sections={[]}
      ingredients={[{ id: "magazzino", name: "Voce solo Magazzino", stock: 8 }]}
      onChange={change => { changed(change); setProduct(previous => { current = { ...previous, ...change }; return current; }); }}
      onMove={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} onUpload={vi.fn()} />;
  }
  render(<Harness />); return { changed, current: () => current, products, original };
}
function openChoices() {
  const region = screen.getByRole("region", { name: "Scelte del cliente" });
  const summary = within(region).getByText("Birre", { selector: "strong" }).closest("summary")!;
  fireEvent.click(summary); return within(summary.closest("details")!);
}

describe("Box da catalogo: MenuProductForm pubblico", () => {
  it("mostra inclusi e regole senza normalizzare il prodotto alla visualizzazione", () => {
    const { changed } = setup();
    expect(screen.getByRole("group", { name: "Sempre incluso nella box" })).toHaveTextContent("apribottiglie");
    const summary = screen.getByRole("region", { name: "Riepilogo box" });
    expect(summary).toHaveTextContent("apribottiglie"); expect(summary).toHaveTextContent("chiara");
    expect(changed).not.toHaveBeenCalled();
  });
  it("cerca prodotti di catalogo e conserva inclusi, nomi e variazioni quando aggiunge un'alternativa", () => {
    const { current, products, original } = setup(); const group = openChoices();
    fireEvent.change(group.getByRole("searchbox", { name: "Cerca prodotti" }), { target: { value: "panino" } });
    expect(group.queryByRole("checkbox", { name: "chiara" })).toBeNull();
    fireEvent.click(group.getByRole("checkbox", { name: "panino" }));
    fireEvent.change(group.getByLabelText("Variazione panino in euro"), { target: { value: "-0.5" } });
    expect(current().meal!.included).toEqual([{ productId: "apribottiglie" }]);
    expect(current().meal!.steps[0].alternatives).toEqual([
      { productId: "chiara", priceCents: 50 }, { productId: "ambrata", priceCents: 0 }, { productId: "panino", priceCents: -50 }
    ]);
    expect(products).toEqual(original);
  });
  it("edita quantità e ripetizioni senza cambiare alternative o inclusi", () => {
    const { current } = setup(); const group = openChoices();
    fireEvent.change(group.getByLabelText("Quantità esatta", { exact: true }), { target: { value: "4" } });
    fireEvent.click(group.getByRole("checkbox", { name: "Consenti più unità della stessa scelta" }));
    expect(current().meal!.steps[0]).toMatchObject({ min: 4, max: 4, allowRepeat: false, alternatives: box().meal!.steps[0].alternatives });
    expect(current().meal!.included).toEqual(box().meal!.included);
  });
  it("seleziona gli inclusi solo da prodotti ammessi senza usare voci Magazzino", () => {
    const { current } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Seleziona prodotti per Sempre incluso nella box" }));
    const included = within(screen.getByRole("group", { name: "Sempre incluso nella box" }));
    expect(included.queryByRole("checkbox", { name: "Voce solo Magazzino" })).toBeNull();
    expect(included.queryByRole("checkbox", { name: "altro-menu" })).toBeNull();
    expect(included.queryByRole("checkbox", { name: "altra-box" })).toBeNull();
    expect(included.queryByRole("checkbox", { name: "Box birre" })).toBeNull();
    fireEvent.click(included.getByRole("checkbox", { name: "panino" }));
    expect(current().meal!.included).toEqual([{ productId: "apribottiglie" }, { productId: "panino" }]);
  });
  it("conserva la Box precedente fino a conferma esplicita della riconfigurazione", () => {
    const legacy = box(); delete legacy.meal; legacy.ingredients = { magazzino: 2 };
    legacy.options = [{ id: "vecchia", name: "Vecchia scelta", priceCents: 50, ingredients: { magazzino: 1 } }];
    const { changed, current } = setup(legacy);
    fireEvent.click(screen.getByRole("button", { name: "Riconfigura dai prodotti del catalogo" }));
    expect(changed).not.toHaveBeenCalled(); expect(current()).toEqual(legacy);
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Riconfigura dai prodotti del catalogo" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma riconfigurazione" }));
    expect(current()).toMatchObject({ name: legacy.name, priceCents: legacy.priceCents, ingredients: {}, options: [], meal: { steps: [], included: [] } });
  });
});
