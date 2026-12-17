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
