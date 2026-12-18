import { expect, it, vi } from "vitest";
import type { IndividualStore, InventoryMutation } from "@pizzaos/domain";
import { createReviewedSave } from "../composition/api/reviewed-save";

it.each([2000, 1999])("riconcilia una conferma persa senza ripetere la scrittura, scorta %i", async stock => {
  const mutation: InventoryMutation = { creations: [], expectedRevision: "iniziale", updates: [{
    ingredientId: "a", expectedName: "Crema", expectedUnit: "kg", changes: {
      unit: { expected: "kg", value: "g" }, stock: { expected: 2, value: 2000 },
      productDose: { expected: null, value: 80 }
    }
  }] };
  const current: IndividualStore = {
    id: "roma", name: "Roma", address: "Via Roma 10", latitude: 41.9, longitude: 12.5,
    configurationRevision: "successiva", acceptingOrders: true, products: [], slots: [], deliveryBands: [],
    ingredients: [{ id: "a", name: "Crema", stock, unit: "g", productDose: 80 }]
  };
  const saveInventory = vi.fn().mockRejectedValue(new TypeError("rete"));
  const catalog = vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValue(current);
  const save = createReviewedSave({ saveInventory, catalog, workspace: vi.fn() });
  await expect(save("roma", mutation, true)).rejects.toThrow("offline");
  const result = save("roma", mutation, true);
  if (stock === 2000) await expect(result).resolves.toEqual(current);
  else await expect(result).rejects.toMatchObject({ code: "revision_conflict" });
  expect(saveInventory).toHaveBeenCalledTimes(1);
  expect(catalog).toHaveBeenCalledTimes(2);
});
