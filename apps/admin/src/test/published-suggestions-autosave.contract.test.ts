import { describe, expect, it, vi } from "vitest";
import type { IndividualProduct, MenuAdminApi, MenuWorkspace } from "@pizzaos/domain";
import { createAutosaveController } from "../features/autosave";
import { createPublishedSuggestionsAdapter, suggestionsFrom } from "../features/catalog/published-suggestions";

const product: IndividualProduct = { id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true,
  ingredients: {}, allergens: [], options: [], pizza: { kind: "taste", sourceId: "pizza", defaultSelections: [] } };
function workspace(dough: string | null = null, pairing: string[] = [], menuId = "menu"): MenuWorkspace {
  return { revision: 1, drafts: [], published: { id: menuId, name: "Menu", products: [{ ...product,
    pairingProductIds: pairing, pizza: { ...product.pizza!, recommendedDoughOptionId: dough ? `dough:${dough}` : undefined } }],
    sections: [], pizzaCatalog: { doughs: [], bases: [], formats: [], toppings: [], formulas: [],
      tastes: [{ id: "pizza", name: "Pizza", description: "", available: true, priceCents: 800,
        doughIds: ["classico", "integrale"], baseIds: [], formatIds: [], toppingIds: [], includedToppingIds: [],
        standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "standard",
        recommendedDoughId: dough ?? undefined }] } } };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function settle() { for (let index = 0; index < 30; index += 1) await Promise.resolve(); }
function fixture() {
  const initial = workspace();
  const writes: ReturnType<typeof deferred<MenuWorkspace>>[] = [];
  const save = vi.fn<NonNullable<MenuAdminApi["updatePublishedSuggestions"]>>(() => {
    const pending = deferred<MenuWorkspace>(); writes.push(pending); return pending.promise;
  });
  const read = vi.fn<MenuAdminApi["workspace"]>().mockResolvedValue(initial);
  const api: MenuAdminApi = { workspace: read, updatePublishedSuggestions: save,
    saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  const state = suggestionsFrom(initial, "pizza");
  const controller = createAutosaveController(state, createPublishedSuggestionsAdapter(api, "sede"));
  return { controller, initial, state, api, save, read, writes };
}

describe("autosave dei suggerimenti pubblicati", () => {
  it("conserva un campo remoto indipendente mentre salva la modifica accodata", async () => {
    const f = fixture();
    f.controller.enqueue({ ...f.state, recommendedDoughId: "integrale" }); await settle();
    f.controller.enqueue({ ...f.state, recommendedDoughId: "classico" });
    f.writes[0].resolve(workspace("integrale", ["acqua"])); await settle();
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(f.save.mock.calls[1]).toEqual(["sede", { menuId: "menu", productId: "pizza",
      changes: { recommendedDoughId: { expected: "integrale", value: "classico" } } }]);
    expect(f.controller.getSnapshot().draft.pairingProductIds).toEqual(["acqua"]);
    f.writes[1].resolve(workspace("classico", ["acqua"])); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ state: "idle", hasUnsavedChanges: false,
      draft: { recommendedDoughId: "classico", pairingProductIds: ["acqua"] } });
  });

  it("ferma la coda quando lo stesso campo è cambiato sul server senza adottare nuovi expected", async () => {
    const f = fixture();
    f.controller.enqueue({ ...f.state, recommendedDoughId: "integrale" }); await settle();
    f.controller.enqueue({ ...f.state, recommendedDoughId: "integrale", pairingProductIds: ["acqua"] });
    f.writes[0].resolve(workspace("integrale", ["birra"])); await settle();
    expect(f.save).toHaveBeenCalledOnce();
    expect(f.controller.getSnapshot()).toMatchObject({ state: "conflict", hasUnsavedChanges: true,
      draft: { recommendedDoughId: "integrale", pairingProductIds: ["acqua"] },
      baseline: { recommendedDoughId: null, pairingProductIds: [] } });
    f.controller.retry(); await settle();
    expect(f.save.mock.calls.at(-1)?.[1].changes.pairingProductIds?.expected).not.toEqual(["birra"]);
  });

  it("non cancella la bozza con una lettura tardiva o un'invalidazione durante la scrittura", async () => {
    const f = fixture();
    f.controller.setDraft({ ...f.state, pairingProductIds: ["acqua"] });
    expect(f.controller.receiveRemote(suggestionsFrom(workspace(null, ["birra"]), "pizza"))).toBe(false);
    f.controller.enqueue(f.controller.getSnapshot().draft); await settle();
    expect(f.controller.receiveRemote(suggestionsFrom(workspace("classico"), "pizza"))).toBe(false);
    expect(f.controller.getSnapshot().draft.pairingProductIds).toEqual(["acqua"]);
    f.writes[0].resolve(workspace(null, ["acqua"])); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ state: "idle", hasUnsavedChanges: false });
  });

  it.each(["confirmed", "unapplied", "conflict", "menu-replaced", "product-removed"] as const)("rilegge prima del retry dopo risposta persa: %s", async outcome => {
    const f = fixture();
    f.controller.enqueue({ ...f.state, pairingProductIds: ["acqua"] }); await settle();
    f.writes[0].reject(Object.assign(new Error("Risposta persa"), { uncertain: true })); await settle();
    expect(f.controller.getSnapshot().state).toBe("uncertain");
    expect(f.read).not.toHaveBeenCalled();
    const pending = deferred<MenuWorkspace>(); f.read.mockReturnValueOnce(pending.promise);
    f.controller.retry(); await settle();
    expect(f.read).toHaveBeenCalledWith("sede");
    expect(f.save).toHaveBeenCalledOnce();
    const removed = workspace(); removed.published!.products = [];
    pending.resolve(outcome === "confirmed" ? workspace("classico", ["acqua"])
      : outcome === "unapplied" ? workspace("classico")
      : outcome === "product-removed" ? removed
      : outcome === "menu-replaced" ? workspace(null, ["acqua"], "nuovo-menu") : workspace(null, ["birra"]));
    await settle();
    if (outcome === "confirmed") {
      expect(f.save).toHaveBeenCalledOnce();
      expect(f.controller.getSnapshot()).toMatchObject({ state: "idle", hasUnsavedChanges: false,
        draft: { recommendedDoughId: "classico", pairingProductIds: ["acqua"] } });
    } else if (outcome === "unapplied") {
      expect(f.save).toHaveBeenCalledTimes(2);
      expect(f.save.mock.calls[1]).toEqual(f.save.mock.calls[0]);
    } else {
      expect(f.save).toHaveBeenCalledOnce();
      expect(f.controller.getSnapshot()).toMatchObject({ state: "conflict", hasUnsavedChanges: true,
        draft: { pairingProductIds: ["acqua"] } });
    }
  });

  it("conserva la coda dopo esito incerto e la invia solo dopo conferma della prima scrittura", async () => {
    const f = fixture();
    f.controller.enqueue({ ...f.state, pairingProductIds: ["acqua"] }); await settle();
    f.writes[0].reject(Object.assign(new Error("Risposta persa"), { uncertain: true })); await settle();
    const pending = deferred<MenuWorkspace>(); f.read.mockReturnValueOnce(pending.promise);
    f.controller.enqueue({ ...f.state, pairingProductIds: ["acqua", "birra"] }); await settle();
    expect(f.save).toHaveBeenCalledOnce(); expect(f.read).toHaveBeenCalledOnce();
    pending.resolve(workspace(null, ["acqua"])); await settle();
    expect(f.save).toHaveBeenCalledTimes(2);
    expect(f.save.mock.calls[1][1].changes.pairingProductIds).toEqual({ expected: ["acqua"], value: ["acqua", "birra"] });
  });

  it("ignora risposte della vecchia sede dopo dispose e non invia la coda al nuovo editor", async () => {
    const old = fixture();
    old.controller.enqueue({ ...old.state, pairingProductIds: ["acqua"] }); await settle();
    old.controller.enqueue({ ...old.state, pairingProductIds: ["birra"] });
    const listener = vi.fn(); old.controller.subscribe(listener); old.controller.dispose();
    const next = fixture();
    const nextSnapshot = next.controller.getSnapshot();
    old.writes[0].resolve(workspace(null, ["acqua"])); await settle();
    expect(listener).not.toHaveBeenCalled(); expect(old.save).toHaveBeenCalledOnce();
    expect(next.save).not.toHaveBeenCalled(); expect(next.controller.getSnapshot()).toBe(nextSnapshot);
  });

  it("non conferma né invia modifiche accodate quando la riconciliazione termina dopo unmount", async () => {
    const f = fixture();
    f.controller.enqueue({ ...f.state, pairingProductIds: ["acqua"] }); await settle();
    f.writes[0].reject(Object.assign(new Error("Risposta persa"), { uncertain: true })); await settle();
    const pending = deferred<MenuWorkspace>(); f.read.mockReturnValueOnce(pending.promise);
    f.controller.enqueue({ ...f.state, pairingProductIds: ["birra"] }); await settle();
    const listener = vi.fn(); f.controller.subscribe(listener); f.controller.dispose();
    const snapshot = f.controller.getSnapshot();
    pending.resolve(workspace(null, ["acqua"])); await settle();
    expect(listener).not.toHaveBeenCalled(); expect(f.save).toHaveBeenCalledOnce();
    expect(f.controller.getSnapshot()).toBe(snapshot);
  });
});
