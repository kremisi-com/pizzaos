import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);
function store(): IndividualStore {
  return { id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5, acceptingOrders: true, configurationRevision: "original",
    products: [], slots: [], deliveryBands: [], ingredients: [
      { id: "mozzarella", name: "Mozzarella", stock: 10, food: { contains: ["Latte"], mayContain: [] }, extra: { enabled: true, priceCents: 150, dose: 3, order: 0 } },
      { id: "olive", name: "Olive", stock: 0, food: { contains: [], mayContain: [] }, extra: { enabled: true, priceCents: null, dose: null, order: 1 } },
      { id: "farina", name: "Farina", stock: null, food: { contains: [], mayContain: [] } },
      { id: "salsa", name: "Salsa", stock: 2, food: { contains: [], mayContain: [] }, extra: { enabled: false, priceCents: 50, dose: 1 } },
    ] };
}
function setup(initial = store()) {
  const onSave = vi.fn<(draft: IndividualStore) => Promise<IndividualStore>>().mockImplementation(async draft => ({ ...draft, configurationRevision: "saved" }));
  const props = { store: initial, isNew: false, section: "inventory" as const, busy: false, onSave, onSearchAddress: vi.fn() };
  return { ...render(<StoreConfiguration {...props} />), onSave, props };
}
function open() {
  const button = screen.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra" });
  button.focus();
  fireEvent.click(button);
  return { button, dialog: screen.getByRole("dialog", { name: "Imposta ordine extra" }) };
}
function names(dialog: HTMLElement) {
  return within(dialog).getAllByRole("listitem").map(item => ["Mozzarella", "Olive"].find(name => within(item).queryByText(name)));
}

describe("Magazzino: ordine extra", () => {
  it("ignora i filtri e include solo Possibile extra anche con scorta zero e dati incompleti", () => {
    const f = setup();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Farina" } });
    fireEvent.change(screen.getByLabelText("Disponibilità"), { target: { value: "out" } });
    const { button, dialog } = open();
    expect(dialog.tagName).toBe("DIALOG");
    expect(names(dialog)).toEqual(["Mozzarella", "Olive"]);
    expect(within(dialog).queryByText("Farina")).toBeNull();
    expect(within(dialog).queryByText("Salsa")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Chiudi" }));
    expect(button).toHaveFocus();
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("riordina col drag/drop, salva solo posizioni e conserva ordine dopo rimontaggio e prezzo/dose", async () => {
    const f = setup();
    const { dialog } = open();
    const rows = within(dialog).getAllByRole("listitem");
    rows.forEach((row, index) => {
      Object.defineProperties(row, {
        offsetTop: { value: index * 90 }, offsetHeight: { value: 80 },
        setPointerCapture: { value: vi.fn() }, hasPointerCapture: { value: () => false },
      });
    });
    function pointer(type: string, y: number) {
      fireEvent(rows[1], Object.assign(new MouseEvent(type, { bubbles: true, clientX: 20, clientY: y, button: 0 }), { pointerId: 1 }));
    }
    pointer("pointerdown", 130);
    pointer("pointermove", -100);
    expect(f.onSave).not.toHaveBeenCalled();
    pointer("pointercancel", -100);
    pointer("pointerup", -100);
    expect(names(dialog)).toEqual(["Mozzarella", "Olive"]);
    expect(f.onSave).not.toHaveBeenCalled();
    pointer("pointerdown", 130);
    pointer("pointermove", -100);
    pointer("pointerup", -100);
    expect(names(dialog)).toEqual(["Olive", "Mozzarella"]);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    const saved = f.onSave.mock.calls[0][0];
    expect(saved.ingredients.map(item => item.id)).toEqual(f.props.store.ingredients.map(item => item.id));
    expect(saved.ingredients).toEqual(f.props.store.ingredients.map(item => item.extra?.enabled
      ? { ...item, extra: { ...item.extra, order: item.id === "olive" ? 0 : 1 } } : item));
    f.unmount();
    const reloaded = setup(saved);
    fireEvent.change(screen.getByLabelText("Prezzo extra Mozzarella in euro"), { target: { value: "2" } });
    fireEvent.blur(screen.getByLabelText("Prezzo extra Mozzarella in euro"));
    await waitFor(() => expect(reloaded.onSave).toHaveBeenCalledTimes(1));
    expect(reloaded.onSave.mock.lastCall?.[0].ingredients[0].extra).toMatchObject({ order: 1, priceCents: 200 });
    fireEvent.change(screen.getByLabelText("Quantità necessaria per prodotto Mozzarella"), { target: { value: "5" } });
    fireEvent.blur(screen.getByLabelText("Quantità necessaria per prodotto Mozzarella"));
    await waitFor(() => expect(reloaded.onSave).toHaveBeenCalledTimes(2));
    expect(reloaded.onSave.mock.lastCall?.[0].ingredients[0]).toMatchObject({ productDose: 5, extra: { order: 1 } });
    expect(names(open().dialog)).toEqual(["Olive", "Mozzarella"]);
  });

  it("chiude solo sullo sfondo e restituisce il focus, senza salvare", () => {
    const f = setup();
    const { button, dialog } = open();
    fireEvent.pointerDown(dialog, { clientX: -10, clientY: -10 });
    fireEvent.click(within(dialog).getByRole("heading"));
    expect(dialog).toBeInTheDocument();
    fireEvent(dialog, new MouseEvent("pointerdown", { bubbles: true, clientX: -10, clientY: -10 }));
    fireEvent.click(dialog, { clientX: -10, clientY: -10 });
    expect(dialog).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("espone comandi tastiera, disabilita gli estremi e restituisce focus su Escape", async () => {
    const f = setup();
    const { button, dialog } = open();
    expect(within(dialog).getByRole("button", { name: "Sposta su Mozzarella" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Sposta giù Olive" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sposta su Olive" }));
    expect(names(dialog)).toEqual(["Olive", "Mozzarella"]);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByRole("button", { name: "Sposta su Olive" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sposta giù Olive" }));
    expect(names(dialog)).toEqual(["Mozzarella", "Olive"]);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    fireEvent(dialog, new Event("cancel", { bubbles: true, cancelable: true }));
    expect(button).toHaveFocus();
  });

  it("conserva l'ordine dopo un errore e usa il recupero esplicito dell'autosalvataggio", async () => {
    const f = setup();
    f.onSave.mockRejectedValueOnce(new Error("Offline"));
    const { dialog } = open();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sposta su Olive" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(names(dialog)).toEqual(["Olive", "Mozzarella"]);
    fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0].ingredients[1].extra?.order).toBe(0);
  });

  it("mostra uno stato vuoto informativo senza scritture", () => {
    const initial = store();
    initial.ingredients = initial.ingredients.filter(item => !item.extra?.enabled);
    const f = setup(initial);
    const { dialog } = open();
    expect(within(dialog).queryAllByRole("listitem")).toHaveLength(0);
    expect(dialog.textContent).toMatch(/nessun|nessuno|non.*extra/i);
    fireEvent.click(within(dialog).getByRole("button", { name: "Chiudi" }));
    expect(f.onSave).not.toHaveBeenCalled();
  });
});
