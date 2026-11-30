import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MenuAdminApi, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { OperationalCatalog } from "../features/catalog/components/operational-catalog";
import { AdminToastContext } from "../features/notifications";

afterEach(cleanup);

it("conserva prezzo e riepilogo locali dopo un errore e riprova senza pubblicare", async () => {
  const draft: MenuDraft = { id: "draft", name: "Bozza Box", sections: [{ id: "box", name: "Box", productIds: ["box"] }], products: [
    { id: "box", productType: "box", name: "Box birre", description: "", priceCents: 1650, available: true,
      ingredients: {}, allergens: [], meal: { steps: [], included: [] }, options: [] }
  ] };
  const workspace: MenuWorkspace = { revision: 1, published: { ...draft, id: "published" }, drafts: [draft] };
  const saveDraft = vi.fn<MenuAdminApi["saveDraft"]>()
    .mockRejectedValueOnce(new Error("Connessione non disponibile"))
    .mockImplementation(async (_store, revision, next) => ({ ...workspace, revision: revision + 1, drafts: [next] }));
  const api: MenuAdminApi = { workspace: vi.fn().mockResolvedValue(workspace), saveDraft,
    publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  render(<AdminToastContext.Provider value={{ showToast: vi.fn() }}>
    <OperationalCatalog api={api} storeId="roma" ingredients={[]} onPublished={vi.fn()} />
  </AdminToastContext.Provider>);
  fireEvent.change(await screen.findByRole("combobox", { name: "Menu da modificare" }), { target: { value: "draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Modifica Box birre" }));
  const price = screen.getByLabelText("Prezzo base in euro");
  fireEvent.change(price, { target: { value: "20" } });
  expect(saveDraft).not.toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "Riepilogo box" })).toHaveTextContent("20,00");
  fireEvent.blur(price);
  expect(await screen.findByRole("alert")).toHaveTextContent("Connessione non disponibile");
  expect(price).toHaveValue(20);
  expect(screen.getByRole("region", { name: "Riepilogo box" })).toHaveTextContent("20,00");
  expect(screen.getByRole("button", { name: "Pubblica menu" })).toBeDisabled();
  expect(saveDraft).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Riprova salvataggio" }));
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2));
  expect(saveDraft.mock.calls[1]).toEqual(saveDraft.mock.calls[0]);
  expect(saveDraft.mock.calls[1][2].products[0].priceCents).toBe(2000);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(screen.getByRole("button", { name: "Pubblica menu" })).not.toBeDisabled();
  expect(api.publish).not.toHaveBeenCalled();
});
