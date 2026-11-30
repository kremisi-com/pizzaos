import { describe, expect, it } from "vitest";
import { cleanupMenuSnapshot } from "./cleanup-menu-choices";

function product(groupName = "Scegli la pizza") {
  return {
    id: "product-a", name: "Prodotto", priceCents: 100,
    groups: [
      { id: "legacy-group", name: groupName, optionIds: ["exclusive-option", "shared-option"] },
      { id: "valid-group", name: "Aggiunte", optionIds: ["shared-option"] },
    ],
    options: [
      { id: "exclusive-option", name: "Opzione esclusiva", priceCents: 10 },
      { id: "shared-option", name: "Opzione condivisa", priceCents: 20 },
      { id: "unreferenced-option", name: "Opzione non referenziata", priceCents: 30 },
    ],
  };
}

function snapshot() {
  return {
    stores: {
      "store-a": { id: "store-a", name: "Sede", products: [product()] },
      "store-b": { id: "store-b", name: "Altra sede", products: [{ ...product("Aggiunte speciali"), id: "product-b" }] },
    },
    orders: { "order-a": { id: "order-a", quote: { totalCents: 110, products: [product()] } } },
    menuDrafts: {
      "store-a": { revision: 7, drafts: [{ id: "draft-a", products: [product("Scegli l'impasto")] }] },
    },
  };
}

function cleanedProduct(source = product()) {
  return { ...source, groups: source.groups.filter((group) => group.id !== "legacy-group"), options: source.options.filter((option) => option.id !== "exclusive-option") };
}

describe("legacy menu cleanup public contract", () => {
  it("removes exactly the obsolete group and its exclusive option from the documented minimal snapshot", () => {
    const input = {
      stores: { s: { id: "s", products: [{ id: "p", name: "Prodotto", priceCents: 100, groups: [{ id: "g", name: "Scegli la pizza", optionIds: ["o"] }], options: [{ id: "o", priceCents: 10 }] }] } },
      orders: { o: { quote: { totalCents: 110 } } }, menuDrafts: {},
    };
    const result = cleanupMenuSnapshot(input);
    expect(result.snapshot).toEqual({
      stores: { s: { id: "s", products: [{ id: "p", name: "Prodotto", priceCents: 100, groups: [], options: [] }] } },
      orders: input.orders, menuDrafts: {},
    });
    expect(result.changes).toEqual([{ storeId: "s", productId: "p", draftId: null, groupIds: ["g"], optionIds: ["o"] }]);
  });

  it.each(["SCEGLI LA PIZZA", "  Scegli   la pizza  ", "Scegli l'impasto", "  SCEGLI   L’IMPASTO "])(
    "normalizes only the matching legacy group name: %s", (name) => {
      const source = product(name);
      const input = { stores: { s: { id: "s", products: [source] } }, orders: {}, menuDrafts: {} };
      const result = cleanupMenuSnapshot(input);
      expect(result.snapshot).toEqual({ stores: { s: { id: "s", products: [cleanedProduct(source)] } }, orders: {}, menuDrafts: {} });
      expect(result.changes).toEqual([{ storeId: "s", productId: "product-a", draftId: null, groupIds: ["legacy-group"], optionIds: ["exclusive-option"] }]);
    },
  );

  it("preserves shared and unrelated options with their original names and prices", () => {
    const result = cleanupMenuSnapshot(snapshot());
    expect(result.snapshot).toMatchObject({
      stores: { "store-a": { products: [cleanedProduct()] } },
    });
  });

  it("cleans current products and drafts and reports the precise IDs of each change", () => {
    const result = cleanupMenuSnapshot(snapshot());
    expect(result.changes).toHaveLength(2);
    expect(result.changes).toEqual(expect.arrayContaining([
      { storeId: "store-a", productId: "product-a", draftId: null, groupIds: ["legacy-group"], optionIds: ["exclusive-option"] },
      { storeId: "store-a", productId: "product-a", draftId: "draft-a", groupIds: ["legacy-group"], optionIds: ["exclusive-option"] },
    ]));
    expect(result.snapshot).toMatchObject({ menuDrafts: { "store-a": { drafts: [{ id: "draft-a", products: [cleanedProduct(product("Scegli l'impasto"))] }] } } });
  });

  it("does not mutate the input, historical purchases, unaffected stores, names or prices", () => {
    const input = snapshot();
    const original = structuredClone(input);
    const result = cleanupMenuSnapshot(input);
    expect(input).toEqual(original);
    expect(result.snapshot.orders).toEqual(original.orders);
    expect(result.snapshot).toMatchObject({ stores: { "store-b": original.stores["store-b"] } });
    expect(result.snapshot).toMatchObject({ stores: { "store-a": { id: "store-a", name: "Sede", products: [{ id: "product-a", name: "Prodotto", priceCents: 100 }] } } });
  });

  it.each(["Scegli la pizza speciale", "Scegli il formato", "Impasto"])("preserves a valid group whose label is %s", (name) => {
    const input = { stores: { s: { id: "s", products: [product(name)] } }, orders: {}, menuDrafts: {} };
    expect(cleanupMenuSnapshot(input)).toEqual({ snapshot: input, changes: [] });
  });

  it("is idempotent with zero changes and identical JSON on the second application", () => {
    const first = cleanupMenuSnapshot(snapshot());
    const second = cleanupMenuSnapshot(first.snapshot);
    expect(second.changes).toEqual([]);
    expect(JSON.stringify(second.snapshot)).toBe(JSON.stringify(first.snapshot));
  });

  it("increments each affected draft workspace once and leaves a workspace unchanged when only published products change", () => {
    const input = {
      stores: {
        "store-a": { id: "store-a", products: [product()] },
        "store-b": { id: "store-b", products: [product()] },
      },
      orders: {},
      menuDrafts: {
        "store-a": { revision: 7, drafts: [
          { id: "draft-a", products: [product()] },
          { id: "draft-b", products: [product("Scegli l'impasto")] },
        ] },
        "store-b": { revision: 11, drafts: [{ id: "draft-c", products: [product("Aggiunte speciali")] }] },
      },
    };
    const original = structuredClone(input);
    const result = cleanupMenuSnapshot(input);
    expect(result.changes).toHaveLength(4);
    expect(result.snapshot).toMatchObject({ menuDrafts: {
      "store-a": { revision: 8, drafts: [{ id: "draft-a", products: [cleanedProduct()] }, { id: "draft-b", products: [cleanedProduct(product("Scegli l'impasto"))] }] },
      "store-b": original.menuDrafts["store-b"],
    } });
    expect(input).toEqual(original);
    const repeated = cleanupMenuSnapshot(result.snapshot);
    expect(repeated.changes).toEqual([]);
    expect(JSON.stringify(repeated.snapshot)).toBe(JSON.stringify(result.snapshot));
  });
});
