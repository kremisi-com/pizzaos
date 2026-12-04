import type { MenuAdminApi, MenuWorkspace, PublishedProductSuggestionsMutation } from "@pizzaos/domain";
import type { SaveAdapter } from "../autosave";

export interface PublishedSuggestions {
  menuId: string; productId: string; recommendedDoughId: string | null; pairingProductIds: string[];
  workspace: MenuWorkspace;
}

function conflict() {
  return Object.assign(new Error("Il menu o i suggerimenti sono cambiati. Ricarica prima di ripetere la modifica."), { code: "revision_conflict" });
}
function same<T>(left: T, right: T) { return JSON.stringify(left) === JSON.stringify(right); }

export function suggestionsFrom(workspace: MenuWorkspace, productId: string): PublishedSuggestions {
  const menu = workspace.published;
  const product = menu.products.find(item => item.id === productId);
  if (!product) throw conflict();
  const source = [...(menu.pizzaCatalog?.tastes ?? []), ...(menu.pizzaCatalog?.formulas ?? [])].find(item => item.id === productId);
  return { menuId: menu.id, productId, workspace,
    recommendedDoughId: source ? source.recommendedDoughId ?? null
      : product.options.find(item => item.id === product.pizza?.recommendedDoughOptionId)?.pizza?.sourceId ?? null,
    pairingProductIds: [...(source?.pairingProductIds ?? product.pairingProductIds ?? [])] };
}

export function createPublishedSuggestionsAdapter(api: MenuAdminApi, storeId: string): SaveAdapter<PublishedSuggestions, PublishedProductSuggestionsMutation> {
  function rebaseField<T>(local: T, submitted: T, confirmed: T): T {
    if (same(local, submitted)) return confirmed;
    if (!same(confirmed, submitted) && !same(confirmed, local)) throw conflict();
    return local;
  }
  return {
    same: (left, right) => left.menuId === right.menuId && left.productId === right.productId
      && left.recommendedDoughId === right.recommendedDoughId && same(left.pairingProductIds, right.pairingProductIds),
    changes: (baseline, draft) => {
      if (baseline.menuId !== draft.menuId || baseline.productId !== draft.productId) throw conflict();
      const changes: PublishedProductSuggestionsMutation["changes"] = {};
      if (baseline.recommendedDoughId !== draft.recommendedDoughId) changes.recommendedDoughId = { expected: baseline.recommendedDoughId, value: draft.recommendedDoughId };
      if (!same(baseline.pairingProductIds, draft.pairingProductIds)) changes.pairingProductIds = { expected: [...baseline.pairingProductIds], value: [...draft.pairingProductIds] };
      return Object.keys(changes).length ? { menuId: baseline.menuId, productId: baseline.productId, changes } : null;
    },
    save: async mutation => {
      if (!api.updatePublishedSuggestions) throw new Error("Modifica dei suggerimenti non disponibile.");
      const saved = suggestionsFrom(await api.updatePublishedSuggestions(storeId, mutation), mutation.productId);
      if (saved.menuId !== mutation.menuId) throw conflict();
      return saved;
    },
    rebase: (local, submitted, confirmed) => {
      if (local.menuId !== confirmed.menuId || local.productId !== confirmed.productId) throw conflict();
      return { ...confirmed,
        recommendedDoughId: rebaseField(local.recommendedDoughId, submitted.recommendedDoughId, confirmed.recommendedDoughId),
        pairingProductIds: rebaseField(local.pairingProductIds, submitted.pairingProductIds, confirmed.pairingProductIds) };
    },
    classify: failure => failure && typeof failure === "object" && "code" in failure && failure.code === "revision_conflict" ? "conflict"
      : failure instanceof TypeError || failure && typeof failure === "object" && "uncertain" in failure && failure.uncertain === true ? "uncertain" : "failed",
    reconcile: async (_baseline, _submitted, mutation) => {
      const workspace = await api.workspace(storeId);
      if (workspace.published.id !== mutation.menuId || !workspace.published.products.some(item => item.id === mutation.productId)) return { kind: "conflict", error: conflict() };
      const current = suggestionsFrom(workspace, mutation.productId);
      const checks = ["recommendedDoughId", "pairingProductIds"].flatMap(key => {
        const field = key as "recommendedDoughId" | "pairingProductIds";
        const change = mutation.changes[field];
        return change ? [{ desired: same<unknown>(current[field], change.value), expected: same<unknown>(current[field], change.expected) }] : [];
      });
      if (checks.every(check => check.desired)) return { kind: "confirmed", value: current };
      if (checks.every(check => check.expected)) return { kind: "unapplied" };
      return { kind: "conflict", error: conflict() };
    }
  };
}
