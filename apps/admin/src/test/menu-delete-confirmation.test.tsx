import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MenuAdminApi, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { OperationalCatalog } from "../features/catalog/components/operational-catalog";
import { AdminToastContext } from "../features/notifications";

const dialogMethods = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } }
  });
});
afterEach(cleanup);
afterAll(() => {
  for (const name of ["showModal", "close"]) {
    if (dialogMethods[name]) Object.defineProperty(HTMLDialogElement.prototype, name, dialogMethods[name]);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

async function setup() {
  const draft: MenuDraft = { id: "draft", name: "Menu da validare – impasto e pizza", sections: [], products: [] };
  const workspace: MenuWorkspace = { revision: 1, published: { ...draft, id: "published" }, drafts: [draft] };
  const remaining = { ...workspace, revision: 2, drafts: [] };
  const api: MenuAdminApi = { workspace: vi.fn().mockResolvedValue(workspace), saveDraft: vi.fn(),
    publish: vi.fn(), removeDraft: vi.fn().mockResolvedValue(remaining), uploadImage: vi.fn() };
  const showToast = vi.fn();
  render(<AdminToastContext.Provider value={{ showToast }}>
    <OperationalCatalog api={api} storeId="store" ingredients={[]} onPublished={vi.fn()} />
  </AdminToastContext.Provider>);
  fireEvent.change(await screen.findByRole("combobox", { name: "Menu da modificare" }), { target: { value: draft.id } });
  const trigger = screen.getByRole("button", { name: "Elimina bozza" });
  trigger.focus();
  fireEvent.click(trigger);
  return { api, remaining, showToast, trigger, dialog: screen.getByRole("dialog", { name: `Eliminare ${draft.name}?` }) };
}

describe("conferma eliminazione bozza", () => {
  it.each(["Annulla", "Escape"])("apre il modal e chiude con %s senza eliminare", async action => {
    const { api, dialog, trigger } = await setup();
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAccessibleDescription("La bozza sarà rimossa dal pannello.");
    expect(api.removeDraft).not.toHaveBeenCalled();
    if (action === "Annulla") fireEvent.click(within(dialog).getByRole("button", { name: "Annulla" }));
    else fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(api.removeDraft).not.toHaveBeenCalled();
  });

  it("elimina solo alla conferma, blocca invii ripetuti e ritorna al menu pubblicato", async () => {
    const { api, remaining, dialog, showToast } = await setup();
    let finish!: (value: MenuWorkspace) => void;
    vi.mocked(api.removeDraft).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const confirm = within(dialog).getByRole("button", { name: "Conferma eliminazione" });
    fireEvent.click(confirm);
    expect(api.removeDraft).toHaveBeenCalledWith("store", 1, "draft");
    expect(confirm).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Annulla" })).toBeDisabled();
    fireEvent.click(confirm);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(dialog).toHaveAttribute("open");
    expect(api.removeDraft).toHaveBeenCalledTimes(1);
    finish(remaining);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("combobox", { name: "Menu da modificare" })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Elimina bozza" })).toBeNull();
    expect(showToast).toHaveBeenCalledWith("Bozza eliminata.", "success");
  });

  it("mostra l’errore nel modal e consente di riprovare", async () => {
    const { api, dialog } = await setup();
    vi.mocked(api.removeDraft).mockRejectedValueOnce(new Error("Connessione non disponibile"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Conferma eliminazione" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Connessione non disponibile");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Conferma eliminazione" })).toBeEnabled());
    fireEvent.click(within(dialog).getByRole("button", { name: "Conferma eliminazione" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.removeDraft).toHaveBeenCalledTimes(2);
  });
});
