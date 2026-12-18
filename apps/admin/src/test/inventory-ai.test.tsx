import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualIngredient, InventoryMutation, MenuFoodInformation } from "@pizzaos/domain";
import { InventoryAiDialog } from "../features/individual-ordering/components/inventory-ai-dialog";

afterEach(cleanup);

const previous = { contains: ["Latte"], mayContain: ["Senape"] };
const proposed = { contains: ["Glutine"], mayContain: ["Uova"] };

function fixture() {
  const ingredients: IndividualIngredient[] = [
    { id: "a", name: "Impasto", stock: 3, food: previous },
    { id: "b", name: "Crema", stock: null },
    { id: "c", name: "Salsa", stock: 0, food: previous },
    { id: "d", name: "Ripieno", stock: 1, food: previous }
  ];
  const proposals: Record<string, MenuFoodInformation | null> = {
    a: proposed, b: previous, c: null, d: previous
  };
  const generate = vi.fn(async (_storeId: string, ids: string[]) =>
    ingredients.filter(item => ids.includes(item.id)).map(({ id, name }) =>
      ({ ingredientId: id, name, food: proposals[id] })));
  const onConfirm = vi.fn<(updates: InventoryMutation["updates"]) => Promise<void>>().mockResolvedValue(undefined);
  render(<InventoryAiDialog ingredients={ingredients} storeId="sede" generate={generate}
    onConfirm={onConfirm} onClose={vi.fn()} />);
  return { generate, onConfirm };
}

function generateSelection() {
  fireEvent.click(screen.getByRole("button", { name: /Genera Tramite AI/i }));
}

function saveButton() {
  return screen.getByRole("button", { name: /Conferma e salva/i });
}

describe("Proposte AI per gli allergeni in Magazzino", () => {
  it("distingue gli omonimi e blocca tutto il lotto anche se il valore remoto torna uguale", async () => {
    const ingredients = ["a", "b"].map(id => ({ id, name: "Crema", stock: null, food: previous }));
    const props = { ingredients, storeId: "sede", generate: vi.fn(async () => ingredients.map(item =>
      ({ ingredientId: item.id, name: item.name, food: proposed }))), onConfirm: vi.fn(), onClose: vi.fn() };
    const { rerender } = render(<InventoryAiDialog {...props} />);
    for (const id of ["b", "a"]) fireEvent.click(screen.getByRole("checkbox", { name: `Crema (${id})` }));
    generateSelection();
    for (const id of ["b", "a"]) fireEvent.click(await screen.findByRole("checkbox", { name: `Verificato Crema (${id})` }));
    expect(saveButton()).toHaveProperty("disabled", false);
    rerender(<InventoryAiDialog {...props} ingredients={[ingredients[0], { ...ingredients[1], name: "Salsa" }]} />);
    expect(saveButton()).toHaveProperty("disabled", true);
    rerender(<InventoryAiDialog {...props} />);
    expect(saveButton()).toHaveProperty("disabled", true);
    expect(screen.queryByRole("checkbox", { name: "Verificato Crema (b)" })).toBeNull();
    expect(props.onConfirm).not.toHaveBeenCalled();
  });
  it("mostra le rimozioni, richiede una nuova verifica dopo la correzione e sostituisce entrambe le liste", async () => {
    const { generate, onConfirm } = fixture();
    fireEvent.click(screen.getByRole("checkbox", { name: "Impasto" }));
    generateSelection();
    const verified = await screen.findByRole("checkbox", { name: /Verificato/i });
    expect(generate).toHaveBeenCalledWith("sede", ["a"]);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(saveButton()).toHaveProperty("disabled", true);
    for (const allergen of ["Latte", "Senape"]) {
      expect(screen.getByText(new RegExp(allergen), { selector: "del" })).toBeTruthy();
    }

    fireEvent.click(verified);
    expect(saveButton()).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByText("Allergeni", { selector: "summary" }));
    const contains = within(screen.getByRole("group", { name: "Contiene" }));
    const traces = within(screen.getByRole("group", { name: "Può contenere" }));
    expect(contains.getByRole("button", { name: "Glutine", pressed: true })).toBeTruthy();
    expect(traces.getByRole("button", { name: "Uova", pressed: true })).toBeTruthy();
    fireEvent.click(contains.getByRole("button", { name: "Uova" }));
    expect(screen.getByRole("checkbox", { name: /Verificato/i, checked: false })).toBeTruthy();
    expect(saveButton()).toHaveProperty("disabled", true);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Verificato/i }));
    fireEvent.click(saveButton());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith([{
      ingredientId: "a", expectedName: "Impasto",
      changes: { food: { expected: previous, value: { contains: ["Glutine", "Uova"], mayContain: [] } } }
    }]);
  });

  it("genera per tutti ma salva solo la modifica verificata, preservando anche i dati delle proposte incerte", async () => {
    const { generate, onConfirm } = fixture();
    fireEvent.click(screen.getByText("Seleziona tutti"));
    for (const name of ["Impasto", "Crema", "Salsa", "Ripieno"]) {
      expect(screen.getByRole("checkbox", { name, checked: true })).toBeTruthy();
    }
    generateSelection();
    const checks = await screen.findAllByRole("checkbox", { name: /Verificato/i, checked: false });
    expect(generate).toHaveBeenCalledWith("sede", ["a", "b", "c", "d"]);
    expect(checks).toHaveLength(2);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(within(screen.getByRole("group", { name: "Salsa" })).getByText("Da verificare manualmente")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Verificato Crema", checked: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Verificato Impasto" }));
    fireEvent.click(saveButton());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith([{
      ingredientId: "a", expectedName: "Impasto",
      changes: { food: { expected: previous, value: proposed } }
    }]);
  });
});

it("genera in due lotti e ignora il doppio invio durante la conferma", async () => {
  const ingredients = Array.from({ length: 21 }, (_, i) => ({ id: String(i), name: "Ingrediente " + i, stock: null }));
  const generate = vi.fn(async (_storeId: string, ids: string[]) =>
    ids.map(ingredientId => ({ ingredientId, name: "Ingrediente " + ingredientId, food: ingredientId === "20" ? proposed : null })));
  const onConfirm = vi.fn(() => new Promise<void>(() => {}));
  render(<InventoryAiDialog ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Verificato Ingrediente 20" }));
  expect(generate.mock.calls).toEqual([["sede", ingredients.slice(0, 20).map(item => item.id)], ["sede", ["20"]]]);
  const button = saveButton();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ ingredientId: "20" })]);
});

it("richiede la scorta incompatibile, revoca la verifica dopo una correzione e conferma solo righe verificate", async () => {
  const ingredients: IndividualIngredient[] = [
    { id: "a", name: "Mozzarella", stock: 20 }, { id: "b", name: "Pomodoro", unit: "kg", stock: 2 },
    { id: "c", name: "Salsa", stock: null }, { id: "d", name: "Farina", stock: 1.5, unit: "g" }
  ];
  const generate = vi.fn(async () => ingredients.map(item => ({ ingredientId: item.id, name: item.name,
    quantity: item.id === "c" ? null : { unit: item.id === "d" ? "kg" as const : "g" as const, productDose: 100 } })).reverse());
  const onConfirm = vi.fn(async () => {});
  render(<InventoryAiDialog quantities ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  await screen.findByText(/Scorta · 2[.]?000 g/);
  expect(screen.getByText("Scorta · 20 pz")).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Verificato Mozzarella" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("checkbox", { name: "Verificato Farina" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText("Da verificare manualmente")).toBeTruthy();
  fireEvent.change(screen.getByRole("spinbutton", { name: /Scorta/ }), { target: { value: "5000" } });
  const verify = screen.getByRole("checkbox", { name: "Verificato Mozzarella" });
  fireEvent.click(verify);
  const row = within(screen.getByRole("group", { name: "Mozzarella" }));
  fireEvent.change(row.getByRole("spinbutton", { name: /Quantità necessaria/ }), { target: { value: "90" } });
  expect(screen.getByRole("checkbox", { name: "Verificato Mozzarella", checked: false })).toBeTruthy();
  fireEvent.click(verify);
  expect(saveButton().hasAttribute("disabled")).toBe(true);
  for (const name of ["Pomodoro", "Salsa", "Farina"]) {
    fireEvent.click(screen.getByRole("checkbox", { name: "Non verificato " + name }));
  }
  fireEvent.click(saveButton());
  expect(onConfirm).toHaveBeenCalledWith([{ ingredientId: "a", expectedName: "Mozzarella", expectedUnit: "pz",
    changes: { unit: { expected: "pz", value: "g" }, stock: { expected: 20, value: 5000 }, productDose: { expected: null, value: 90 } } }]);
});

it("una nuova revisione invalida la conversione ma non una dose a unità invariata", async () => {
  const ingredients: IndividualIngredient[] = [
    { id: "a", name: "Mozzarella", stock: 2, unit: "kg" }, { id: "b", name: "Pomodoro", unit: "g", stock: 200 }
  ];
  const props = { ingredients, storeId: "sede", generate: vi.fn(async () => ingredients.map(item => ({
    ingredientId: item.id, name: item.name, quantity: { unit: "g" as const, productDose: 80 }
  }))), onConfirm: vi.fn(), onClose: vi.fn() };
  const view = render(<InventoryAiDialog quantities {...props} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Verificato Mozzarella" }));
  view.rerender(<InventoryAiDialog quantities revisionChanged {...props} />);
  expect(screen.getByRole("alert").textContent).toContain("Riapri Unità e Quantità AI");
  expect(screen.getByRole("checkbox", { name: "Verificato Mozzarella" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Verificato Pomodoro" }));
  expect(saveButton().hasAttribute("disabled")).toBe(true);
});

it("suggerisce dosi proporzionali per impasto e consente di correggere un singolo formato", async () => {
  const ingredients = [{ id: "a", name: "Impasto", stock: 10, productDose: 1 }];
  const formats = ["Tonda", "Maxi"].map((label, index) => ({ menuId: "menu", label, formatId: label, expected: index + 1 }));
  const generate = vi.fn(async () => [{ ingredientId: "a", name: "Impasto", formats,
    quantity: { unit: "g" as const, productDose: 250 } }]);
  const onConfirm = vi.fn(async () => {});
  render(<InventoryAiDialog quantities ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  const maxi = await screen.findByRole("spinbutton", { name: /Maxi/ });
  expect(maxi.getAttribute("value")).toBe("500");
  fireEvent.change(maxi, { target: { value: "0" } });
  expect(maxi.getAttribute("value")).toBe("0");
  fireEvent.change(maxi, { target: { value: "450" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: /Scorta/ }), { target: { value: "2500" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Verificato Impasto" }));
  fireEvent.click(saveButton());
  expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ formats: [
    { menuId: "menu", formatId: "Tonda", expected: 1, value: 250 },
    { menuId: "menu", formatId: "Maxi", expected: 2, value: 450 }
  ] })]);
});

it("richiede di riaprire la revisione anche se la prima dose di una bozza è stata aggiunta dopo la proposta", async () => {
  const ingredients = [{ id: "a", name: "Impasto", stock: 0 }];
  const generate = vi.fn(async () => [{ ingredientId: "a", name: "Impasto", formats: [],
    quantity: { unit: "g" as const, productDose: 250 } }]);
  const onConfirm = vi.fn().mockRejectedValue(new Error("Formati cambiati"));
  render(<InventoryAiDialog quantities ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  fireEvent.click(await screen.findByRole("checkbox", { name: "Verificato Impasto" }));
  fireEvent.click(saveButton());
  expect((await screen.findByRole("alert")).textContent).toContain("Riapri Unità e Quantità AI");
});

it("conta le decisioni, rispetta le esclusioni e non approva scorte incomplete in blocco", async () => {
  const ingredients: IndividualIngredient[] = [
    { id: "a", name: "Crema", unit: "g", stock: null }, { id: "b", name: "Crema", unit: "g", stock: null },
    { id: "c", name: "Salsa", stock: 5 }
  ];
  const generate = vi.fn(async () => ingredients.map(item => ({ ingredientId: item.id, name: item.name,
    quantity: { unit: "g" as const, productDose: 80 } })).reverse());
  const onConfirm = vi.fn(async () => {});
  render(<InventoryAiDialog quantities ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  await screen.findByText("3 mancanti");
  expect(screen.queryByText("Scorta · Da verificare")).toBeNull();
  const choice = (name: string) => screen.getByRole("checkbox", { name });
  fireEvent.click(choice("Verificato Crema (b)"));
  fireEvent.click(choice("Non verificato Crema (b)"));
  expect(screen.getByText("2 mancanti")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Prodotti Verificati" }));
  expect(screen.getByText("1 mancante")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("2 / 3");
  expect(saveButton().hasAttribute("disabled")).toBe(true);
  fireEvent.click(choice("Non verificato Salsa"));
  fireEvent.click(saveButton());
  expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ ingredientId: "a" })]);
});

it("chiude senza scrivere se si conservano i valori o si confermano quantità identiche", async () => {
  const ingredients = [{ id: "a", name: "Crema", stock: null, productDose: 1 }, { id: "b", name: "Salsa", stock: null }];
  const generate = vi.fn(async () => ingredients.map(item => ({ ingredientId: item.id, name: item.name,
    quantity: item.id === "a" ? { unit: "pz" as const, productDose: 1 } : null })));
  const onConfirm = vi.fn(), onClose = vi.fn();
  render(<InventoryAiDialog quantities ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={onClose} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  fireEvent.click(await screen.findByRole("button", { name: "Prodotti Verificati" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Non verificato Salsa" }));
  fireEvent.click(saveButton());
  expect(onConfirm).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("distingue 120 decisioni da 3 mancanti su sette lotti di quantità", async () => {
  const ingredients = Array.from({ length: 123 }, (_, i) => ({ id: String(i), name: "Ingrediente " + i, stock: null }));
  const generate = vi.fn(async (_storeId: string, ids: string[]) => ids.map(ingredientId => ({
    ingredientId, name: "Ingrediente " + ingredientId,
    quantity: Number(ingredientId) < 120 ? { unit: "g" as const, productDose: 80 } : null
  })));
  const onConfirm = vi.fn();
  render(<InventoryAiDialog quantities ingredients={ingredients} storeId="sede" generate={generate} onConfirm={onConfirm} onClose={vi.fn()} />);
  fireEvent.click(screen.getByText("Seleziona tutti"));
  generateSelection();
  fireEvent.click(await screen.findByRole("button", { name: "Prodotti Verificati" }));
  expect(generate).toHaveBeenCalledTimes(7);
  expect(screen.getByRole("status").textContent).toBe("120 / 123");
  expect(screen.getByText("3 mancanti")).toBeTruthy();
  fireEvent.click(saveButton());
  expect(onConfirm).not.toHaveBeenCalled();
});
