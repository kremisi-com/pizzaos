import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuImageGeneration, MenuImageGenerationApi } from "@pizzaos/domain";
import { MenuImageGenerator } from "../features/catalog/components/menu-image-generator";

afterEach(cleanup);

function result(change: Partial<MenuImageGeneration> = {}): MenuImageGeneration {
  return { id: "00000000-0000-4000-8000-000000000001", draftId: "draft", productId: "product-a", status: "succeeded", createdAt: "2026-12-04T12:00:00Z", imageId: "generated-image", ...change };
}

function setup(initial: Partial<{ imageId: string; disabled: boolean }> = {}) {
  const api: MenuImageGenerationApi = {
    start: vi.fn(async () => result({ status: "queued", imageId: undefined })),
    get: vi.fn(async () => result()),
    latest: vi.fn(async () => null)
  };
  const uploadImage = vi.fn<(image: File) => Promise<{ id: string }>>(async () => ({ id: "uploaded-reference" }));
  const onUse = vi.fn<(imageId: string) => Promise<boolean>>(async () => true);
  const props = { api, storeId: "store-a", draftId: "draft", productId: "product-a", uploadImage, onUse, ...initial };
  const view = render(<MenuImageGenerator {...props} />);
  const open = () => fireEvent.click(screen.getByRole("button", { name: /Genera con AI|Vedi immagine generata/ }));
  return { ...view, api, uploadImage, onUse, props, open };
}

describe("generazione immagini nel catalogo admin", () => {
  it("permette di correggere una richiesta rifiutata dopo averne verificato l'assenza", async () => {
    const f = setup();
    vi.mocked(f.api.start).mockRejectedValue(Object.assign(new Error("Foto non valida"), { code: "invalid_input" }));
    vi.mocked(f.api.get).mockRejectedValue(Object.assign(new Error("Non trovata"), { code: "not_found" }));
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Genera immagine" }));
    await screen.findByText("Foto non valida");
    expect(screen.getByLabelText("Indicazioni aggiuntive (facoltative)")).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Una foto" })).toBeEnabled();
  });
  it("recupera un risultato esistente senza avviare altre generazioni né applicarlo automaticamente", async () => {
    const f = setup();
    vi.mocked(f.api.latest).mockResolvedValue(result());
    f.open();
    expect(await screen.findByRole("button", { name: "Usa questa immagine" })).toBeVisible();
    expect(f.api.latest).toHaveBeenCalledWith("store-a", "draft", "product-a");
    expect(f.api.start).not.toHaveBeenCalled();
    expect(f.onUse).not.toHaveBeenCalled();
    expect(screen.getAllByRole("img").some(image => image.getAttribute("src")?.includes("generated-image"))).toBe(true);
  });

  it("applica il solo imageId soltanto dopo la scelta esplicita dell'operatore", async () => {
    const f = setup();
    vi.mocked(f.api.latest).mockResolvedValue(result());
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Usa questa immagine" }));
    await waitFor(() => expect(f.onUse).toHaveBeenCalledWith("generated-image"));
    expect(f.onUse).toHaveBeenCalledOnce();
    expect(f.api.start).not.toHaveBeenCalled();
  });

  it("un'applicazione rifiutata conserva il risultato disponibile", async () => {
    const f = setup();
    vi.mocked(f.api.latest).mockResolvedValue(result());
    f.onUse.mockResolvedValue(false);
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Usa questa immagine" }));
    await waitFor(() => expect(f.onUse).toHaveBeenCalledOnce());
    expect(screen.getByRole("button", { name: "Usa questa immagine" })).toBeVisible();
  });

  it("avvia una richiesta con identità prodotto e indicazioni, senza modello o prompt client", async () => {
    const f = setup();
    f.open();
    const instructions = await screen.findByLabelText("Indicazioni aggiuntive (facoltative)");
    fireEvent.change(instructions, { target: { value: "Vista dall’alto" } });
    fireEvent.click(screen.getByRole("button", { name: "Genera immagine" }));
    await waitFor(() => expect(f.api.start).toHaveBeenCalledOnce());
    const [storeId, request] = vi.mocked(f.api.start).mock.calls[0];
    expect(storeId).toBe("store-a");
    expect(request).toMatchObject({ draftId: "draft", productId: "product-a", instructions: "Vista dall’alto" });
    expect(request.requestId).toMatch(/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i);
    expect(request).not.toHaveProperty("model");
    expect(request).not.toHaveProperty("prompt");
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("carica una foto di riferimento senza applicarla come immagine del prodotto", async () => {
    const f = setup();
    f.open();
    fireEvent.click(await screen.findByRole("radio", { name: "Una foto" }));
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    const photo = new File(["reference-photo"], "foto.png", { type: "image/png" });
    fireEvent.change(fileInput!, { target: { files: [photo] } });
    await waitFor(() => expect(f.uploadImage).toHaveBeenCalledWith(photo));
    expect(f.onUse).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Genera immagine" }));
    await waitFor(() => expect(f.api.start).toHaveBeenCalledOnce());
    expect(vi.mocked(f.api.start).mock.calls[0][1].sourceImageId).toBe("uploaded-reference");
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("rigenera un risultato con un nuovo ID senza sostituire automaticamente la foto", async () => {
    const f = setup();
    const previous = result();
    vi.mocked(f.api.latest).mockResolvedValue(previous);
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Rigenera" }));
    await waitFor(() => expect(f.api.start).toHaveBeenCalledOnce());
    expect(vi.mocked(f.api.start).mock.calls[0][1].requestId).not.toBe(previous.id);
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("recupera il completamento in background senza applicarlo", async () => {
    const f = setup();
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Genera immagine" }));
    await screen.findByRole("button", { name: "Usa questa immagine" }, { timeout: 5000 });
    expect(f.api.get).toHaveBeenCalled();
    expect(f.api.start).toHaveBeenCalledOnce();
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("riconcilia con GET una risposta POST perduta senza inviare una seconda generazione", async () => {
    const f = setup();
    vi.mocked(f.api.start).mockRejectedValue(new TypeError("network disconnected"));
    vi.mocked(f.api.get).mockImplementation(async (_storeId, requestId) => result({ id: requestId }));
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Genera immagine" }));
    await screen.findByRole("button", { name: "Usa questa immagine" });
    expect(f.api.start).toHaveBeenCalledOnce();
    const requestId = vi.mocked(f.api.start).mock.calls[0][1].requestId;
    expect(f.api.get).toHaveBeenCalledWith("store-a", requestId);
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("un esito ancora sconosciuto impedisce di cambiare l'intenzione o inviare un altro POST", async () => {
    const f = setup();
    vi.mocked(f.api.start).mockRejectedValue(new TypeError("network disconnected"));
    vi.mocked(f.api.get).mockRejectedValue(new TypeError("still offline"));
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Genera immagine" }));
    await waitFor(() => expect(f.api.get).toHaveBeenCalled());
    expect(screen.getByLabelText("Indicazioni aggiuntive (facoltative)")).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Una foto" })).toBeDisabled();
    expect(f.api.start).toHaveBeenCalledOnce();
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("una lettura iniziata prima dell'avvio non sostituisce il nuovo risultato", async () => {
    const f = setup();
    const completions: Array<(value: MenuImageGeneration | null) => void> = [];
    vi.mocked(f.api.latest).mockImplementation(() => new Promise(resolve => { completions.push(resolve); }));
    vi.mocked(f.api.start).mockResolvedValue(result());
    f.open();
    fireEvent.click(await screen.findByRole("button", { name: "Genera immagine" }));
    await screen.findByRole("button", { name: "Usa questa immagine" });
    await act(async () => { for (const complete of completions) complete(null); });
    expect(screen.getByRole("button", { name: "Usa questa immagine" })).toBeVisible();
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("una risposta tardiva della sede precedente non appare né si applica al nuovo editor", async () => {
    const f = setup();
    let finish!: (value: MenuImageGeneration | null) => void;
    vi.mocked(f.api.latest).mockImplementation((storeId) => storeId === "store-a"
      ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(null));
    f.open();
    await waitFor(() => expect(f.api.latest).toHaveBeenCalledWith("store-a", "draft", "product-a"));
    f.rerender(<MenuImageGenerator {...f.props} storeId="store-b" productId="product-b" />);
    await act(async () => { finish(result()); });
    expect(f.onUse).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Usa questa immagine" })).not.toBeInTheDocument();
    expect(screen.queryAllByRole("img").some(image => image.getAttribute("src")?.includes("generated-image"))).toBe(false);
  });

  it("ignora il completamento di una lettura dopo l'unmount", async () => {
    const f = setup();
    let finish!: (value: MenuImageGeneration | null) => void;
    vi.mocked(f.api.latest).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    f.open();
    await waitFor(() => expect(f.api.latest).toHaveBeenCalled());
    f.unmount();
    await act(async () => { finish(result()); });
    expect(f.onUse).not.toHaveBeenCalled();
    expect(f.api.start).not.toHaveBeenCalled();
  });

  it("non sovrascrive una foto cambiata mentre l'anteprima era aperta", async () => {
    const f = setup({ imageId: "original-image" });
    vi.mocked(f.api.latest).mockResolvedValue(result());
    f.open();
    await screen.findByRole("button", { name: "Usa questa immagine" });
    f.rerender(<MenuImageGenerator {...f.props} imageId="independently-updated-image" />);
    const apply = screen.queryByRole("button", { name: "Usa questa immagine" });
    if (apply && !apply.hasAttribute("disabled")) fireEvent.click(apply);
    await act(async () => { await Promise.resolve(); });
    expect(f.onUse).not.toHaveBeenCalled();
  });

  it("disabilita l'avvio quando l'editor non può ancora generare dai dati salvati", async () => {
    const f = setup({ disabled: true });
    const launcher = screen.getByRole("button", { name: /Genera con AI|Vedi immagine generata/ });
    if (!launcher.hasAttribute("disabled")) {
      f.open();
      expect(await screen.findByRole("button", { name: "Genera immagine" })).toBeDisabled();
    }
    expect(f.api.start).not.toHaveBeenCalled();
  });
});


it("distingue la proposta nella card e torna ai comandi ordinari dopo l'applicazione", async () => {
  const api: MenuImageGenerationApi = { start: vi.fn(), get: vi.fn(), latest: vi.fn(async () => result()) };
  const onUse = vi.fn(async () => true);
  const content = { photo: <div>Foto attuale</div>, uploadControl: <button>Carica foto</button>, removeControl: <button>Rimuovi foto</button> };
  const props = { api, storeId: "store-a", draftId: "draft", productId: "product-a", imageId: "old-image", uploadImage: vi.fn(), onUse, photoContent: content };
  const view = render(<MenuImageGenerator {...props} />);
  expect(await screen.findByRole("button", { name: "Usa questa immagine" })).toBeVisible();
  expect(screen.queryByText("Foto attuale")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Carica foto" })).not.toBeInTheDocument();
  expect(screen.queryByText("Anteprima pronta")).not.toBeInTheDocument();
  expect(api.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Usa questa immagine" }));
  await waitFor(() => expect(onUse).toHaveBeenCalledWith("generated-image"));
  view.rerender(<MenuImageGenerator {...props} imageId="generated-image" />);
  expect(screen.getByText("Foto attuale")).toBeVisible();
  expect(screen.getByRole("button", { name: "Carica foto" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Genera con AI" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Usa questa immagine" })).not.toBeInTheDocument();
});
