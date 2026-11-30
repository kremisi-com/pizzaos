import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore, StoreHeaderApi } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";

afterEach(cleanup);

function setup(options: { headerImageId?: string | null; isNew?: boolean; upload?: boolean } = {}) {
  const store: IndividualStore = {
    id: "roma", name: "Roma", address: "Via Roma 1", latitude: 41.9, longitude: 12.5,
    acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [], headerImageId: options.headerImageId,
  };
  const onUploadHeader = vi.fn<StoreHeaderApi["uploadHeader"]>().mockResolvedValue({ id: "nuovo-header" });
  const onSave = vi.fn<(draft: IndividualStore, original: IndividualStore, confirmation?: string) => Promise<boolean | IndividualStore>>().mockResolvedValue(true);
  const props = { store, isNew: options.isNew ?? false, section: "profile" as const, busy: false,
    onSearchAddress: vi.fn(async () => []), onSave, ...(options.upload === false ? {} : { onUploadHeader }) };
  const view = render(<StoreConfiguration {...props} />);
  const choose = () => {
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    const file = new File(["logo"], "logo.png", { type: "image/png" });
    fireEvent.change(input!, { target: { files: [file] } });
    return file;
  };
  return { ...view, props, onUploadHeader, onSave, choose };
}

describe("immagine header nel Profilo", () => {
  it("mostra l’immagine attuale come predefinita e salva automaticamente un upload", async () => {
    const f = setup();
    expect(screen.getByRole("img", { name: "Anteprima immagine header" }).getAttribute("src")).toContain("photo-1513104890138-7c749659a591");
    const file = f.choose();
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(1));
    expect(f.onUploadHeader).toHaveBeenCalledWith("roma", file);
    expect(f.onSave.mock.calls[0][0]).toMatchObject({ headerImageId: "nuovo-header" });
    fireEvent.click(screen.getByRole("button", { name: "Ripristina immagine predefinita" }));
    await waitFor(() => expect(f.onSave).toHaveBeenCalledTimes(2));
    expect(f.onSave.mock.calls[1][0].headerImageId).toBeNull();
  });
  it("mantiene l’immagine precedente quando il caricamento fallisce", async () => {
    const f = setup({ headerImageId: "precedente" });
    f.onUploadHeader.mockRejectedValueOnce(new Error("Upload fallito"));
    f.choose();
    expect(await screen.findByRole("alert")).toHaveTextContent("Upload fallito");
    expect(f.onSave).not.toHaveBeenCalled();
    expect(screen.getByRole("img", { name: "Anteprima immagine header" }).getAttribute("src")).toContain("precedente");
  });
  it("non applica un upload tardivo alla nuova sede", async () => {
    const f = setup();
    let complete!: (value: { id: string }) => void;
    f.onUploadHeader.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    f.choose();
    f.rerender(<StoreConfiguration {...f.props} store={{ ...f.props.store, id: "milano" }} />);
    await act(async () => complete({ id: "tardivo" }));
    expect(f.onSave).not.toHaveBeenCalled();
  });
});
