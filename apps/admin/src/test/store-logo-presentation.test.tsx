import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore, StoreLogoApi } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);
const savedCrop = { x: .25, y: .75, zoom: 2 };

function setup(change: Partial<IndividualStore> = {}, options: { isNew?: boolean; section?: "profile" | "inventory" } = {}) {
  const store: IndividualStore = {
    id: "roma", name: "Roma", address: "Via Roma 1", latitude: 41.9, longitude: 12.5,
    acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [],
    logoImageId: "logo-roma", logoBackgroundColor: "#112233", logoCrop: savedCrop, ...change,
  };
  const onUploadLogo = vi.fn<StoreLogoApi["uploadLogo"]>().mockResolvedValue({ id: "nuovo-logo" });
  const onSave = vi.fn<(draft: IndividualStore, original: IndividualStore, confirmation?: string) => Promise<boolean | IndividualStore>>().mockResolvedValue(true);
  const props = { store, isNew: options.isNew ?? false, section: options.section ?? "profile", busy: false,
    onSearchAddress: vi.fn(async () => []), onSave, onUploadLogo };
  const view = render(<StoreConfiguration {...props} />);
  const openCrop = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Ritaglia immagine" }));
    const dialog = screen.getByRole("dialog", { name: "Ritaglia immagine" });
    const image = dialog.querySelector("img");
    if (!image) throw new Error("Anteprima dell'immagine assente");
    Object.defineProperties(image, { naturalWidth: { configurable: true, value: 1600 }, naturalHeight: { configurable: true, value: 900 } });
    await act(async () => { fireEvent.load(image); });
    return dialog;
  };
  return { ...view, props, onSave, onUploadLogo, openCrop };
}

describe("presentazione del logo nel Profilo", () => {
  it("mostra colore e crop salvati e limita i controlli al Profilo delle sedi esistenti", () => {
    const f = setup();
    expect(screen.getByLabelText("Colore dello sfondo")).toHaveValue("#112233");
    expect(screen.getByLabelText("Codice colore dello sfondo")).toHaveValue("#112233");
    expect(screen.getByRole("button", { name: "Ritaglia immagine" })).toBeInTheDocument();
    f.unmount();
    const newStore = setup({}, { isNew: true });
    expect(screen.queryByLabelText("Colore dello sfondo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ritaglia immagine" })).not.toBeInTheDocument();
    newStore.unmount();
    setup({}, { section: "inventory" });
    expect(screen.queryByLabelText("Colore dello sfondo")).not.toBeInTheDocument();
  });

  it("salva subito il picker e il codice esadecimale soltanto al blur", async () => {
    const f = setup();
    fireEvent.change(screen.getByLabelText("Colore dello sfondo"), { target: { value: "#445566" } });
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoBackgroundColor: "#445566", logoCrop: savedCrop });
    await act(async () => {});
    const code = screen.getByLabelText("Codice colore dello sfondo");
    fireEvent.change(code, { target: { value: "#abcdef" } });
    expect(f.onSave).toHaveBeenCalledTimes(1);
    fireEvent.blur(code);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0]).toMatchObject({ logoBackgroundColor: "#abcdef", logoCrop: savedCrop });
    expect(f.onUploadLogo).not.toHaveBeenCalled();
  });

  it("non invia un codice colore incompleto o non esadecimale", async () => {
    const f = setup();
    const code = screen.getByLabelText("Codice colore dello sfondo");
    for (const value of ["#fff", "rosso", "#12345g"]) {
      fireEvent.change(code, { target: { value } });
      fireEvent.blur(code);
      await act(async () => {});
    }
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("ripristina il colore con null preservando immagine e crop", async () => {
    const f = setup();
    fireEvent.click(screen.getByRole("button", { name: "Ripristina colore" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoBackgroundColor: null, logoImageId: "logo-roma", logoCrop: savedCrop });
  });

  it("apre il crop salvato e applica lo zoom senza caricare nuovamente il file", async () => {
    const f = setup();
    const dialog = await f.openCrop();
    const zoom = within(dialog).getByRole("slider", { name: "Zoom" });
    expect(zoom).toHaveValue("2");
    expect(zoom).toHaveAttribute("min", "0.25");
    expect(zoom).toHaveAttribute("max", "5");
    fireEvent.change(zoom, { target: { value: "3" } });
    expect(f.onSave).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Applica ritaglio" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoCrop: { ...savedCrop, zoom: 3 }, logoBackgroundColor: "#112233", logoImageId: "logo-roma" });
    expect(f.onUploadLogo).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("salva il minimo del 25% e sposta il logo verso destra nello spazio libero", async () => {
    const f = setup({ logoCrop: { x: .5, y: .5, zoom: 1 } });
    const dialog = await f.openCrop();
    const zoom = within(dialog).getByRole("slider", { name: "Zoom" });
    const frame = within(dialog).getByRole("group", { name: "Anteprima ritaglio logo" });
    vi.spyOn(frame, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 184, 63));
    fireEvent.change(zoom, { target: { value: ".25" } });
    fireEvent.keyDown(frame, { key: "ArrowRight" });
    expect(zoom).toHaveAttribute("aria-valuetext", "25%");
    expect(within(dialog).getByText("25%")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Applica ritaglio" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0].logoCrop).toEqual({ x: .52, y: .5, zoom: .25 });
  });

  it("abilita e applica il crop di un'immagine già in cache senza un nuovo evento load", async () => {
    const naturalWidth = vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(1600);
    const naturalHeight = vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(900);
    try {
      const f = setup();
      fireEvent.click(screen.getByRole("button", { name: "Ritaglia immagine" }));
      const dialog = screen.getByRole("dialog", { name: "Ritaglia immagine" });
      const apply = within(dialog).getByRole("button", { name: "Applica ritaglio" });
      await waitFor(() => expect(apply).toBeEnabled());
      fireEvent.change(within(dialog).getByRole("slider", { name: "Zoom" }), { target: { value: "3" } });
      expect(f.onSave).not.toHaveBeenCalled();
      fireEvent.click(apply);
      await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
      expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoImageId: "logo-roma", logoCrop: { ...savedCrop, zoom: 3 }, logoBackgroundColor: "#112233" });
      expect(f.onUploadLogo).not.toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      naturalWidth.mockRestore();
      naturalHeight.mockRestore();
    }
  });

  it("ripristina centro e zoom 1 nell'editor prima dell'applicazione esplicita", async () => {
    const f = setup();
    const dialog = await f.openCrop();
    fireEvent.click(within(dialog).getByRole("button", { name: "Ripristina ritaglio" }));
    expect(within(dialog).getByRole("slider", { name: "Zoom" })).toHaveValue("1");
    expect(f.onSave).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Applica ritaglio" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0].logoCrop).toEqual({ x: .5, y: .5, zoom: 1 });
  });

  it("annulla le modifiche e riapre il crop precedente", async () => {
    const f = setup();
    const dialog = await f.openCrop();
    fireEvent.change(within(dialog).getByRole("slider", { name: "Zoom" }), { target: { value: "4" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Annulla" }));
    expect(f.onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(await f.openCrop()).getByRole("slider", { name: "Zoom" })).toHaveValue("2");
  });

  it("Escape annulla il crop senza salvare", async () => {
    const f = setup();
    const dialog = await f.openCrop();
    fireEvent.change(within(dialog).getByRole("slider", { name: "Zoom" }), { target: { value: "4" } });
    fireEvent.keyDown(dialog, { key: "Escape" });
    // Native dialogs emit cancel for Escape; jsdom does not synthesize that default action.
    if (document.body.contains(dialog)) fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("permette lo spostamento con le frecce nella preview focusabile", async () => {
    const f = setup({ logoCrop: { x: .5, y: .5, zoom: 2 } });
    const dialog = await f.openCrop();
    const preview = within(dialog).getByLabelText("Anteprima ritaglio logo");
    expect(preview.tabIndex).toBeGreaterThanOrEqual(0);
    fireEvent.keyDown(preview, { key: "ArrowRight" });
    fireEvent.keyDown(preview, { key: "ArrowDown" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Applica ritaglio" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    const crop = f.onSave.mock.calls[0][0].logoCrop;
    expect(crop).toBeTruthy();
    expect(crop?.x).not.toBe(.5);
    expect(crop?.y).not.toBe(.5);
    expect(crop?.x).toBeGreaterThanOrEqual(0);
    expect(crop?.x).toBeLessThanOrEqual(1);
    expect(crop?.y).toBeGreaterThanOrEqual(0);
    expect(crop?.y).toBeLessThanOrEqual(1);
    expect(crop?.zoom).toBe(2);
  });

  it("permette il trascinamento pointer nell'editor senza applicare prima della conferma", async () => {
    const f = setup({ logoCrop: { x: .5, y: .5, zoom: 2 } });
    const dialog = await f.openCrop();
    const preview = within(dialog).getByLabelText("Anteprima ritaglio logo");
    vi.spyOn(preview, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 368, bottom: 126, width: 368, height: 126, toJSON: () => ({}) });
    Object.defineProperty(preview, "setPointerCapture", { configurable: true, value: vi.fn() });
    Object.defineProperty(preview, "releasePointerCapture", { configurable: true, value: vi.fn() });
    const image = dialog.querySelector("img");
    if (!image) throw new Error("Anteprima dell'immagine assente");
    Object.defineProperties(image, { naturalWidth: { configurable: true, value: 1600 }, naturalHeight: { configurable: true, value: 900 } });
    fireEvent.load(image);
    const pointer = (type: string, clientX: number, clientY: number) => {
      const event = new MouseEvent(type, { bubbles: true, clientX, clientY, buttons: type === "pointerup" ? 0 : 1 });
      Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "mouse" }, isPrimary: { value: true } });
      fireEvent(preview, event);
    };
    pointer("pointerdown", 100, 50);
    pointer("pointermove", 130, 65);
    pointer("pointerup", 130, 65);
    expect(f.onSave).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Applica ritaglio" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    const crop = f.onSave.mock.calls[0][0].logoCrop;
    expect(crop).toBeTruthy();
    expect(crop?.x !== .5 || crop?.y !== .5).toBe(true);
    expect(crop?.x).toBeGreaterThanOrEqual(0);
    expect(crop?.x).toBeLessThanOrEqual(1);
    expect(crop?.y).toBeGreaterThanOrEqual(0);
    expect(crop?.y).toBeLessThanOrEqual(1);
    expect(crop?.zoom).toBe(2);
  });

  it("sostituisce il file azzerando il crop ma conservando il colore", async () => {
    const f = setup();
    const input = f.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Controllo di caricamento logo assente");
    const original = new File(["logo"], "logo.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [original] } });
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onUploadLogo).toHaveBeenCalledWith("roma", original);
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoImageId: "nuovo-logo", logoBackgroundColor: "#112233" });
    expect(f.onSave.mock.calls[0][0].logoCrop == null).toBe(true);
  });

  it("rimuove il file azzerando il crop ma conservando il colore", async () => {
    const f = setup();
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi logo" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoImageId: null, logoBackgroundColor: "#112233" });
    expect(f.onSave.mock.calls[0][0].logoCrop == null).toBe(true);
    expect(screen.queryByRole("button", { name: "Ritaglia immagine" })).not.toBeInTheDocument();
  });

  it("chiude l'editor quando cambia sede e non trasferisce le modifiche", async () => {
    const f = setup();
    const dialog = await f.openCrop();
    fireEvent.change(within(dialog).getByRole("slider", { name: "Zoom" }), { target: { value: "4" } });
    f.rerender(<StoreConfiguration {...f.props} store={{ ...f.props.store, id: "milano", name: "Milano", logoBackgroundColor: "#445566", logoCrop: null }} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Codice colore dello sfondo")).toHaveValue("#445566");
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("conserva il crop in bozza dopo un conflitto e offre il normale retry esplicito", async () => {
    const f = setup();
    f.onSave.mockResolvedValueOnce(false);
    const dialog = await f.openCrop();
    fireEvent.change(within(dialog).getByRole("slider", { name: "Zoom" }), { target: { value: ".25" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Applica ritaglio" }));
    const retry = await screen.findByRole("button", { name: "Riprova salvataggio" });
    expect(f.onSave).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0]).toMatchObject({ logoCrop: { ...savedCrop, zoom: .25 }, logoBackgroundColor: "#112233" });
    expect(f.onUploadLogo).not.toHaveBeenCalled();
  });
});
