import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";
import { duplicateIngredientIds, initialInventoryFilters, inventoryUsage, matchesInventoryFilters } from "../features/individual-ordering/inventory-filters";

afterEach(cleanup);

function fixture(): IndividualStore {
  return {
    id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true, slots: [], deliveryBands: [],
    ingredients: [
      { id: "old", name: "Pomodoro", stock: 0, food: { contains: ["Senape"], mayContain: ["Latte"] } },
      { id: "used", name: "POMODORO", stock: 12, food: { contains: [], mayContain: [] }, extra: { enabled: true, priceCents: null, dose: null } },
      { id: "flour", name: "Farina", stock: null, food: { contains: ["Glutine"], mayContain: [] } }
    ],
    menu: { id: "menu", name: "Menu", sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza"] }] },
    products: [{ id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: { used: 1 },
      options: [{ id: "dough", name: "Impasto", priceCents: 0, ingredients: { flour: 1 } }] }]
  };
}

function setup(store = fixture()) {
  const onSave = vi.fn<(draft: IndividualStore) => Promise<IndividualStore>>().mockImplementation(async draft => draft);
  const props = { store, isNew: false, section: "inventory" as const, busy: false, onSearchAddress: vi.fn(), onSave };
  const view = render(<StoreConfiguration {...props} />);
  return { ...view, onSave, props };
}

describe("filtri magazzino", () => {
  it("combina utilizzo e allergeni vuoti senza salvare, e modifica l'ingrediente corretto", async () => {
    const { onSave } = setup();
    fireEvent.change(screen.getByLabelText("Utilizzo nel menu"), { target: { value: "used" } });
    fireEvent.change(screen.getByLabelText("Allergeni", { selector: "select" }), { target: { value: "empty" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 di 3 ingredienti");
    expect(screen.getByLabelText("Nome ingrediente 1")).not.toBeVisible();
    expect(screen.getByLabelText("Nome ingrediente 2")).toBeVisible();
    expect(screen.getByLabelText("Nome ingrediente 3")).not.toBeVisible();
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, { target: { value: "  pomòdoro " } });
    fireEvent.blur(search);
    expect(screen.getByRole("status")).toHaveTextContent("1 di 3 ingredienti");
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Scorta POMODORO"), { target: { value: "20" } });
    fireEvent.blur(screen.getByLabelText("Scorta POMODORO"));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.lastCall?.[0].ingredients.map(item => item.stock)).toEqual([0, 20, null]);
  });

  it("distingue duplicati e mostra dove sono usati, preservando schede e selezioni", async () => {
    const { onSave } = setup();
    fireEvent.click(screen.getByRole("switch", { name: "Possibili duplicati" }));
    expect(screen.getByRole("status")).toHaveTextContent("2 di 3 ingredienti");
    const usages = screen.getAllByText(/^Visualizza Utilizzi/).filter(element => !element.closest("[hidden]"));
    for (const summary of usages) {
      const details = summary.closest("details")!;
      details.open = true;
      fireEvent(details, new Event("toggle"));
    }
    expect(await screen.findByRole("cell", { name: "Pizza" })).toBeVisible();
    expect(screen.getByText("Non usato nel menu")).toBeVisible();
    expect(screen.getByLabelText("Nome ingrediente 3")).not.toBeVisible();
    fireEvent.change(screen.getByLabelText("Disponibilità"), { target: { value: "out" } });
    expect(screen.getByRole("status")).toHaveTextContent("1 di 3 ingredienti");
    expect(screen.getByLabelText("Nome ingrediente 1")).toBeVisible();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("carica il conteggio a tabella chiusa, distingue menu omonimi e apre i prodotti in nuove schede", async () => {
    const store = fixture();
    const menu = { ...store.menu!, products: store.products };
    const loadMenuWorkspace = vi.fn().mockResolvedValue({ revision: 1, published: { ...menu, id: "published" },
      drafts: [{ ...menu, id: "draft-a" }, { ...menu, id: "draft-b", sections: [{ ...menu.sections[0], productIds: ["pizza", "pizza-bozza"] }], products: [...menu.products,
        { ...menu.products[0], id: "pizza-bozza", name: "Pizza bozza", options: [] }] }] });
    const onSave = vi.fn();
    render(<StoreConfiguration store={store} isNew={false} section="inventory" busy={false} onSave={onSave}
      onSearchAddress={vi.fn()} loadMenuWorkspace={loadMenuWorkspace}
      productHref={(menuId, productId, published) => `/menu?menu=${menuId}&prodotto=${productId}&pubblicato=${published}`} />);
    await waitFor(() => expect(screen.getByText("Visualizza Utilizzi ( 2 )")).toBeVisible());
    expect(screen.getByText("Visualizza Utilizzi ( 1 )")).toBeVisible();
    expect(screen.getByText("Visualizza Utilizzi ( 0 )")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const summary = screen.getAllByText(/^Visualizza Utilizzi/)[1];
    const details = summary.closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    const table = await within(details).findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(5);
    expect(summary).toHaveTextContent("Visualizza Utilizzi ( 2 )");
    expect(within(table).getByText("draft-a")).toBeVisible();
    expect(within(table).getAllByText("draft-b")).toHaveLength(2);
    for (const link of within(table).getAllByRole("link", { name: "Pizza" })) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(within(table).getAllByRole("link")[1]).toHaveAttribute("href", "/menu?menu=draft-a&prodotto=pizza&pubblicato=false");
    expect(loadMenuWorkspace).toHaveBeenCalledTimes(1);
    const unusedDetails = screen.getAllByText(/^Visualizza Utilizzi/)[0].closest("details")!;
    unusedDetails.open = true;
    fireEvent(unusedDetails, new Event("toggle"));
    expect(await within(unusedDetails).findByText("Non usato nel menu")).toBeVisible();
    expect(loadMenuWorkspace).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.queryByText(/La dose usa le unità/)).not.toBeInTheDocument();
  });

  it("permette di ritentare la lettura degli utilizzi senza salvare", async () => {
    const store = fixture();
    const loadMenuWorkspace = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue({
      revision: 1, published: { ...store.menu!, products: store.products }, drafts: []
    });
    const onSave = vi.fn();
    render(<StoreConfiguration store={store} isNew={false} section="inventory" busy={false} onSave={onSave}
      onSearchAddress={vi.fn()} loadMenuWorkspace={loadMenuWorkspace} />);
    const details = screen.getAllByText(/^Visualizza Utilizzi/)[1].closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(await within(details).findByRole("alert")).toHaveTextContent("Impossibile caricare gli utilizzi.");
    fireEvent.click(within(details).getByRole("button", { name: "Riprova" }));
    const table = await within(details).findByRole("table");
    expect(within(table).getByRole("cell", { name: "Pizza" })).toBeVisible();
    expect(within(table).queryByText(store.menu!.id)).not.toBeInTheDocument();
    expect(loadMenuWorkspace).toHaveBeenCalledTimes(2);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("gestisce zero risultati, Enter nella ricerca e aggiunta con filtri attivi", () => {
    const { onSave } = setup();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "inesistente" } });
    fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
    expect(screen.getByText("Nessun ingrediente corrisponde ai filtri selezionati.")).toBeVisible();
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi ingrediente" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByLabelText("Nome ingrediente 4")).toBeVisible();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("mantiene visibile la scheda in modifica fino al blur e salva prima di rifiltrare", async () => {
    const { onSave } = setup();
    fireEvent.change(screen.getByLabelText("Disponibilità"), { target: { value: "available" } });
    const stock = screen.getByLabelText("Scorta POMODORO");
    fireEvent.focus(stock);
    fireEvent.change(stock, { target: { value: "0" } });
    expect(stock).toBeVisible();
    fireEvent.blur(stock);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(stock).not.toBeVisible();
    expect(onSave.mock.lastCall?.[0].ingredients[1].stock).toBe(0);
  });

  it("distingue tracce, scorta non monitorata ed extra incompleti", () => {
    const store = fixture();
    const usage = inventoryUsage(store);
    const duplicates = duplicateIngredientIds(store.ingredients);
    const ids = (change: Partial<typeof initialInventoryFilters>) => store.ingredients.filter(item =>
      matchesInventoryFilters(item, { ...initialInventoryFilters, ...change }, usage, duplicates)).map(item => item.id);
    expect(ids({ allergen: "contains:latte" })).toEqual([]);
    expect(ids({ allergen: "may:latte" })).toEqual(["old"]);
    expect(ids({ stock: "untracked" })).toEqual(["flour"]);
    expect(ids({ stock: "available" })).toEqual(["used"]);
    expect(ids({ extra: "incomplete" })).toEqual(["used"]);
    expect(ids({ extra: "disabled" })).toEqual(["old", "flour"]);
    expect(ids({ usage: "unused" })).toEqual(["old"]);
  });

  it("segue alternative Menu/Box e ignora prodotti non collegati alle sezioni", () => {
    const store = fixture();
    const pizza = store.products[0];
    store.products.push({ ...pizza, id: "box", name: "Box", ingredients: {}, options: [],
      meal: { steps: [{ id: "choice", name: "Scelta", alternatives: [{ productId: "pizza", priceCents: 0 }] }] } },
    { ...pizza, id: "unused", ingredients: { old: 1 }, options: [] });
    store.menu!.sections[0].productIds = ["box"];
    expect([...inventoryUsage(store).keys()].sort()).toEqual(["flour", "used"]);
  });

  it("conserva i filtri su aggiornamenti remoti e li azzera al cambio sede", () => {
    const { props, rerender } = setup();
    fireEvent.change(screen.getByLabelText("Disponibilità"), { target: { value: "out" } });
    const updated = fixture();
    updated.ingredients[0].stock = 3;
    rerender(<StoreConfiguration {...props} store={updated} />);
    expect(screen.getByLabelText("Disponibilità")).toHaveValue("out");
    expect(screen.getByRole("status")).toHaveTextContent("0 di 3 ingredienti");
    rerender(<StoreConfiguration {...props} store={{ ...updated, id: "milano" }} />);
    expect(screen.getByLabelText("Disponibilità")).toHaveValue("all");
  });
});

it("stima porzioni intere al netto delle riserve e mostra la stessa unità per entrambi i campi", () => {
  const store = fixture();
  store.reservedIngredients = { used: 0.1 };
  Object.assign(store.ingredients[1], { unit: "kg", stock: 0.4, productDose: 0.1 });
  setup(store);
  const dose = screen.getByLabelText("Quantità necessaria per prodotto POMODORO");
  expect(dose.parentElement).toHaveTextContent("kg");
  expect(screen.getByLabelText("Scorta POMODORO").parentElement).toHaveTextContent("kg");
  expect(screen.getByText(/Scorta disponibile per circa/)).toHaveTextContent("3 prodotti");
  fireEvent.change(dose, { target: { value: "0.2" } });
  expect(screen.getByText(/Scorta disponibile per circa/)).toHaveTextContent("1 prodotto");
  fireEvent.change(dose, { target: { value: "" } });
  expect(screen.queryByText(/Scorta disponibile per circa/)).toBeNull();
});
