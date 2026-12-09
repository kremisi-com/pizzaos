import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuAdminApi, MenuImageGeneration, MenuImageGenerationApi, MenuWorkspace } from "@pizzaos/domain";
import { OperationalCatalog } from "../features/catalog/components/operational-catalog";
import { AdminToastContext } from "../features/notifications";

afterEach(cleanup);

function setup() {
  const product = { id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true,
    imageId: "foto-corrente", allergens: [], ingredients: {}, options: [] };
  const draft = { id: "bozza", name: "Bozza", products: [product], sections: [{ id: "sezione", name: "Le pizze", productIds: ["pizza"] }] };
  const initial: MenuWorkspace = { revision: 1, published: { ...draft, id: "menu", name: "Menu" }, drafts: [draft] };
  const updatePublished = vi.fn<NonNullable<MenuAdminApi["updatePublished"]>>();
  const read = vi.fn<MenuAdminApi["workspace"]>().mockResolvedValue(initial);
  const generate = vi.fn<MenuImageGenerationApi["start"]>(async (_storeId, request) => ({
    ...request, id: request.requestId, status: "succeeded", createdAt: "2026-12-09T12:00:00Z", imageId: "foto-generata",
  } satisfies MenuImageGeneration));
  const api: MenuAdminApi = { workspace: read, updatePublished, saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn(),
    imageGeneration: { start: generate, get: vi.fn(), latest: vi.fn(async () => null) } };
  const showToast = vi.fn();
  render(<AdminToastContext.Provider value={{ showToast }}>
    <OperationalCatalog api={api} storeId="sede" ingredients={[]} onPublished={vi.fn()} />
  </AdminToastContext.Provider>);
  const confirmed: MenuWorkspace = { ...initial, revision: 2, published: { ...initial.published,
    products: [{ ...product, imageId: "foto-generata", priceCents: 900 }] } };
  return { api, read, updatePublished, generate, showToast, confirmed };
}

async function generatePhoto() {
  fireEvent.click(await screen.findByRole("button", { name: "Torna alla modifica" }));
  fireEvent.click(await screen.findByRole("button", { name: "Modifica Pizza" }));
  fireEvent.click(await screen.findByRole("button", { name: "Genera con AI" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Genera immagine" }));
  fireEvent.click(dialog.getByRole("button", { name: "Genera immagine" }));
  await dialog.findByRole("img", { name: "Anteprima generata del prodotto" });
  return dialog;
}

describe("foto AI del menu pubblicato", () => {
  it("offre un'anteprima privata e conferma solo la foto attesa senza duplicare o ripubblicare", async () => {
    const f = setup();
    let finish!: (value: MenuWorkspace) => void;
    f.updatePublished.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const preview = await generatePhoto();

    expect(f.generate).toHaveBeenCalledWith("sede", expect.objectContaining({ draftId: "published:menu", productId: "pizza" }));
    expect(f.api.imageGeneration?.latest).toHaveBeenCalledWith("sede", "published:menu", "pizza");
    expect(f.updatePublished).not.toHaveBeenCalled();
    fireEvent.click(preview.getByRole("button", { name: "Chiudi generazione immagine" }));
    expect(f.updatePublished).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("button", { name: "Usa questa immagine" }));
    await waitFor(() => expect(f.updatePublished).toHaveBeenCalledWith("sede", {
      menuId: "menu",
      changes: [{ path: ["products", "pizza", "imageId"], expected: "foto-corrente", value: "foto-generata" }],
    }));
    expect(f.showToast).not.toHaveBeenCalledWith("Menu pubblicato.", "success");
    await act(async () => { finish(f.confirmed); });
    await waitFor(() => expect(f.showToast).toHaveBeenCalledWith("Menu pubblicato.", "success"));
    expect(screen.getByRole("img", { name: "Foto di Pizza" }).getAttribute("src")).toContain("foto-generata");
    expect(screen.getByText("9,00 €")).toBeVisible();
    expect(f.api.saveDraft).not.toHaveBeenCalled();
    expect(f.api.publish).not.toHaveBeenCalled();
  });

  it("conserva l'anteprima e la precondizione se nel frattempo cambia la foto pubblica", async () => {
    const f = setup();
    f.updatePublished.mockRejectedValue(Object.assign(new Error("La foto pubblica è cambiata"), { code: "revision_conflict" }));
    const preview = await generatePhoto();
    fireEvent.click(preview.getByRole("button", { name: "Usa questa immagine" }));

    const retry = await screen.findByRole("button", { name: "Riprova salvataggio" });
    expect(screen.getAllByRole("img", { name: "Anteprima generata del prodotto" }).length).toBeGreaterThan(0);
    expect(f.showToast).not.toHaveBeenCalledWith("Menu pubblicato.", "success");
    expect(f.updatePublished).toHaveBeenCalledOnce();
    fireEvent.click(retry);
    await waitFor(() => expect(f.updatePublished).toHaveBeenCalledTimes(2));
    expect(f.updatePublished.mock.calls[1]).toEqual(f.updatePublished.mock.calls[0]);
    expect(f.showToast).not.toHaveBeenCalledWith("Menu pubblicato.", "success");
  });

  it("rilegge dopo una risposta persa e riconosce la foto già applicata senza una seconda scrittura", async () => {
    const f = setup();
    f.updatePublished.mockRejectedValueOnce(new TypeError("Connessione interrotta"));
    const preview = await generatePhoto();
    f.read.mockResolvedValueOnce(f.confirmed);
    fireEvent.click(preview.getByRole("button", { name: "Usa questa immagine" }));

    expect(f.showToast).not.toHaveBeenCalledWith("Menu pubblicato.", "success");
    await waitFor(() => expect(f.updatePublished).toHaveBeenCalledOnce());
    const retry = await screen.findByRole("button", { name: "Riprova salvataggio" });
    const close = screen.queryByRole("button", { name: "Chiudi generazione immagine" });
    if (close) fireEvent.click(close);
    fireEvent.click(retry);
    await waitFor(() => expect(f.showToast).toHaveBeenCalledWith("Menu pubblicato.", "success"));
    expect(f.read).toHaveBeenCalledTimes(2);
    expect(f.updatePublished).toHaveBeenCalledOnce();
    expect(screen.getByRole("img", { name: "Foto di Pizza" }).getAttribute("src")).toContain("foto-generata");
  });
});
