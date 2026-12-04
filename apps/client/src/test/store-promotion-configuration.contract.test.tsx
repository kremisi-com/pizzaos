import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore, PublicStorePromotion, StorePromotionsClientApi } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { StorePromotionsCarousel, StorePromotionsScreen } from "../features/store-promotions";

const promotion: PublicStorePromotion = { id: "one", storeId: "store-a", revision: 1, title: "Offerta Menu", caption: "Una proposta", description: "Descrizione",
  productId: "menu", imageId: null, imagePosition: { x: .5, y: .5 }, offer: { kind: "price", value: 300 }, startsAt: null, endsAt: null, inHome: true };
function api(): StorePromotionsClientApi { return { list: vi.fn(async () => [promotion]), context: vi.fn(), activationContext: vi.fn(), activate: vi.fn() }; }
afterEach(() => { cleanupDom(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe("promozioni: configurazione con variazioni e confini temporali", () => {
  it("una variante Menu più economica resta configurabile con totale promozionale zero", async () => {
    const catalog: IndividualStore = { id: "store-a", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true, ingredients: [], slots: [], deliveryBands: [], products: [
      { id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [], productType: "product" },
      { id: "menu", name: "Menu in offerta", productType: "meal", description: "", priceCents: 1000, available: true, allergens: [], ingredients: {}, options: [],
        meal: { steps: [{ id: "choice", name: "Scelta", alternatives: [{ productId: "pizza", priceCents: -500 }] }] } },
    ] };
    const port = api(); vi.mocked(port.context).mockResolvedValue({ promotion, catalog, catalogRevision: "catalog-v1" });
    vi.mocked(port.activate).mockImplementation(async (_storeId, _id, input) => ({ id: "menu-grant", promotion, line: { ...input.line, promotionActivationId: "menu-grant" } }));
    const onAdd = vi.fn(async () => {});
    renderDom(<StorePromotionsScreen api={port} storeId="store-a" promotionId={promotion.id} onAdd={onAdd} />);
    fireEvent.click(await screen.findByRole("button", { name: "Attiva promozione" }));
    fireEvent.click(await screen.findByRole("radio", { name: /^Pizza/ }));
    const add = screen.getByRole<HTMLButtonElement>("button", { name: /Aggiungi al carrello/ });
    expect(add.disabled).toBe(false); expect(add.textContent).toMatch(/0,00/);
    fireEvent.click(add); await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(vi.mocked(port.activate).mock.calls[0][2].line.mealSelections).toMatchObject([{ productId: "pizza" }]);
  });

  it("rilegge una volta alla scadenza annunciata dal servizio senza polling continuo", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2030-01-01T12:00:00Z"));
    const port = api();
    port.schedule = vi.fn<NonNullable<StorePromotionsClientApi["schedule"]>>()
      .mockResolvedValueOnce({ items: [promotion], nextChangeAt: "2030-01-01T12:01:00Z", serverNow: "2030-01-01T12:00:00Z" })
      .mockResolvedValue({ items: [], nextChangeAt: null, serverNow: "2030-01-01T12:01:00Z" });
    renderDom(<StorePromotionsCarousel api={port} storeId="store-a" />);
    await act(async () => { await Promise.resolve(); });
    expect(port.schedule).toHaveBeenCalledTimes(1); expect(screen.getByText(promotion.title)).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_100); });
    expect(port.schedule).toHaveBeenCalledTimes(2); expect(screen.queryByText(promotion.title)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(port.schedule).toHaveBeenCalledTimes(2);
  });
});
