// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { IndividualStore, MenuDraft } from "@pizzaos/domain";
import { loadMenuImageContext } from "./image-generation-context";
import type { MenuOperations } from "./ordering-contract";

const product = { id: "drink", name: "Aranciata", description: "Bottiglia 33 cl", available: true,
  priceCents: 320, allergens: ["dato non visivo"], ingredients: { orange: 1 },
  options: [{ id: "extra", name: "Guarnizione facoltativa", priceCents: 100, ingredients: {} }] };
const draft: MenuDraft = { id: "draft", name: "Bozza", sections: [], products: [product] };
const store: IndividualStore = { id: "store", name: "Locale", latitude: 0, longitude: 0, acceptingOrders: true,
  slots: [], deliveryBands: [], products: [], ingredients: [{ id: "orange", name: "Arancia", stock: 0 }],
  clientPalette: { primary: "#112233", secondary: "#445566" } };
const actor = { id: "operator", name: "Operatore", email: "operator@example.test" };
function fixture(value = draft, catalog = store, published: MenuDraft = {
  ...draft, id: "published", products: [{ ...product, name: "Aranciata pubblicata", description: "Bottiglia 50 cl" }],
}) {
  const menu: MenuOperations = { workspace: vi.fn(async () => ({ revision: 1, published, drafts: [value] })),
    saveDraft: vi.fn(), removeDraft: vi.fn(), publish: vi.fn(), previewPublication: vi.fn(), updatePublishedSuggestions: vi.fn(), imageAccess: vi.fn(), preferences: vi.fn(), savePreferences: vi.fn() };
  return { menu, catalog: vi.fn(async () => catalog) };
}
describe("saved image context", () => {
  it("uses saved visual facts and admin palette without prices, stock, allergens or optional extras", async () => {
    const service = fixture();
    const result = await loadMenuImageContext(service, actor, "store", "draft", "drink");
    expect(result).toEqual({ title: "Aranciata", description: "Bottiglia 33 cl", ingredients: ["Arancia"], details: [],
      palette: { primary: "#112233", secondary: "#445566" } });
    expect(service.menu.workspace).toHaveBeenCalledWith(actor, "store");
    expect(service.catalog).toHaveBeenCalledWith("store", actor);
  });
  it("uses the shared PizzaOS defaults when no store palette is configured", async () => {
    const result = await loadMenuImageContext(fixture(draft, { ...store, clientPalette: undefined }), actor, "store", "draft", "drink");
    expect(result.palette).toEqual({ primary: "#B74424", secondary: "#0A384F" });
  });
  it("includes the common standard bread without presenting optional breads as included", async () => {
    const value: MenuDraft = { ...draft, products: [{ ...product, productType: "sandwich" }],
      sandwichBreadCatalog: { mode: "dedicated", standardBreadId: "standard", breads: [
        { id: "standard", name: "Pane rustico", description: "Crosta croccante", inventoryIngredientId: "bread", available: true, priceCents: 0 },
        { id: "alternative", name: "Pane ai semi", description: "", inventoryIngredientId: "seeds", available: true, priceCents: 50 }
      ] } };
    const result = await loadMenuImageContext(fixture(value), actor, "store", "draft", "drink");
    expect(result.details).toEqual(["Pane o impasto incluso: Pane rustico. Crosta croccante"]);
  });
  it("uses the current published product while orders are active without reading visual facts from a draft", async () => {
    const service = fixture();
    const published = await loadMenuImageContext(service, actor, "store", "published:published", "drink");
    const privateDraft = await loadMenuImageContext(service, actor, "store", "draft", "drink");
    expect(published).toMatchObject({ title: "Aranciata pubblicata", description: "Bottiglia 50 cl", ingredients: ["Arancia"] });
    expect(privateDraft).toMatchObject({ title: "Aranciata", description: "Bottiglia 33 cl" });
    expect(service.menu.saveDraft).not.toHaveBeenCalled();
    expect(service.menu.publish).not.toHaveBeenCalled();
  });

  it("rejects a replaced publication even when its menu still exists as a draft, and rejects missing published products", async () => {
    const service = fixture({ ...draft, id: "previous-publication" });
    await expect(loadMenuImageContext(service, actor, "store", "published:previous-publication", "drink"))
      .rejects.toMatchObject({ code: "not_found" });
    await expect(loadMenuImageContext(service, actor, "store", "published:published", "removed"))
      .rejects.toMatchObject({ code: "not_found" });
    expect(service.catalog).not.toHaveBeenCalled();
  });

  it("rejects published, removed and unnamed products instead of generating invented content", async () => {
    await expect(loadMenuImageContext(fixture(), actor, "store", "published", "drink")).rejects.toMatchObject({ code: "not_found" });
    await expect(loadMenuImageContext(fixture(), actor, "store", "draft", "removed")).rejects.toMatchObject({ code: "not_found" });
    await expect(loadMenuImageContext(fixture({ ...draft, products: [{ ...product, name: " " }] }), actor, "store", "draft", "drink")).rejects.toMatchObject({ code: "invalid_input" });
  });
});
