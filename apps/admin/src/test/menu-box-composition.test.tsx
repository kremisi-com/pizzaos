import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualProduct } from "@pizzaos/domain";
import { MenuProductForm } from "../features/catalog/components/menu-product-form";

afterEach(cleanup);
const catalog: IndividualProduct[] = [
  { id: "opener", name: "Apribottiglie", description: "", priceCents: 500, available: true, ingredients: { metal: 1 }, allergens: [], options: [] },
  { id: "lager", name: "Birra chiara", description: "", priceCents: 450, available: true, ingredients: { lagerStock: 1 }, allergens: [], options: [] },
  { id: "amber", name: "Birra ambrata", description: "", priceCents: 600, available: true, ingredients: { amberStock: 1 }, allergens: [], options: [] }
];
function box(): IndividualProduct {
  return { id: "box", productType: "box", name: "Box birre", description: "", priceCents: 1650,
    available: true, allergens: [], ingredients: {}, options: [], meal: { included: [{ productId: "opener" }], steps: [
      { id: "beers", name: "Birre", min: 3, max: 3, allowRepeat: true, alternatives: [{ productId: "lager", priceCents: 100 }, { productId: "amber", priceCents: 0 }] }
    ] } };
}
function setup(initial = box(), products = catalog) {
  let current = initial;
  const changed = vi.fn();
  function Harness() {
    const [product, setProduct] = useState(initial);
    return <MenuProductForm storeId="roma" product={product} index={0} ingredients={[{ id: "warehouse-only", name: "Solo Magazzino", stock: 10 }]}
      products={[product, ...products]} sections={[]} onChange={change => {
        changed(change); setProduct(previous => { current = { ...previous, ...change }; return current; });
      }} onMove={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} onUpload={vi.fn()} />;
  }
  render(<Harness />);
  return { changed, product: () => current };
}
function includedPicker() { return screen.getByRole("button", { name: "Seleziona prodotti per Sempre incluso nella box" }); }
function group() {
  const region = screen.getByRole("region", { name: "Scelte del cliente" });
  const details = region.querySelector("details")!;
  if (!details.open) fireEvent.click(details.querySelector("summary")!);
  return within(region);
}

describe("composizione Box dal catalogo", () => {
  it("distingue contenuto fisso e gruppi senza offrire voci del Magazzino", () => {
    const { changed } = setup();
    expect(screen.getByRole("region", { name: "Scelte del cliente" }).querySelector("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("group", { name: "Sempre incluso nella box" })).toHaveTextContent("Apribottiglie");
    expect(group().getByText("Birre", { selector: "strong" })).toBeVisible();
    expect(group().getByText(/Ripetizioni consentite/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Aggiungi dal Magazzino" })).toBeNull();
    expect(screen.queryByText("Solo Magazzino")).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });
  it("aggiunge inclusi come riferimenti senza copiare ricetta o listino", () => {
    const { product } = setup();
    fireEvent.click(includedPicker());
    fireEvent.click(within(screen.getByRole("group", { name: "Sempre incluso nella box" })).getByRole("checkbox", { name: "Birra ambrata" }));
    expect(product().meal?.included).toEqual([{ productId: "opener" }, { productId: "amber" }]);
    expect(product().ingredients).toEqual({}); expect(product().options).toEqual([]);
    expect(product().meal?.steps).toEqual(box().meal?.steps);
  });
  it("filtra inclusi senza salvare e chiude con Escape restituendo il focus", () => {
    const { changed } = setup(); const trigger = includedPicker(); fireEvent.click(trigger);
    fireEvent.change(screen.getByRole("searchbox", { name: "Cerca prodotti inclusi" }), { target: { value: "inesistente" } });
    expect(within(screen.getByRole("group", { name: "Sempre incluso nella box" })).getByText("Nessun prodotto trovato.")).toBeVisible();
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "Cerca prodotti inclusi" }), { key: "Escape" });
    expect(trigger).toHaveFocus(); expect(changed).not.toHaveBeenCalled();
  });
  it("aggiunge alternative dal catalogo con variazione zero indipendente dal listino", () => {
    const initial = box(); initial.meal!.steps[0].alternatives = [];
    const { product } = setup(initial);
    fireEvent.click(group().getByRole("checkbox", { name: "Birra chiara" }));
    expect(product().meal?.steps[0].alternatives).toEqual([{ productId: "lager", priceCents: 0 }]);
    fireEvent.change(group().getByLabelText("Variazione Birra chiara in euro"), { target: { value: "-0.5" } });
    expect(product().meal?.steps[0].alternatives[0].priceCents).toBe(-50);
    expect(product().options).toEqual([]); expect(catalog[1].name).toBe("Birra chiara");
  });
  it("modifica quantità senza alterare inclusi o altri gruppi", () => {
    const initial = box(); const other = { id: "snacks", name: "Stuzzichini", min: 0, max: 2, allowRepeat: false, alternatives: [] };
    initial.meal!.steps.push(other); const { product } = setup(initial);
    const first = within(screen.getByLabelText("Scelte del cliente").querySelector("details")!);
    fireEvent.click(first.getByText("Birre", { selector: "strong" }).closest("summary")!);
    fireEvent.change(first.getByLabelText("Quantità esatta"), { target: { value: "4" } });
    expect(product().meal?.steps[0]).toMatchObject({ min: 4, max: 4 });
    expect(product().meal?.steps[1]).toEqual(other); expect(product().meal?.included).toEqual(initial.meal?.included);
    fireEvent.change(first.getByLabelText("Quantità richieste"), { target: { value: "range" } });
    fireEvent.change(first.getByLabelText("Quantità minima"), { target: { value: "0" } });
    fireEvent.change(first.getByLabelText("Quantità massima"), { target: { value: "2" } });
    fireEvent.change(first.getByLabelText("Quantità richieste"), { target: { value: "exact" } });
    expect(first.getByLabelText("Quantità esatta")).toHaveValue(null);
    expect(product().meal?.steps[0]).toMatchObject({ min: 0, max: 2 });
  });
  it("rende rimovibili i riferimenti mancanti senza riscrivere prodotti risolti", () => {
    const initial = box(); initial.meal!.steps[0].alternatives.push({ productId: "missing", priceCents: 0 });
    const { product } = setup(initial); fireEvent.click(group().getByRole("button", { name: "Rimuovi riferimento" }));
    expect(product().meal?.steps[0].alternatives).toEqual(box().meal?.steps[0].alternatives);
  });
  it("mantiene aperto un nuovo gruppo dopo la prima alternativa e conserva filtro e apertura al riordino", () => {
    const { product } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi gruppo di scelte" }));
    const region = screen.getByRole("region", { name: "Scelte del cliente" });
    const details = region.querySelectorAll("details")[1];
    const fields = within(details);
    expect(details).toHaveAttribute("open");
    fireEvent.change(fields.getByRole("searchbox", { name: "Cerca prodotti" }), { target: { value: "chiara" } });
    fireEvent.click(fields.getByRole("checkbox", { name: "Birra chiara" }));
    expect(details).toHaveAttribute("open");
    fireEvent.click(fields.getByRole("button", { name: "Sposta gruppo 2 su" }));
    expect(region.querySelectorAll("details")[0]).toBe(details);
    expect(details).toHaveAttribute("open");
    expect(fields.getByRole("searchbox", { name: "Cerca prodotti" })).toHaveValue("chiara");
    expect(product().meal?.steps[0].alternatives).toEqual([{ productId: "lager", priceCents: 0 }]);
    const summary = details.querySelector("summary")!;
    fireEvent.click(summary); expect(details).not.toHaveAttribute("open");
    fireEvent.click(summary); expect(details).toHaveAttribute("open");
    expect(fields.getByRole("searchbox", { name: "Cerca prodotti" })).toHaveValue("chiara");
  });
  it("conserva la vecchia Box finché la riconfigurazione è confermata", () => {
    const initial = { ...box(), meal: undefined, ingredients: { warehouse: 1 }, groups: [{ id: "old", name: "Vecchie scelte", kind: "selection" as const, min: 1, max: 1, optionIds: ["old"] }], options: [{ id: "old", name: "Alternativa precedente", ingredients: { warehouse: 1 }, priceCents: 50 }] };
    const { changed, product } = setup(initial);
    expect(screen.getByRole("region", { name: "Riepilogo box" })).toHaveTextContent("Alternativa precedente");
    fireEvent.click(screen.getByRole("button", { name: "Riconfigura dai prodotti del catalogo" }));
    expect(changed).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(product()).toEqual(initial);
    fireEvent.click(screen.getByRole("button", { name: "Riconfigura dai prodotti del catalogo" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma riconfigurazione" }));
    expect(product()).toMatchObject({ name: initial.name, priceCents: initial.priceCents, meal: { steps: [], included: [] }, ingredients: {}, options: [] });
    expect(screen.getByRole("button", { name: "Aggiungi gruppo di scelte" })).toBeVisible();
  });
});
