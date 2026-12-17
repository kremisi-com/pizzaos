import type { IndividualStore, InventoryApi, InventoryMutation } from "@pizzaos/domain";
import { sameStoreValue } from "../../features/individual-ordering";

type Api = Pick<InventoryApi, "saveInventory"> & { catalog(id: string): Promise<IndividualStore> };

/** A failed confirmation read must never turn a retry into a blind write. */
export function createReviewedSave(api: Api) {
  const uncertain = new Map<string, InventoryMutation>();
  return async (storeId: string, mutation: InventoryMutation, reviewed: boolean) => {
    const pending = uncertain.get(storeId);
    if (!pending && !reviewed) return api.saveInventory(storeId, mutation);
    if (!pending) {
      try { return await api.saveInventory(storeId, mutation); }
      catch (error) {
        if (!(error instanceof TypeError || (error && typeof error === "object" && "uncertain" in error && error.uncertain))) throw error;
        uncertain.set(storeId, mutation);
      }
    }
    const current = await api.catalog(storeId);
    const previous = pending ?? mutation;
    uncertain.delete(storeId);
    const applied = previous.updates.every(update => {
      const item = current.ingredients.find(entry => entry.id === update.ingredientId);
      return item && item.name === update.expectedName && sameStoreValue(item.food, update.changes.food?.value);
    });
    if (!reviewed) return api.saveInventory(storeId, mutation);
    if (applied && sameStoreValue(previous, mutation)) return current;
    const unchanged = previous.updates.every(update => {
      const item = current.ingredients.find(entry => entry.id === update.ingredientId);
      return item && item.name === update.expectedName && sameStoreValue(item.food ?? { contains: [], mayContain: [] }, update.changes.food?.expected);
    });
    if (!unchanged) throw Object.assign(new Error("Le informazioni alimentari sono cambiate."), { code: "revision_conflict" });
    throw new Error("Verifica le dichiarazioni degli ingredienti prima di riprovare.");
  };
}
