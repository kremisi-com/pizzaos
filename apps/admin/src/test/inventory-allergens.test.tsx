import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MENU_ALLERGENS, type IndividualStore } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);

function fixture() {
  const store: IndividualStore = {
    id: "sede", name: "Sede", latitude: 41.9, longitude: 12.5, acceptingOrders: true, products: [], slots: [], deliveryBands: [],
    ingredients: [
      { id: "farina", name: "Farina", stock: 10, food: { contains: ["Glutine"], mayContain: ["Senape", "Voce importata"] } },
      { id: "latte", name: "Latte", stock: null }
    ]
  };
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(<StoreConfiguration store={store} isNew={false} section="inventory" busy={false} onSearchAddress={vi.fn()} onSave={onSave} />);
  return { store, onSave };
}

function openIngredient(index: number) {
  const summary = screen.getAllByText("Allergeni", { selector: "summary" })[index];
  fireEvent.click(summary);
  summary.parentElement!.setAttribute("open", "");
  return within(summary.parentElement!);
}

function openSelect(ingredient: ReturnType<typeof openIngredient>, title: string) {
  return within(ingredient.getByRole("group", { name: title }));
}

describe("pulsanti allergeni del Magazzino", () => {
  it("parte chiuso senza conferma e conserva selezioni e voci importate", () => {
    fixture();
    for (const summary of screen.getAllByText("Allergeni", { selector: "summary" })) {
      expect(summary.parentElement!.hasAttribute("open")).toBe(false);
    }
    expect(screen.queryByLabelText("Informazioni allergeni verificate")).toBeNull();
    const ingredient = openIngredient(0);
    const contains = openSelect(ingredient, "Contiene");
    for (const allergen of MENU_ALLERGENS) expect(contains.getByRole("button", { name: allergen })).toBeTruthy();
    expect(contains.getByRole("button", { name: "Glutine" }).getAttribute("aria-pressed")).toBe("true");
    const traces = openSelect(ingredient, "Può contenere");
    expect(traces.getByRole("button", { name: "Senape" }).getAttribute("aria-pressed")).toBe("true");
    expect(traces.getByRole("button", { name: "Voce importata" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("mostra tutte le opzioni senza filtro o apertura aggiuntiva e senza salvare", () => {
    const { onSave } = fixture();
    const ingredient = openIngredient(0);
    expect(ingredient.queryByRole("searchbox")).toBeNull();
    for (const title of ["Contiene", "Può contenere"]) {
      const select = openSelect(ingredient, title);
      expect(select.getAllByRole("button")).toHaveLength(MENU_ALLERGENS.length + 1);
      expect(select.getByRole("button", { name: "Voce importata" })).toBeTruthy();
    }
    expect(onSave).not.toHaveBeenCalled();
  });

  it("salva più allergeni, sposta tra liste in entrambe le direzioni e deseleziona con lo stesso pulsante", async () => {
    const { store, onSave } = fixture();
    const ingredient = openIngredient(0);
    const contains = openSelect(ingredient, "Contiene");
    fireEvent.click(contains.getByRole("button", { name: "Senape" }));
    fireEvent.click(contains.getByRole("button", { name: "Uova" }));
    fireEvent.click(contains.getByRole("button", { name: "Glutine" }));
    const traces = openSelect(ingredient, "Può contenere");
    fireEvent.click(traces.getByRole("button", { name: "Uova" }));
    const second = openSelect(openIngredient(1), "Contiene");
    fireEvent.click(second.getByRole("button", { name: "Latte" }));
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ ingredients: [
      { ...store.ingredients[0], food: { contains: ["Senape"], mayContain: ["Voce importata", "Uova"] } },
      { ...store.ingredients[1], food: { contains: ["Latte"], mayContain: [] } }
    ] }), expect.objectContaining({ id: store.id }), undefined));
  });

  it("salva liste vuote verificate di default anche senza aprire la sezione", async () => {
    const { onSave } = fixture();
    expect(onSave).not.toHaveBeenCalled();
    const stock = screen.getByLabelText("Scorta Latte");
    fireEvent.change(stock, { target: { value: "5" } });
    fireEvent.blur(stock);
    await waitFor(() => expect(onSave.mock.lastCall?.[0].ingredients[1].food).toEqual({ contains: [], mayContain: [] }));
  });
});
