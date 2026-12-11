import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IndividualLine, IndividualStore, PublicStorePromotion, PurchasableStorePromotion, StorePromotionActivation, StorePromotionsClientApi } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { StorePromotionsCarousel, StorePromotionsScreen } from "../features/store-promotions";

const promotion = (id: string, title: string): PurchasableStorePromotion => ({
  id, storeId: "store-a", revision: 1, title, caption: "Una descrizione integrale che supera lo spazio disponibile nel banner e deve restare conservata",
  description: "Descrizione completa", productId: "pizza", imageId: null, imagePosition: { x: .5, y: .5 },
  offer: { kind: "price", value: 800 }, startsAt: null, endsAt: null, inHome: true,
});

describe("attivazione promozionale dal dettaglio", () => {
  const item = promotion("one", "Il bosco conviene");
  const catalog: IndividualStore = { id: "store-a", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [], slots: [], deliveryBands: [], products: [
    { id: "pizza", name: "Pizza", description: "", priceCents: 1000, available: true, allergens: [], ingredients: {}, options: [] },
  ] };
  const selected: IndividualLine = { productId: "pizza", quantity: 1, optionIds: [], notes: "" };
  const grant: StorePromotionActivation = { id: "grant-one", promotion: item, line: { ...selected, promotionActivationId: "grant-one" } };
  function detail() {
    const f = fixture([item]); vi.mocked(f.api.context).mockResolvedValue({ promotion: item, catalog, catalogRevision: "catalog-v1" }); vi.mocked(f.api.activate).mockResolvedValue(grant);
    const onAdd = vi.fn<(value: StorePromotionActivation) => Promise<void>>(async () => {});
    renderDom(<StorePromotionsScreen api={f.api} storeId="store-a" promotionId={item.id} onAdd={onAdd} />);
    return { ...f, onAdd };
  }

  it("dopo un esito incerto riprende la stessa aggiunta senza una seconda intenzione commerciale", async () => {
    const f = detail(); f.onAdd.mockRejectedValueOnce(new TypeError("Risposta persa dopo aggiunta"));
    fireEvent.click(await screen.findByRole("button", { name: "Attiva promozione" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi" }));
    const recovery = await screen.findByRole("button", { name: "Recupera aggiunta" });
    const first = vi.mocked(f.api.activate).mock.calls[0]; expect(first[0]).toBe("store-a"); expect(first[1]).toBe(item.id);
    expect(first[2].line.quantity).toBe(1); expect(first[2].line).not.toHaveProperty("priceCents");
    fireEvent.click(recovery);
    await screen.findByText("Promozione aggiunta al carrello.");
    for (const call of vi.mocked(f.api.activate).mock.calls) expect(call).toEqual(first);
    expect(f.onAdd).toHaveBeenCalledTimes(2); expect(f.onAdd.mock.calls[0][0]).toEqual(f.onAdd.mock.calls[1][0]);
  });

  it("una sospensione prima della conferma non aggiunge una riga e non lascia un retry ambiguo", async () => {
    const f = detail(); vi.mocked(f.api.activate).mockRejectedValueOnce(Object.assign(new Error("Promozione non disponibile"), { code: "product_unavailable" }));
    fireEvent.click(await screen.findByRole("button", { name: "Attiva promozione" }));
    fireEvent.click(await screen.findByRole("button", { name: "Aggiungi" }));
    await screen.findByText("Promozione non disponibile"); expect(f.onAdd).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Recupera aggiunta" })).toBeNull();
  });

  it("recupera l’attivazione del premio già confermata senza crearne una nuova", async () => {
    const reward: PublicStorePromotion = { ...item, id: "award", audience: "monthly-award", inHome: false };
    const recovered = { ...grant, promotion: reward };
    const f = fixture([]);
    vi.mocked(f.api.context).mockResolvedValue({ promotion: reward, catalog, catalogRevision: "catalog-v1", recoveredActivation: recovered });
    const onAdd = vi.fn(async () => {});
    renderDom(<StorePromotionsScreen api={f.api} storeId="store-a" promotionId={reward.id} onAdd={onAdd} />);
    fireEvent.click(await screen.findByRole("button", { name: "Recupera aggiunta" }));
    await screen.findByText("Promozione aggiunta al carrello.");
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(recovered);
    expect(f.api.activate).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Aggiungi un’altra promozione" })).toBeNull();
  });

  it("evita di aggiungere in un altro carrello il premio già vincolato a un gruppo", async () => {
    const reward: PublicStorePromotion = { ...item, id: "award", audience: "monthly-award", inHome: false };
    const f = fixture([]);
    vi.mocked(f.api.context).mockResolvedValue({ promotion: reward, catalog, catalogRevision: "catalog-v1",
      recoveredActivation: { ...grant, promotion: reward }, recoveredGroupId: "group-a" });
    const onAdd = vi.fn(async () => {});
    renderDom(<StorePromotionsScreen api={f.api} storeId="store-a" promotionId={reward.id} groupId="group-b" onAdd={onAdd} />);
    fireEvent.click(await screen.findByRole("button", { name: "Recupera aggiunta" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
  });
});
function fixture(items: PublicStorePromotion[]) {
  const api: StorePromotionsClientApi = {
    list: vi.fn(async () => items), context: vi.fn(), activationContext: vi.fn(), activate: vi.fn(),
  };
  return { api };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
const scrollDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollTo");
beforeEach(() => { Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() }); });
afterEach(() => {
  cleanupDom(); vi.restoreAllMocks();
  if (scrollDescriptor) Object.defineProperty(HTMLElement.prototype, "scrollTo", scrollDescriptor);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

describe("carosello promozioni: contratto pubblico", () => {
  it("non mostra un blocco o un link promozionale quando non ci sono offerte", async () => {
    const f = fixture([]); const view = renderDom(<StorePromotionsCarousel api={f.api} storeId="store-a" />);
    await waitFor(() => expect(f.api.list).toHaveBeenCalledWith("store-a"));
    expect(screen.queryByRole("link", { name: /Visualizza promozioni/i })).toBeNull();
    expect(view.container.textContent).not.toContain("Il bosco");
  });

  it("una sola promozione conserva didascalia e link senza comandi di paginazione", async () => {
    const item = promotion("one", "Il bosco conviene"); const f = fixture([item]);
    renderDom(<StorePromotionsCarousel api={f.api} storeId="store-a" />);
    await screen.findByText(item.title);
    expect(screen.getByText(item.caption)).toBeTruthy();
    const link = screen.getByRole("link", { name: /Visualizza promozioni/i });
    expect(link.getAttribute("href")).toContain("promozioni");
    expect(screen.queryAllByRole("button").length).toBe(0);
    expect(f.api.activate).not.toHaveBeenCalled();
  });

  it("tre offerte hanno tre selettori e il link rimane esterno alle slide al cambio selezione", async () => {
    const items = [promotion("one", "Il bosco conviene"), promotion("two", "La coppia perfetta"), promotion("three", "Serata in compagnia")];
    const f = fixture(items); renderDom(<StorePromotionsCarousel api={f.api} storeId="store-a" />);
    await screen.findByText(items[0].title);
    const controls = screen.getAllByRole("button"); expect(controls).toHaveLength(3);
    const link = screen.getByRole("link", { name: /Visualizza promozioni/i });
    fireEvent.click(controls[1]);
    expect(screen.getByRole("link", { name: /Visualizza promozioni/i })).toBe(link);
    expect(link.contains(controls[1])).toBe(false);
    expect(f.api.activate).not.toHaveBeenCalled();
  });

  it("un cambio sede non mostra il risultato tardivo della sede precedente", async () => {
    const pending = deferred<PublicStorePromotion[]>(); const f = fixture([promotion("b", "Promozione seconda sede")]);
    vi.mocked(f.api.list).mockImplementationOnce(() => pending.promise);
    const view = renderDom(<StorePromotionsCarousel key="a" api={f.api} storeId="store-a" />);
    view.rerender(<StorePromotionsCarousel key="b" api={f.api} storeId="store-b" />);
    await screen.findByText("Promozione seconda sede");
    await act(async () => { pending.resolve([promotion("a", "Risposta superata")]); });
    expect(screen.queryByText("Risposta superata")).toBeNull();
    expect(screen.getByText("Promozione seconda sede")).toBeTruthy();
  });
});
