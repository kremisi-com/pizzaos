import type { StorePromotion, StorePromotionChanges, StorePromotionContent, StorePromotionMutation, StorePromotionsAdminApi } from "@pizzaos/domain";
import type { SaveAdapter } from "../autosave";

const keys = ["title", "caption", "description", "productId", "categoryId", "imageId", "imagePosition", "offer", "startsAt", "endsAt", "inHome", "audience"] as const;
/** Object key order has no domain meaning; arrays retain their order. */
export function samePromotionValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((item, index) => samePromotionValue(item, right[index]));
  if (!left || !right || typeof left !== "object" || typeof right !== "object" || Array.isArray(left) || Array.isArray(right)) return false;
  const a = left as Record<string, unknown>; const b = right as Record<string, unknown>;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.hasOwn(b, key) && samePromotionValue(a[key], b[key]));
}
const conflict = () => Object.assign(new Error("La promozione è cambiata altrove. La bozza è conservata."), { code: "revision_conflict" });
function field<K extends keyof StorePromotionContent>(value: StorePromotionContent, key: K) {
  return key === "audience" ? value.audience ?? "public" : value[key];
}
function assignChange<K extends keyof StorePromotionContent>(changes: StorePromotionChanges, key: K, baseline: StorePromotionContent, draft: StorePromotionContent) {
  Object.assign(changes, { [key]: { expected: field(baseline, key), value: field(draft, key) } });
}
function rebaseField<K extends keyof StorePromotionContent>(merged: StorePromotionContent, local: StorePromotionContent, submitted: StorePromotionContent, confirmed: StorePromotionContent, key: K) {
  if (!samePromotionValue(field(local, key), field(submitted, key))) {
    if (!samePromotionValue(field(confirmed, key), field(submitted, key))) throw conflict();
    Object.assign(merged, { [key]: local[key] });
  }
}
export function promotionEditorAdapter(api: StorePromotionsAdminApi, storeId: string, promotionId: string,
  active: () => boolean, onSaved: (value: StorePromotion) => void): SaveAdapter<StorePromotion, StorePromotionMutation> {
  return {
    same: (a, b) => keys.every(key => samePromotionValue(field(a.draft, key), field(b.draft, key))),
    changes: (baseline, draft) => {
      const changes: StorePromotionChanges = {};
      for (const key of keys) if (!samePromotionValue(field(baseline.draft, key), field(draft.draft, key))) assignChange(changes, key, baseline.draft, draft.draft);
      return Object.keys(changes).length ? { changes } : null;
    },
    save: async input => { const value = await api.save(storeId, promotionId, input); if (active()) onSaved(value); return value; },
    classify: error => {
      const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
      return code === "revision_conflict" ? "conflict" : ["invalid_input", "forbidden", "unauthorized", "not_found"].includes(code) ? "failed" : "uncertain";
    },
    rebase: (local, submitted, confirmed) => {
      const draft = { ...confirmed.draft };
      for (const key of keys) rebaseField(draft, local.draft, submitted.draft, confirmed.draft, key);
      return { ...confirmed, draft };
    },
    reconcile: async (_baseline, _submitted, input) => {
      const remote = (await api.list(storeId)).items.find(item => item.id === promotionId);
      if (!active()) throw new Error("L’editor è stato chiuso. Nessuna nuova richiesta è stata inviata.");
      if (!remote) return { kind: "conflict", error: conflict() };
      const changed = keys.filter(key => input.changes[key]);
      if (changed.every(key => samePromotionValue(field(remote.draft, key), input.changes[key]?.value))) return { kind: "confirmed", value: remote };
      if (changed.every(key => samePromotionValue(field(remote.draft, key), input.changes[key]?.expected))) return { kind: "unapplied" };
      return { kind: "conflict", error: conflict() };
    }
  };
}
