import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);
const palette = { primary: "#112233", secondary: "#445566" };
function setup(clientPalette: IndividualStore["clientPalette"] = palette) {
  const store: IndividualStore = {
    id: "roma", name: "Roma", address: "Via Roma 1", latitude: 41.9, longitude: 12.5,
    acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [],
    logoImageId: "logo-roma", logoBackgroundColor: "#abcdef", clientPalette,
  };
  const onSave = vi.fn<(draft: IndividualStore, original: IndividualStore, confirmation?: string) => Promise<boolean | IndividualStore>>().mockResolvedValue(true);
  const props = { store, isNew: false, section: "profile" as const, busy: false, onSearchAddress: vi.fn(async () => []), onSave };
  return { ...render(<StoreConfiguration {...props} />), props, onSave };
}

describe("palette del client nel Profilo", () => {
  it("mostra i due codici salvati e i default quando la palette è null", () => {
    const f = setup();
    expect(screen.getByLabelText("Colore primario", { exact: true })).toHaveValue(palette.primary);
    expect(screen.getByLabelText("Colore secondario", { exact: true })).toHaveValue(palette.secondary);
    f.unmount();
    setup(null);
    expect(screen.getByLabelText("Colore primario", { exact: true })).toHaveValue("#B74424");
    expect(screen.getByLabelText("Colore secondario", { exact: true })).toHaveValue("#0A384F");
  });

  it("salva il codice al blur preservando l'altro colore e il logo", async () => {
    const f = setup();
    const input = screen.getByLabelText("Colore primario", { exact: true });
    fireEvent.change(input, { target: { value: "#abcdef" } });
    expect(f.onSave).not.toHaveBeenCalled();
    fireEvent.blur(input);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ clientPalette: { primary: "#abcdef", secondary: palette.secondary }, logoImageId: "logo-roma", logoBackgroundColor: "#abcdef" });
  });

  it("offre picker con nomi distinti e salva subito il colore scelto", async () => {
    const f = setup();
    const pickers = Array.from(f.container.querySelectorAll<HTMLInputElement>('input[type="color"]'));
    const primary = pickers.find(input => input.value === palette.primary);
    const secondary = pickers.find(input => input.value === palette.secondary);
    expect(primary).toBeDefined();
    expect(secondary).toBeDefined();
    if (!primary || !secondary) throw new Error("Picker della palette assenti");
    expect(primary).toHaveAccessibleName(/primario/i);
    expect(secondary).toHaveAccessibleName(/secondario/i);
    fireEvent.change(secondary, { target: { value: "#778899" } });
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ clientPalette: { primary: palette.primary, secondary: "#778899" } });
  });

  it("non salva codici incompleti o non esadecimali", async () => {
    const f = setup();
    const input = screen.getByLabelText("Colore secondario", { exact: true });
    for (const value of ["#fff", "rosso", "#12345g", ""]) {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      await act(async () => {});
    }
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("ripristina entrambi i colori con null senza modificare il logo", async () => {
    const f = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ripristina colori PizzaOS" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ clientPalette: null, logoImageId: "logo-roma", logoBackgroundColor: "#abcdef" });
    expect(screen.getByLabelText("Colore primario", { exact: true })).toHaveValue("#B74424");
    expect(screen.getByLabelText("Colore secondario", { exact: true })).toHaveValue("#0A384F");
  });

  it("abbandona la bozza quando cambia sede", async () => {
    const f = setup();
    fireEvent.change(screen.getByLabelText("Colore primario", { exact: true }), { target: { value: "#abcdef" } });
    f.rerender(<StoreConfiguration {...f.props} store={{ ...f.props.store, id: "milano", name: "Milano", clientPalette: { primary: "#aabbcc", secondary: "#778899" } }} />);
    expect(screen.getByLabelText("Colore primario", { exact: true })).toHaveValue("#aabbcc");
    expect(screen.getByLabelText("Colore secondario", { exact: true })).toHaveValue("#778899");
    expect(f.onSave).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Colore secondario", { exact: true }), { target: { value: "#123456" } });
    fireEvent.blur(screen.getByLabelText("Colore secondario", { exact: true }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ id: "milano", clientPalette: { primary: "#aabbcc", secondary: "#123456" } });
  });

  it("preserva la bozza dopo un conflitto e la reinvia con il retry previsto", async () => {
    const f = setup();
    f.onSave.mockResolvedValueOnce(false);
    const input = screen.getByLabelText("Colore primario", { exact: true });
    fireEvent.change(input, { target: { value: "#abcdef" } });
    fireEvent.blur(input);
    const retry = await screen.findByRole("button", { name: "Riprova salvataggio" });
    expect(input).toHaveValue("#abcdef");
    expect(f.onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0]).toMatchObject({ clientPalette: { primary: "#abcdef", secondary: palette.secondary } });
  });

  it("conserva il codice incompleto digitato durante un salvataggio precedente", async () => {
    const f = setup();
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    f.onSave.mockImplementationOnce(async draft => {
      await pending;
      return structuredClone(draft);
    });
    const primaryPicker = Array.from(f.container.querySelectorAll<HTMLInputElement>('input[type="color"]')).find(input => input.value === palette.primary);
    if (!primaryPicker) throw new Error("Picker primario assente");
    fireEvent.change(primaryPicker, { target: { value: "#778899" } });
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    const secondary = screen.getByLabelText("Colore secondario", { exact: true });
    fireEvent.change(secondary, { target: { value: "#ab" } });
    fireEvent.blur(secondary);
    expect(f.onSave).toHaveBeenCalledTimes(1);
    await act(async () => { finish(); await pending; });
    expect(secondary).toHaveValue("#ab");
    expect(f.onSave).toHaveBeenCalledTimes(1);
    fireEvent.change(secondary, { target: { value: "#aabbcc" } });
    fireEvent.blur(secondary);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0]).toMatchObject({ clientPalette: { primary: "#778899", secondary: "#aabbcc" } });
  });
});
