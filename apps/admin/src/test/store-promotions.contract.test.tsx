import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualProduct, MenuImageGeneration, StorePromotion, StorePromotionsAdminApi } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { StorePromotionEditor, StorePromotionsPanel } from "../features/store-promotions";

const product: IndividualProduct = { id: "pizza", name: "Pizza ai funghi", description: "", priceCents: 1000, available: true, ingredients: {}, options: [], allergens: [], standaloneAvailable: false };
const original: StorePromotion = {
  id: "one", storeId: "store-a", revision: 1, suspended: false, published: null, createdAt: "2030-01-01T10:00:00Z",
  draft: { title: "Il bosco conviene", caption: "Pizza ai funghi in offerta", description: "Descrizione originale", productId: "pizza", imageId: null,
    imagePosition: { x: .5, y: .5 }, offer: { kind: "price", value: 800 }, startsAt: null, endsAt: null, inHome: true },
};
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function fixture() {
  let saved = structuredClone(original);
  const api: StorePromotionsAdminApi = {
    list: vi.fn(async () => ({ items: [structuredClone(saved)], homeOrder: [saved.id] })), create: vi.fn(),
    save: vi.fn<StorePromotionsAdminApi["save"]>(async (_storeId, _id, input) => {
      const next = structuredClone(saved.draft);
      for (const [field, change] of Object.entries(input.changes)) Object.assign(next, { [field]: change.value });
      saved = { ...saved, revision: saved.revision + 1, draft: next }; return structuredClone(saved);
    }), publish: vi.fn(async () => ({ ...saved, published: structuredClone(saved.draft), revision: saved.revision + 1 })),
    suspend: vi.fn(), reorder: vi.fn(), uploadImage: vi.fn(),
  };
  return { api, onSaved: vi.fn(), onClose: vi.fn(), setSaved: (value: StorePromotion) => { saved = structuredClone(value); } };
}
const title = () => screen.getByLabelText<HTMLInputElement>("Titolo");
const caption = () => screen.getByLabelText<HTMLInputElement>("Didascalia breve");
function editTitle(value: string) { fireEvent.change(title(), { target: { value } }); fireEvent.blur(title()); }
afterEach(() => { cleanupDom(); vi.restoreAllMocks(); });

describe("promozioni admin: contratto editor e concorrenza", () => {
  it("conserva l’errore di sospensione se fallisce anche la rilettura", async () => {
    const f = fixture();
    f.setSaved({ ...original, published: original.draft });
    vi.mocked(f.api.suspend).mockRejectedValueOnce(new Error("Sospensione incerta"));
    renderDom(<StorePromotionsPanel api={f.api} storeId="store-a" products={[product]} />);
    const suspend = await screen.findByRole("button", { name: /^Sospendi/ });
    vi.mocked(f.api.list).mockRejectedValueOnce(new Error("Elenco non disponibile"));
    fireEvent.click(suspend);
    await waitFor(() => expect(f.api.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(suspend.hasAttribute("disabled")).toBe(false));
    expect(screen.getByRole("alert").textContent).toBe("Sospensione incerta");
    expect(f.api.suspend).toHaveBeenCalledTimes(1);
  });

  it("il refresh operativo mantiene aperto l’editor e la sezione selezionata", async () => {
    const f = fixture();
    const view = renderDom(<StorePromotionsPanel api={f.api} storeId="store-a" products={[product]} refreshVersion={0} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Modifica/ }));
    await screen.findByLabelText("Titolo"); fireEvent.click(screen.getByRole("button", { name: "Offerta" }));
    await screen.findByLabelText("Prodotto o Menu/Box");
    view.rerender(<StorePromotionsPanel api={f.api} storeId="store-a" products={[product]} refreshVersion={1} />);
    await waitFor(() => expect(f.api.list).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText("Prodotto o Menu/Box")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Offerta" }).getAttribute("aria-pressed")).toBe("true");
  });
  it("salva il titolo al blur con precondizione originale senza pubblicarlo", async () => {
    const f = fixture(); renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    fireEvent.change(title(), { target: { value: "Bosco in festa" } }); expect(f.api.save).not.toHaveBeenCalled();
    fireEvent.blur(title());
    await waitFor(() => expect(f.api.save).toHaveBeenCalledWith("store-a", "one", { changes: { title: { expected: original.draft.title, value: "Bosco in festa" } } }));
    expect(f.api.publish).not.toHaveBeenCalled();
  });

  it("riserva la promozione e la rimuove dalla home in un unico salvataggio", async () => {
    const f = fixture();
    renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Visibilità" }));
    fireEvent.change(screen.getByLabelText("Destinazione"), { target: { value: "monthly-award" } });
    await waitFor(() => expect(f.api.save).toHaveBeenCalledWith("store-a", "one", { changes: {
      audience: { expected: "public", value: "monthly-award" }, inHome: { expected: true, value: false }
    } }));
    expect(screen.queryByLabelText("Mostra nella home")).toBeNull();
    expect(f.api.publish).not.toHaveBeenCalled();
  });

  it("conserva la didascalia intera nel salvataggio senza aggiungere ellissi ai dati", async () => {
    const f = fixture(); renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    const text = "Una descrizione lunga della promozione che deve essere conservata integralmente anche se nel banner manca spazio";
    fireEvent.change(caption(), { target: { value: text } }); fireEvent.blur(caption());
    await waitFor(() => expect(f.api.save).toHaveBeenCalledWith("store-a", "one", { changes: { caption: { expected: original.draft.caption, value: text } } }));
    expect(caption().value).toBe(text);
  });

  it("non riscrive un campo indipendente aggiornato sul server", async () => {
    const f = fixture(); vi.mocked(f.api.save).mockResolvedValueOnce({ ...original, revision: 2, draft: { ...original.draft, title: "Bosco in festa", caption: "Testo modificato altrove" } });
    renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    editTitle("Bosco in festa");
    await waitFor(() => expect(caption().value).toBe("Testo modificato altrove"));
    expect(f.api.save).toHaveBeenCalledTimes(1);
  });

  it("accoda la modifica e cambia expected solo dopo la conferma della propria scrittura", async () => {
    const f = fixture(); const gate = deferred<StorePromotion>(); vi.mocked(f.api.save).mockImplementationOnce(() => gate.promise);
    renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    editTitle("Primo titolo"); await waitFor(() => expect(f.api.save).toHaveBeenCalledTimes(1)); editTitle("Secondo titolo");
    await act(async () => { gate.resolve({ ...original, revision: 2, draft: { ...original.draft, title: "Primo titolo" } }); });
    await waitFor(() => expect(f.api.save).toHaveBeenCalledTimes(2));
    expect(vi.mocked(f.api.save).mock.calls[1]).toEqual(["store-a", "one", { changes: { title: { expected: "Primo titolo", value: "Secondo titolo" } } }]);
    expect(title().value).toBe("Secondo titolo");
  });

  it("ferma la coda e conserva la bozza se lo stesso campo è cambiato altrove", async () => {
    const f = fixture(); const gate = deferred<StorePromotion>(); vi.mocked(f.api.save).mockImplementationOnce(() => gate.promise);
    renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    editTitle("Primo titolo"); await waitFor(() => expect(f.api.save).toHaveBeenCalledTimes(1)); editTitle("Secondo titolo");
    await act(async () => { gate.resolve({ ...original, revision: 3, draft: { ...original.draft, title: "Modifica remota" } }); });
    await screen.findByRole("alert"); expect(title().value).toBe("Secondo titolo"); expect(f.api.save).toHaveBeenCalledTimes(1);
  });

  it("riconcilia una risposta persa leggendo prima di ripetere una scrittura già riuscita", async () => {
    const f = fixture();
    vi.mocked(f.api.save).mockImplementationOnce(async () => { f.setSaved({ ...original, revision: 2, draft: { ...original.draft, title: "Bosco in festa" } }); throw new TypeError("Lost response"); });
    renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    editTitle("Bosco in festa"); fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.api.list).toHaveBeenCalledWith("store-a"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull()); expect(f.api.save).toHaveBeenCalledTimes(1);
  });

  it("non applica risposte tardive o prosegue la coda dopo un cambio sede", async () => {
    const f = fixture(); const gate = deferred<StorePromotion>(); vi.mocked(f.api.save).mockImplementationOnce(() => gate.promise);
    const view = renderDom(<StorePromotionEditor key="a" api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    editTitle("Primo titolo"); await waitFor(() => expect(f.api.save).toHaveBeenCalledTimes(1)); editTitle("Secondo titolo");
    view.rerender(<StorePromotionEditor key="b" api={f.api} storeId="store-b" initial={{ ...original, storeId: "store-b" }} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    await act(async () => { gate.resolve({ ...original, revision: 2, draft: { ...original.draft, title: "Primo titolo" } }); });
    expect(title().value).toBe(original.draft.title); expect(f.api.save).toHaveBeenCalledTimes(1); expect(f.onSaved).not.toHaveBeenCalled();
  });

  it("recupera l’immagine AI senza applicarla e salva il riferimento solo dopo la scelta esplicita", async () => {
    const f = fixture(); const generated: MenuImageGeneration = { id: "generation-one", draftId: original.id, productId: product.id,
      status: "succeeded", createdAt: "2030-01-01T10:00:00Z", imageId: "generated-promo-image" };
    f.api.imageGeneration = { start: vi.fn(), get: vi.fn(async () => generated), latest: vi.fn(async () => generated) };
    renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: /Genera con AI|Vedi immagine generata/ }));
    const [use] = await screen.findAllByRole("button", { name: "Usa questa immagine" });
    expect(f.api.imageGeneration.latest).toHaveBeenCalledWith("store-a", original.id, product.id);
    expect(f.api.imageGeneration.start).not.toHaveBeenCalled(); expect(f.api.save).not.toHaveBeenCalled();
    fireEvent.click(use);
    await waitFor(() => expect(f.api.save).toHaveBeenCalledWith("store-a", original.id, { changes: { imageId: { expected: null, value: generated.imageId } } }));
    expect(f.api.publish).not.toHaveBeenCalled();
  });

  it("non sovrascrive una foto cambiata mentre si recupera l’immagine generata", async () => {
    const f = fixture(); const gate = deferred<MenuImageGeneration | null>();
    const generated: MenuImageGeneration = { id: "generation-one", draftId: original.id, productId: product.id,
      status: "succeeded", createdAt: "2030-01-01T10:00:00Z", imageId: "generated-promo-image" };
    f.api.imageGeneration = { start: vi.fn(), get: vi.fn(async () => generated), latest: vi.fn(() => gate.promise) };
    const view = renderDom(<StorePromotionEditor api={f.api} storeId="store-a" initial={original} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    fireEvent.click(await screen.findByRole("button", { name: /Genera con AI|Vedi immagine generata/ }));
    await waitFor(() => expect(f.api.imageGeneration!.latest).toHaveBeenCalled());
    const remote = { ...original, revision: 2, draft: { ...original.draft, imageId: "another-photo" } };
    view.rerender(<StorePromotionEditor api={f.api} storeId="store-a" initial={remote} products={[product]} onSaved={f.onSaved} onClose={f.onClose} />);
    await act(async () => { gate.resolve(generated); });
    const [use] = await screen.findAllByRole<HTMLButtonElement>("button", { name: "Usa questa immagine" });
    if (!use.disabled) fireEvent.click(use);
    await waitFor(() => expect(f.api.save).not.toHaveBeenCalled());
  });
});
