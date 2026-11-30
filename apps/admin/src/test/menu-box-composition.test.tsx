import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualIngredient, IndividualProduct } from "@pizzaos/domain";
import { MenuProductForm } from "../features/catalog/components/menu-product-form";

afterEach(cleanup);

const inventory: IndividualIngredient[] = [
  { id: "opener", name: "Apribottiglie", stock: 20 },
  { id: "lager", name: "Birra chiara", stock: 20, extra: { enabled: true, priceCents: 450, dose: 2 } },
  { id: "amber", name: "Birra ambrata", stock: 20 },
  { id: "label", name: "Etichetta", stock: null }
];

function box(): IndividualProduct {
  return { id: "box", productType: "box", name: "Box birre", description: "", priceCents: 1650,
    available: true, allergens: [], ingredients: { opener: 1 },
    groups: [{ id: "beers", name: "Birre", kind: "selection", min: 3, max: 3, allowRepeat: true, optionIds: ["lager", "amber"] }],
    options: [
      { id: "lager", name: "Chiara", description: "Birra con etichetta", priceCents: 100, ingredients: { lager: 1, label: 2 }, removesIngredientIds: ["opener"] },
      { id: "amber", name: "Ambrata", priceCents: 0, ingredients: { amber: 1 } }
    ] };
}

function setup(initial = box(), ingredients = inventory) {
  let current = initial;
  const changed = vi.fn();
  function Harness() {
    const [product, setProduct] = useState(initial);
    return <MenuProductForm storeId="roma" product={product} index={0} ingredients={ingredients}
      products={[product]} sections={[]} onChange={change => {
        changed(change);
        setProduct(previous => { current = { ...previous, ...change }; return current; });
      }} onMove={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} onUpload={vi.fn()} />;
  }
  render(<Harness />);
  return { changed, product: () => current };
}

function includedPicker() {
  return screen.getByRole("button", { name: "Seleziona ingredienti per Sempre incluso nella box" });
}

function openGroup() {
  const region = screen.getByRole("region", { name: "Scelte del cliente" });
  const summary = within(region).getByText("Birre", { selector: "strong" }).closest("summary")!;
  fireEvent.click(summary);
  return within(summary.closest("details")!);
}

describe("composizione Box dal confine pubblico MenuProductForm", () => {
  it("distingue Magazzino incluso e regole del gruppo anche prima di aprirlo", () => {
    const { changed } = setup();
    expect(screen.getByRole("group", { name: "Sempre incluso nella box" })).toHaveTextContent("Apribottiglie");
    const choices = screen.getByRole("region", { name: "Scelte del cliente" });
    expect(choices).toHaveTextContent(/3/);
    expect(choices).toHaveTextContent(/ripeti|ripetizion|stessa scelta/i);
    expect(choices).toHaveTextContent(/2 alternative/i);
    expect(changed).not.toHaveBeenCalled();
  });

  it("non normalizza dosi alla visualizzazione; la selezione usa una unità e conserva i null", () => {
    const initial = { ...box(), ingredients: { opener: 4, label: null } };
    const { changed, product } = setup(initial);
    fireEvent.click(includedPicker());
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: "Birra ambrata" }));
    expect(product().ingredients).toEqual({ opener: 1, label: null, amber: 1 });
    expect(product().groups).toEqual(initial.groups);
    expect(product().options).toEqual(initial.options);
  });

  it("filtra senza mutare la bozza e richiude il selettore con Escape riportando il focus", () => {
    const { changed } = setup();
    const trigger = includedPicker();
    fireEvent.click(trigger);
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "inesistente" } });
    expect(screen.getByText(/Nessun ingrediente corrisponde/)).toBeVisible();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it("permette una Box senza contenuto fisso e segnala il Magazzino vuoto", () => {
    const { changed } = setup({ ...box(), ingredients: {} }, []);
    fireEvent.click(includedPicker());
    expect(within(screen.getByRole("group", { name: "Sempre incluso nella box" })).getByText("Aggiungi prima gli ingredienti in Magazzino.")).toBeVisible();
    expect(changed).not.toHaveBeenCalled();
  });

  it("conserva composizione, rimozioni e supplemento quando cambia soltanto il nome di un'alternativa", () => {
    const initial = box();
    const { product } = setup(initial);
    const group = openGroup();
    fireEvent.click(group.getByText("Chiara", { selector: "strong" }).closest("summary")!);
    const name = within(screen.getByRole("group", { name: "Chiara" })).getByRole("textbox", { name: "Nome scelta" });
    fireEvent.change(name, { target: { value: "Chiara speciale" } });
    expect(product().options[0]).toEqual({ ...initial.options[0], name: "Chiara speciale" });
    expect(product().groups).toEqual(initial.groups);
  });

  it("aggiunge dal Magazzino soltanto alla conferma, senza ereditare il prezzo extra", () => {
    const { changed, product } = setup();
    const group = openGroup();
    fireEvent.click(group.getByRole("button", { name: /Aggiungi.*Magazzino/i }));
    fireEvent.change(screen.getByRole("combobox", { name: "Voce del Magazzino" }), { target: { value: "lager" } });
    const dialog = within(screen.getByRole("group", { name: "Nuova alternativa" }));
    expect(dialog.getByRole("textbox", { name: "Nome scelta" })).toHaveValue("Birra chiara");
    expect(dialog.getByLabelText("Supplemento in euro")).toHaveValue(0);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Annulla" }));
    expect(product().options).toHaveLength(2);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(group.getByRole("button", { name: /Aggiungi.*Magazzino/i }));
    fireEvent.change(screen.getByRole("combobox", { name: "Voce del Magazzino" }), { target: { value: "lager" } });
    const confirmation = within(screen.getByRole("group", { name: "Nuova alternativa" }));
    fireEvent.change(confirmation.getByLabelText("Supplemento in euro"), { target: { value: "1.5" } });
    fireEvent.click(confirmation.getByRole("button", { name: /Conferma alternativa/i }));
    expect(product().options[2]).toMatchObject({ name: "Birra chiara", priceCents: 150, ingredients: { lager: 1 } });
    expect(product().groups![0].optionIds).toContain(product().options[2].id);
    expect(product().options.slice(0, 2)).toEqual(box().options);
  });

  it("modifica quantità esatta e intervallo senza alterare gli altri gruppi", () => {
    const initial = box();
    const other = { id: "snacks", name: "Stuzzichini", kind: "selection" as const, min: 0, max: 2, allowRepeat: false, optionIds: [] };
    const { product } = setup({ ...initial, groups: [...initial.groups!, other] });
    const group = openGroup();
    fireEvent.change(group.getByLabelText("Quantità esatta"), { target: { value: "4" } });
    expect(product().groups![0]).toMatchObject({ min: 4, max: 4 });
    expect(product().groups![1]).toEqual(other);
    fireEvent.change(group.getByLabelText("Quantità richieste"), { target: { value: group.getByRole("option", { name: "Intervallo" }).getAttribute("value") } });
    fireEvent.change(group.getByLabelText("Quantità minima"), { target: { value: "0" } });
    fireEvent.change(group.getByLabelText("Quantità massima"), { target: { value: "2" } });
    expect(product().groups![0]).toMatchObject({ min: 0, max: 2 });
    expect(product().groups![1]).toEqual(other);
    expect(product().options).toEqual(initial.options);
    fireEvent.change(group.getByLabelText("Quantità richieste"), { target: { value: group.getByRole("option", { name: "Quantità esatta" }).getAttribute("value") } });
    expect(group.getByLabelText("Quantità esatta")).toHaveValue(null);
    expect(product().groups![0]).toMatchObject({ min: 0, max: 2 });
    fireEvent.change(group.getByLabelText("Quantità esatta"), { target: { value: "2" } });
    expect(product().groups![0]).toMatchObject({ min: 2, max: 2 });
  });

  it("conserva i gruppi precedenti non-selection quando viene modificato il contenuto incluso", () => {
    const previous = { id: "old", name: "Formato precedente", kind: "format" as const, min: 1, max: 1, optionIds: ["amber"] };
    const initial = { ...box(), groups: [previous, ...box().groups!] };
    const { product, changed } = setup(initial);
    expect(changed).not.toHaveBeenCalled();
    fireEvent.click(includedPicker());
    fireEvent.click(screen.getByRole("checkbox", { name: "Birra chiara" }));
    expect(product().groups).toEqual(initial.groups);
    expect(product().options).toEqual(initial.options);
  });

  it("mantiene modificabili le alternative precedenti senza creare gruppi impliciti", () => {
    const initial = { ...box(), groups: undefined };
    const { product } = setup(initial);
    const option = within(screen.getByRole("group", { name: "Chiara" }));
    fireEvent.change(option.getByLabelText("Nome scelta"), { target: { value: "Chiara precedente" } });
    expect(product().groups).toBeUndefined();
    expect(product().options[0]).toEqual({ ...initial.options[0], name: "Chiara precedente" });
    expect(product().options[1]).toEqual(initial.options[1]);
  });

  it("rende rimovibile un riferimento mancante senza eliminare le alternative risolte", () => {
    const initial = box();
    initial.groups![0].optionIds.push("missing");
    const { product } = setup(initial);
    const group = openGroup();
    expect(group.getByText(/Alternativa.*mancante|Scelta.*verificare/i)).toBeVisible();
    fireEvent.click(group.getByRole("button", { name: "Rimuovi riferimento mancante" }));
    expect(product().groups![0].optionIds).toEqual(["lager", "amber"]);
    expect(product().options).toEqual(initial.options);
  });

  it("associa esplicitamente una scelta precedente al nuovo gruppo senza convertirla o perderla", () => {
    const initial = { ...box(), groups: undefined };
    const { product } = setup(initial);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi gruppo di scelte" }));
    expect(product().options).toEqual(initial.options);
    expect(screen.getByRole("group", { name: "Chiara" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Associa una scelta precedente"), { target: { value: "lager" } });
    expect(product().groups![0].optionIds).toEqual(["lager"]);
    expect(product().options).toEqual(initial.options);
  });

  it("segnala limiti incoerenti e consente di correggerli dalla bozza locale", () => {
    const initial = box();
    initial.groups![0] = { ...initial.groups![0], min: 4, max: 2 };
    const { product } = setup(initial);
    const group = openGroup();
    expect(group.getByText(/minim.*massim|massim.*minim|limiti.*incoerenti/i)).toBeVisible();
    fireEvent.change(group.getByLabelText("Quantità minima"), { target: { value: "0" } });
    expect(product().groups![0]).toMatchObject({ min: 0, max: 2 });
    expect(group.queryByText(/minim.*massim|massim.*minim|limiti.*incoerenti/i)).toBeNull();
  });

  it("segnala quando le alternative non coprono il massimo richiesto senza ripetizioni", () => {
    const initial = box();
    initial.groups![0] = { ...initial.groups![0], min: 1, max: 3, allowRepeat: false };
    setup(initial);
    const group = openGroup();
    expect(group.getByText(/alternative.*bastano|alternative.*sufficienti/i)).toBeVisible();
    expect(screen.getByRole("region", { name: "Riepilogo box" })).toHaveTextContent(/alternative.*bastano|alternative.*sufficienti/i);
  });
});
