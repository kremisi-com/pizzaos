import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore, StoreLogoApi } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);

function setup(options: { logoImageId?: string | null; isNew?: boolean; upload?: boolean } = {}) {
  const store: IndividualStore = {
    id: "roma", name: "Roma", address: "Via Roma 1", latitude: 41.9, longitude: 12.5,
    acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [], logoImageId: options.logoImageId,
  };
  const onUploadLogo = vi.fn<StoreLogoApi["uploadLogo"]>().mockResolvedValue({ id: "nuovo-logo" });
  const onSave = vi.fn<(draft: IndividualStore, original: IndividualStore, confirmation?: string) => Promise<boolean | IndividualStore>>().mockResolvedValue(true);
  const props = { store, isNew: options.isNew ?? false, section: "profile" as const, busy: false,
    onSearchAddress: vi.fn(async () => []), onSave, ...(options.upload === false ? {} : { onUploadLogo }) };
  const view = render(<StoreConfiguration {...props} />);
  const choose = () => {
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    const file = new File(["logo"], "logo.png", { type: "image/png" });
    fireEvent.change(input!, { target: { files: [file] } });
    return file;
  };
  return { ...view, props, onUploadLogo, onSave, choose };
}

describe("logo nel Profilo della sede", () => {
  it("conserva la conferma indirizzo accodata mentre termina un upload", async () => {
    const f = setup();
    f.rerender(<StoreConfiguration {...f.props} onSearchAddress={async () => [{ address: "Via Roma 2", confirmation: "indirizzo-confermato" }]} />);
    let finishUpload!: (value: { id: string }) => void;
    let finishSave!: (value: boolean) => void;
    f.onUploadLogo.mockImplementationOnce(() => new Promise(resolve => { finishUpload = resolve; }));
    f.onSave.mockImplementationOnce(() => new Promise(resolve => { finishSave = resolve; }));
    f.choose();
    fireEvent.change(screen.getByLabelText("Nome sede"), { target: { value: "Roma Centro" } });
    fireEvent.blur(screen.getByLabelText("Nome sede"));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText("Indirizzo della sede"), { target: { value: "Via Roma 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Cerca indirizzo" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma Via Roma 2" }));
    await act(async () => finishUpload({ id: "logo-con-indirizzo" }));
    await act(async () => finishSave(true));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0]).toMatchObject({ logoImageId: "logo-con-indirizzo", address: "Via Roma 2" });
    expect(f.onSave.mock.calls[1][2]).toBe("indirizzo-confermato");
  });
  it("mostra il controllo per una sede esistente e lo omette senza il port o in creazione", () => {
    const first = setup();
    expect(screen.getByText("Logo")).toBeInTheDocument();
    expect(screen.getByText("Carica logo")).toBeInTheDocument();
    first.unmount();
    const withoutPort = setup({ upload: false });
    expect(withoutPort.container.querySelector('input[type="file"]')).toBeNull();
    withoutPort.unmount();
    const creation = setup({ isNew: true });
    expect(creation.container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Crea sede" })).toBeInTheDocument();
  });

  it("carica il File originale e salva subito il riferimento insieme alle modifiche fatte durante l'upload", async () => {
    const f = setup();
    let complete!: (value: { id: string }) => void;
    f.onUploadLogo.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const file = f.choose();
    expect(f.onUploadLogo).toHaveBeenCalledWith("roma", file);
    const name = screen.getByLabelText("Nome sede");
    fireEvent.change(name, { target: { value: "Roma Centro" } });
    expect(f.onSave).not.toHaveBeenCalled();
    await act(async () => complete({ id: "nuovo-logo" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoImageId: "nuovo-logo", name: "Roma Centro" });
    expect(screen.getByText("Sostituisci logo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rimuovi logo" })).toBeInTheDocument();
  });

  it("conserva il logo precedente quando l'upload fallisce", async () => {
    const f = setup({ logoImageId: "precedente" });
    f.onUploadLogo.mockRejectedValueOnce(new Error("Caricamento non riuscito"));
    f.choose();
    await screen.findByText("Caricamento non riuscito");
    expect(f.onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Sostituisci logo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rimuovi logo" })).toBeInTheDocument();
  });

  it("accoda il logo a un salvataggio in corso conservando le ulteriori modifiche", async () => {
    const f = setup();
    let complete!: (value: IndividualStore) => void;
    f.onSave.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const name = screen.getByLabelText("Nome sede");
    fireEvent.change(name, { target: { value: "Roma Centro" } });
    fireEvent.blur(name);
    expect(f.onSave).toHaveBeenCalledTimes(1);
    f.choose();
    await waitFor(() => expect(f.onUploadLogo).toHaveBeenCalledTimes(1));
    const email = screen.getByLabelText("Email del ristorante");
    fireEvent.change(email, { target: { value: "roma@example.test" } });
    fireEvent.blur(email);
    expect(f.onSave).toHaveBeenCalledTimes(1);
    const saved = { ...f.onSave.mock.calls[0][0], configurationRevision: "salvata" };
    await act(async () => complete(saved));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0]).toMatchObject({ name: "Roma Centro", contactEmail: "roma@example.test", logoImageId: "nuovo-logo", configurationRevision: "salvata" });
    expect(f.onSave.mock.calls[1][1]).toEqual(saved);
  });

  it("conserva la bozza dopo un errore di salvataggio e ritenta soltanto su richiesta", async () => {
    const f = setup({ logoImageId: "precedente" });
    f.onSave.mockResolvedValueOnce(false);
    await act(async () => { f.choose(); });
    const retry = await screen.findByRole("button", { name: "Riprova salvataggio" });
    expect(f.onSave).toHaveBeenCalledTimes(1);
    expect(f.onSave.mock.calls[0][0].logoImageId).toBe("nuovo-logo");
    fireEvent.click(retry);
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0].logoImageId).toBe("nuovo-logo");
    expect(f.onUploadLogo).toHaveBeenCalledTimes(1);
  });

  it("rimuove il logo con null e salvataggio automatico", async () => {
    const f = setup({ logoImageId: "precedente" });
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi logo" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ logoImageId: null });
    expect(f.onUploadLogo).not.toHaveBeenCalled();
  });

  it("non applica il caricamento dopo lo smontaggio del Profilo", async () => {
    const f = setup();
    let complete!: (value: { id: string }) => void;
    f.onUploadLogo.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    f.choose();
    f.unmount();
    await act(async () => complete({ id: "tardivo" }));
    expect(f.onSave).not.toHaveBeenCalled();
  });

  it("un upload della sede precedente non modifica la sede selezionata nel frattempo", async () => {
    const f = setup();
    let complete!: (value: { id: string }) => void;
    f.onUploadLogo.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    f.choose();
    f.rerender(<StoreConfiguration {...f.props} store={{ ...f.props.store, id: "milano", name: "Milano" }} />);
    await act(async () => complete({ id: "logo-roma" }));
    expect(f.onSave).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Nome sede")).toHaveValue("Milano");
    expect(screen.queryByRole("button", { name: "Rimuovi logo" })).not.toBeInTheDocument();
  });
});
