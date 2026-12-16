import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualIngredient, MenuDraft } from "@pizzaos/domain";
import { MenuDraftEditor } from "../features/catalog/components/menu-draft-editor";

const inventory: IndividualIngredient[] = [
  { id: "rosetta", name: "Rosetta del Magazzino", stock: 10, food: { contains: ["Glutine"], mayContain: [] } },
  { id: "integrale", name: "Integrale del Magazzino", stock: 10, food: { contains: ["Glutine"], mayContain: ["Sesamo"] } }
];
function initial(): MenuDraft {
  return { id: "menu", name: "Menu", sections: [{ id: "panini", name: "Panini", productIds: ["uno", "due"] }],
    products: ["uno", "due"].map(id => ({ id, name: id, description: "", productType: "sandwich", available: true, priceCents: 800, ingredients: {}, allergens: [], options: [] })),
    sandwichBreadCatalog: { mode: "dedicated", standardBreadId: "rosetta", breads: [
      { id: "rosetta", name: "Rosetta", description: "", priceCents: 100, available: true, inventoryIngredientId: "rosetta" },
      { id: "integrale", name: "Integrale", description: "Pane integrale", priceCents: 250, available: true, inventoryIngredientId: "integrale" }
    ] } };
}
function Harness({ seed = initial() }: { seed?: MenuDraft }) {
  const [draft, setDraft] = useState(seed);
  return <><MenuDraftEditor storeId="sede" draft={draft} ingredients={inventory} onChange={setDraft} onUpload={vi.fn()} />
    <output aria-label="Bozza corrente">{JSON.stringify(draft)}</output></>;
}
const current = () => JSON.parse(screen.getByLabelText("Bozza corrente").textContent ?? "{}") as MenuDraft;
function open() { fireEvent.click(screen.getByRole("button", { name: /^Pane e impasti dei panini/ })); }
afterEach(cleanup);

describe("Pane e impasti comuni nell’admin", () => {
  it("suggerisce il forno per gli impasti pizza e conserva una deroga esplicita al cambio pane",()=>{
    render(<Harness />); open();
    const mode=screen.getByRole("combobox",{name:"Scelta del pane per tutti i panini"});
    const oven=screen.getByRole("checkbox",{name:"I panini occupano un posto nel forno"});
    expect(oven).not.toBeChecked();
    fireEvent.change(mode,{target:{value:"pizza"}});
    expect(oven).toBeChecked();
    fireEvent.click(oven);
    fireEvent.change(mode,{target:{value:"none"}});
    fireEvent.change(mode,{target:{value:"pizza"}});
    expect(oven).not.toBeChecked();
    expect(current().sandwichBreadCatalog?.usesOven).toBe(false);
  });
  it("configura una sola modalità per tutti i panini e conserva i pani inattivi", () => {
    render(<Harness />); open();
    const mode = screen.getByRole("combobox", { name: "Scelta del pane per tutti i panini" });
    expect(within(mode).getAllByRole("option").map(option => option.textContent)).toEqual(["Nessuna scelta", "Tipi di pane dedicati", "Impasti delle pizze"]);
    const saved = structuredClone(current().sandwichBreadCatalog!.breads);
    fireEvent.change(mode, { target: { value: "none" } });
    expect(current().sandwichBreadCatalog!.breads).toEqual(saved);
    expect(screen.queryByRole("region", { name: "Tipi di pane dedicati" })).toBeNull();
    fireEvent.change(mode, { target: { value: "dedicated" } });
    expect(current().sandwichBreadCatalog!.breads).toEqual(saved);
    expect(screen.getAllByRole("textbox", { name: "Nome pane" })).toHaveLength(2);
    expect(screen.queryByLabelText(/Quantità impasto/)).toBeNull();
  });

  it("modifica supplemento e standard senza trasformare i panini in pizze", () => {
    render(<Harness />); open();
    const dedicated = screen.getByRole("region", { name: "Tipi di pane dedicati" });
    fireEvent.change(within(dedicated).getAllByRole("spinbutton", { name: "Supplemento €" })[1], { target: { value: "2" } });
    expect(current().sandwichBreadCatalog!.breads[1].priceCents).toBe(300);
    expect(current().products.every(product => product.productType === "sandwich" && !product.pizza)).toBe(true);
    expect(current().products.every(product => product.groups?.some(group => group.kind === "dough"))).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Integrale standard" }));
    expect(current().sandwichBreadCatalog!.standardBreadId).toBe("integrale");
    expect(current().products.every(product => product.sandwich?.defaultSelections.length === 1)).toBe(true);
  });

  it("riusa il selettore Magazzino ricercabile e aggiorna descrizione e disponibilità", () => {
    render(<Harness />); open();
    fireEvent.click(screen.getByRole("button", { name: "Elemento di magazzino Rosetta" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Cerca elemento di magazzino Rosetta" }), { target: { value: "Integrale" } });
    fireEvent.click(screen.getByRole("button", { name: "Integrale del Magazzino" }));
    expect(current().sandwichBreadCatalog!.breads[0].inventoryIngredientId).toBe("integrale");
    fireEvent.change(screen.getAllByRole("textbox", { name: "Descrizione pane" })[0], { target: { value: "Pane della panetteria" } });
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Disponibile" })[0]);
    expect(current().sandwichBreadCatalog!.breads[0]).toMatchObject({ description: "Pane della panetteria", available: false });
  });

  it("aggiunge e rimuove pani e riusa gli impasti pizza senza campi duplicati", () => {
    render(<Harness />); open();
    fireEvent.click(screen.getByRole("button", { name: "+ Aggiungi pane" }));
    expect(current().sandwichBreadCatalog!.breads).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: /^Rimuovi pane / })[2]);
    expect(current().sandwichBreadCatalog!.breads).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox", { name: "Scelta del pane per tutti i panini" }), { target: { value: "pizza" } });
    expect(current().sandwichBreadCatalog!.mode).toBe("pizza");
    expect(screen.queryByRole("textbox", { name: "Nome pane" })).toBeNull();
    expect(screen.queryByLabelText(/Quantità impasto/)).toBeNull();
    expect(current().sandwichBreadCatalog!.breads).toHaveLength(2);
  });
});
