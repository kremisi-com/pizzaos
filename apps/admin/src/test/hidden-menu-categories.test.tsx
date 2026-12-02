import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualProduct, MenuDraft } from "@pizzaos/domain";
import { MenuDraftEditor } from "../features/catalog/components/menu-draft-editor";
import { MenuPreview } from "../features/catalog/components/menu-preview";

afterEach(cleanup);
function product(id: string): IndividualProduct {
  return { id, name: id, description: "", priceCents: 500, available: true, ingredients: {}, allergens: [], options: [], productType: "product" };
}
function draft(): MenuDraft {
  return { id: "menu", name: "Menu", products: [product("Componente"), product("Condiviso"), product("Bibita")], sections: [
    { id: "componenti", name: "Componenti", description: "Descrizione componenti", productIds: ["Componente", "Condiviso"] },
    { id: "bibite", name: "Bibite", description: "Descrizione bibite", productIds: ["Bibita", "Condiviso"] }
  ] };
}
function setup(initial = draft()) {
  let current = initial;
  const changed = vi.fn();
  function Harness() {
    const [value, setValue] = useState(initial);
    return <MenuDraftEditor storeId="roma" draft={value} ingredients={[]} onUpload={vi.fn()} onChange={next => { current = next; changed(next); setValue(next); }} />;
  }
  render(<Harness />);
  return { current: () => current, changed };
}

describe("categorie nascoste: confini pubblici admin", () => {
  it.each([true, false])("mostra il prodotto richiesto dagli utilizzi anche fuori dalle categorie visibili (categoria presente: %s)", categoryPresent => {
    const menu = draft();
    if (categoryPresent) menu.sections[0].hidden = true;
    else menu.sections = menu.sections.slice(1);
    render(<MenuPreview storeId="roma" menu={menu} ingredients={[]} focusedProductId="Componente" />);
    expect(screen.getByText("Componente").closest("article")).toHaveFocus();
    expect(screen.queryByLabelText("Nome prodotto 1")).not.toBeInTheDocument();
  });
  it("parte visibile e cambia solo la categoria selezionata tramite onChange", () => {
    const initial = draft(); const original = structuredClone(initial); const { current, changed } = setup(initial);
    expect(screen.getByRole("switch", { name: "Nascondi categoria Componenti" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("button", { name: "Bibite" }));
    expect(screen.getByRole("switch", { name: "Nascondi categoria Bibite" })).toHaveAttribute("aria-checked", "false");
    fireEvent.click(screen.getByRole("button", { name: "Componenti" }));
    const toggle = screen.getByRole("switch", { name: "Nascondi categoria Componenti" });
    fireEvent.click(toggle);
    expect(changed).toHaveBeenCalledOnce();
    expect(current()).toEqual({ ...original, sections: [{ ...original.sections[0], hidden: true }, original.sections[1]] });
    expect(initial).toEqual(original);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("heading", { name: "Componenti" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Descrizione" })).toBeVisible();
  });

  it("mette il controllo subito dopo Modifica nome e permette di ripristinare la visibilità", () => {
    const initial = draft(); initial.sections[0].hidden = true;
    const { current } = setup(initial);
    const toggle = screen.getByRole("switch", { name: "Nascondi categoria Componenti" });
    const rename = screen.getAllByRole("button", { name: "Modifica nome" })[0];
    const controls = Array.from(rename.parentElement!.querySelectorAll("button,[role=switch]"));
    expect(controls.indexOf(toggle)).toBe(controls.indexOf(rename) + 1);
    toggle.focus(); expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(current().sections[0].hidden).not.toBe(true);
    expect(current().products).toEqual(initial.products);
    expect(current().sections[1]).toEqual(initial.sections[1]);
  });

  it("ometta categorie e card esclusivamente nascoste, conservando il prodotto in una categoria visibile", () => {
    const menu = draft(); menu.sections[0].hidden = true;
    render(<MenuPreview storeId="roma" menu={menu} ingredients={[]} />);
    const preview = within(screen.getByRole("region", { name: "Anteprima menu" }));
    expect(preview.queryByText("Componenti", { exact: true })).toBeNull();
    expect(preview.queryByText("Descrizione componenti")).toBeNull();
    expect(preview.queryByText("Componente", { exact: true })).toBeNull();
    expect(preview.getByText("Condiviso", { exact: true })).toBeVisible();
    expect(preview.getByText("Bibita", { exact: true })).toBeVisible();
  });

  it("non usa la lista completa come fallback quando tutte le categorie sono nascoste", () => {
    const menu = draft(); menu.sections = menu.sections.map(section => ({ ...section, hidden: true }));
    render(<MenuPreview storeId="roma" menu={menu} ingredients={[]} />);
    const preview = within(screen.getByRole("region", { name: "Anteprima menu" }));
    for (const value of ["Componenti", "Bibite", "Componente", "Condiviso", "Bibita", "Descrizione componenti", "Descrizione bibite"]) {
      expect(preview.queryByText(value, { exact: true })).toBeNull();
    }
  });

  it("risolve inclusi e allergeni della Box visibile usando componenti di categoria nascosta", () => {
    const menu = draft(); menu.sections[0].hidden = true;
    menu.products[0].ingredients = { latte: 1 };
    menu.products.push({ ...product("Box"), productType: "box", meal: { steps: [], included: [{ productId: "Componente" }] } });
    menu.sections[1].productIds.push("Box");
    render(<MenuPreview storeId="roma" menu={menu} ingredients={[{ id: "latte", name: "Latte", stock: 10, food: { contains: ["Latte"], mayContain: [] } }]} />);
    const preview = screen.getByRole("region", { name: "Anteprima menu" });
    expect(preview).toHaveTextContent("Contiene Latte");
    fireEvent.click(within(preview).getByText("Mostra contenuto box", { selector: "summary" }));
    expect(preview).toHaveTextContent("Sempre incluso nella box: Componente");
    expect(within(preview).queryByText("Componenti", { exact: true })).toBeNull();
  });
});
