import { applyPublishedMenuChanges, materializePizzaMenu, menuFieldAt, publishedMenuChanges, publishedMenuSource, sameMenuField,
  type MenuAdminApi, type MenuDraft, type MenuWorkspace, type PublishedMenuMutation } from "@pizzaos/domain";
import type { SaveAdapter } from "../autosave";

export interface PublishedMenuEdit {
  workspace: MenuWorkspace;
  menu: MenuDraft;
}

export const publishedMenuEdit = (workspace: MenuWorkspace): PublishedMenuEdit => ({ workspace, menu: workspace.published });
const conflict = () => Object.assign(new Error("Il menu pubblicato è cambiato. Le modifiche inserite sono conservate."), { code: "revision_conflict" });

export function createPublishedMenuAdapter(api: MenuAdminApi, storeId: string): SaveAdapter<PublishedMenuEdit, PublishedMenuMutation> {
  return {
    same: (left, right) => sameMenuField(publishedMenuSource(left.menu), publishedMenuSource(right.menu)),
    changes: (baseline, draft) => {
      if (baseline.menu.id !== draft.menu.id) throw conflict();
      const changes = publishedMenuChanges(baseline.menu, draft.menu);
      return changes.length ? { menuId: baseline.menu.id, changes } : null;
    },
    save: async mutation => {
      if (!api.updatePublished) return false;
      const workspace = await api.updatePublished(storeId, mutation);
      if (workspace.published.id !== mutation.menuId) throw conflict();
      return publishedMenuEdit(workspace);
    },
    rebase: (local, submitted, confirmed) => {
      if (local.menu.id !== confirmed.menu.id) throw conflict();
      const source = publishedMenuSource(confirmed.menu);
      const pending = publishedMenuChanges(submitted.menu, local.menu).filter(change => {
        const current = menuFieldAt(source, change);
        if (sameMenuField(current, change.value)) return false;
        if (!sameMenuField(current, change.expected)) throw conflict();
        return true;
      });
      return pending.length ? { ...confirmed, menu: materializePizzaMenu(applyPublishedMenuChanges(source, pending)) } : confirmed;
    },
    classify: failure => {
      if (failure && typeof failure === "object" && "code" in failure && failure.code === "revision_conflict") return "conflict";
      if (failure instanceof TypeError || failure && typeof failure === "object" && "uncertain" in failure && failure.uncertain === true) return "uncertain";
      return "failed";
    },
    reconcile: async (_baseline, _submitted, mutation) => {
      const workspace = await api.workspace(storeId);
      if (workspace.published.id !== mutation.menuId) return { kind: "conflict", error: conflict() };
      const current = publishedMenuSource(workspace.published);
      if (mutation.changes.every(change => sameMenuField(menuFieldAt(current, change), change.value))) {
        return { kind: "confirmed", value: publishedMenuEdit(workspace) };
      }
      if (mutation.changes.every(change => sameMenuField(menuFieldAt(current, change), change.expected))) return { kind: "unapplied" };
      return { kind: "conflict", error: conflict() };
    }
  };
}
