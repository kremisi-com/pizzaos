import { describe, expect, it, vi } from "vitest";
import type { MenuAdminApi, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { createAutosaveController } from "../features/autosave";
import { createPublishedMenuAdapter, publishedMenuEdit } from "../features/catalog/published-menu";

function workspace(priceCents = 800, description = "", name = "Pizza", id = "menu"): MenuWorkspace {
  return {
    revision: 1, drafts: [],
    published: {
      id, name: "Menu", sections: [],
      products: [{ id: "pizza", name, description, priceCents, available: true, allergens: [], ingredients: {}, options: [] }],
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function settle() {
  for (let index = 0; index < 30; index += 1) await Promise.resolve();
}

function fixture(storeId = "sede") {
  const initial = workspace();
  const requests: ReturnType<typeof deferred<MenuWorkspace>>[] = [];
  const updatePublished = vi.fn<NonNullable<MenuAdminApi["updatePublished"]>>(() => {
    const request = deferred<MenuWorkspace>();
    requests.push(request);
    return request.promise;
  });
  const read = vi.fn<MenuAdminApi["workspace"]>().mockResolvedValue(initial);
  const api: MenuAdminApi = { workspace: read, updatePublished, saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  const controller = createAutosaveController(publishedMenuEdit(initial), createPublishedMenuAdapter(api, storeId));
  const enqueue = (fields: Partial<MenuDraft["products"][number]>) => {
    const draft = controller.getSnapshot().draft;
    if (!draft.menu) throw new Error("Menu assente nella fixture");
    controller.enqueue({ ...draft, menu: { ...draft.menu, products: [{ ...draft.menu.products[0], ...fields }] } });
  };
  return { api, controller, enqueue, read, requests, updatePublished };
}

describe("salvataggio automatico del menu pubblicato", () => {
  it("salva solo i campi intenzionali e conserva i campi aggiornati da un altro operatore", async () => {
    const f = fixture();
    f.enqueue({ priceCents: 1000 });
    await settle();
    expect(f.updatePublished).toHaveBeenNthCalledWith(1, "sede", {
      menuId: "menu", changes: [{ path: ["products", "pizza", "priceCents"], expected: 800, value: 1000 }],
    });
    f.enqueue({ description: "Descrizione locale" });
    f.requests[0].resolve(workspace(1000, "", "Nome remoto"));
    await settle();
    expect(f.updatePublished).toHaveBeenNthCalledWith(2, "sede", {
      menuId: "menu", changes: [{ path: ["products", "pizza", "description"], expected: "", value: "Descrizione locale" }],
    });
    f.requests[1].resolve(workspace(1000, "Descrizione locale", "Nome remoto"));
    await settle();
    expect(f.controller.getSnapshot()).toMatchObject({
      state: "idle", hasUnsavedChanges: false,
      draft: { menu: { products: [expect.objectContaining({ priceCents: 1000, description: "Descrizione locale", name: "Nome remoto" })] } },
    });
    expect(f.api.saveDraft).not.toHaveBeenCalled();
    expect(f.api.publish).not.toHaveBeenCalled();
  });

  it("mantiene l'expected originario se un campo accodato cambia anche sul server", async () => {
    const f = fixture();
    f.enqueue({ priceCents: 1000 });
    await settle();
    f.enqueue({ description: "Descrizione locale" });
    f.requests[0].resolve(workspace(1000, "Descrizione remota"));
    await settle();
    expect(f.updatePublished).toHaveBeenCalledOnce();
    expect(f.controller.getSnapshot()).toMatchObject({
      state: "conflict", hasUnsavedChanges: true,
      draft: { menu: { products: [expect.objectContaining({ description: "Descrizione locale" })] } },
    });
    f.controller.retry();
    await settle();
    const lastMutation = f.updatePublished.mock.calls.at(-1)?.[1];
    expect(lastMutation?.changes).not.toContainEqual(expect.objectContaining({ expected: "Descrizione remota" }));
  });

  it("rilegge prima del retry e riconosce un salvataggio riuscito con risposta persa", async () => {
    const f = fixture();
    f.enqueue({ priceCents: 1000 });
    await settle();
    f.requests[0].reject(Object.assign(new Error("Risposta persa"), { uncertain: true }));
    await settle();
    expect(f.controller.getSnapshot()).toMatchObject({
      state: "uncertain", hasUnsavedChanges: true,
      draft: { menu: { products: [expect.objectContaining({ priceCents: 1000 })] } },
    });
    const reread = deferred<MenuWorkspace>();
    f.read.mockReturnValueOnce(reread.promise);
    f.controller.retry();
    await settle();
    expect(f.read).toHaveBeenCalledWith("sede");
    expect(f.updatePublished).toHaveBeenCalledOnce();
    reread.resolve(workspace(1000, "Descrizione remota"));
    await settle();
    expect(f.updatePublished).toHaveBeenCalledOnce();
    expect(f.controller.getSnapshot()).toMatchObject({
      state: "idle", hasUnsavedChanges: false,
      draft: { menu: { products: [expect.objectContaining({ priceCents: 1000, description: "Descrizione remota" })] } },
    });
  });

  it("ignora letture tardive durante il salvataggio e risposte della sede precedente dopo l'uscita", async () => {
    const old = fixture();
    old.enqueue({ priceCents: 1000 });
    await settle();
    expect(old.controller.receiveRemote(publishedMenuEdit(workspace(900)))).toBe(false);
    old.enqueue({ description: "Descrizione accodata" });
    const listener = vi.fn();
    old.controller.subscribe(listener);
    old.controller.dispose();
    const next = fixture("altra-sede");
    old.requests[0].resolve(workspace(1000));
    await settle();
    expect(listener).not.toHaveBeenCalled();
    expect(old.updatePublished).toHaveBeenCalledOnce();
    expect(next.updatePublished).not.toHaveBeenCalled();
  });
});
