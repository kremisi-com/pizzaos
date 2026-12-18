import { inventoryFormats, type MenuAdminApi } from "@pizzaos/domain";
import type { IndividualStore, InventoryApi, InventoryMutation } from "@pizzaos/domain";
import { sameStoreValue } from "../../features/individual-ordering";

type Api = Pick<MenuAdminApi, "workspace"> & Pick<InventoryApi, "saveInventory"> & { catalog(id: string): Promise<IndividualStore> };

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
    const workspace = previous.updates.some(update => update.formats?.length) ? await api.workspace(storeId) : undefined;
    uncertain.delete(storeId);
    function matches(side: "expected" | "value") {
      return previous.updates.every(update => {
        const item = current.ingredients.find(entry => entry.id === update.ingredientId);
        if (!item || item.name !== update.expectedName) return false;
        if (workspace && update.formats) {
          const doses = inventoryFormats([workspace.published, ...workspace.drafts], item.id);
          if (doses.length !== update.formats.length || !update.formats.every(row => doses.some(dose =>
            dose.menuId === row.menuId && dose.formatId === row.formatId && dose.expected === row[side]))) return false;
        }
        const { productDose, unit, stock, food } = update.changes;
        if (productDose) return (item.productDose ?? null) === productDose[side]
          && (item.unit ?? "pz") === (unit?.[side] ?? update.expectedUnit ?? "pz")
          && (!stock || item.stock === stock[side]);
        return Boolean(food && sameStoreValue(item.food ?? { contains: [], mayContain: [] }, food[side]));
      });
    }
    const applied = matches("value");
    if (!reviewed) return api.saveInventory(storeId, mutation);
    if (applied && sameStoreValue(previous, mutation)) return current;
    const unchanged = matches("expected");
    if (!unchanged) throw Object.assign(new Error("Gli ingredienti sono cambiati."), { code: "revision_conflict" });
    throw new Error("Verifica gli ingredienti prima di riprovare.");
  };
}
