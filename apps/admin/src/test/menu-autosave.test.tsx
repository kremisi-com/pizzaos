import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MenuAdminApi, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { AdminToastContext } from "../features/notifications";
import { OperationalCatalog } from "../features/catalog/components/operational-catalog";
import styles from "../features/catalog/components/operational-catalog.module.css";

afterEach(cleanup);

function setup(initialProduct?: { menuId: string; productId: string; published?: boolean }, live = false) {
  const draft: MenuDraft = { id: "draft", name: "Bozza", sections: [{ id: "section", name: "Piatti", productIds: ["product"] }],
    products: [{ id: "product", name: "Bibita", description: "", priceCents: 300, available: true, allergens: [], ingredients: {}, options: [] }] };
  const workspace: MenuWorkspace = { revision: 1, published: { ...draft, id: "published", name: "Pubblicato" }, drafts: [draft] };
  const saveDraft = vi.fn<MenuAdminApi["saveDraft"]>().mockImplementation(async (_store, revision, next) => ({ ...workspace, revision: revision + 1, drafts: [next] }));
  const updatePublished = vi.fn<NonNullable<MenuAdminApi["updatePublished"]>>();
  const api: MenuAdminApi = { workspace: vi.fn().mockResolvedValue(workspace), saveDraft,
    publish: vi.fn().mockResolvedValue(workspace), removeDraft: vi.fn().mockResolvedValue(workspace), uploadImage: vi.fn(),
    ...(live ? { updatePublished } : {}) };
  const showToast = vi.fn();
  render(<AdminToastContext.Provider value={{ showToast }}><OperationalCatalog api={api} storeId="store" ingredients={[]} onPublished={vi.fn()} initialProduct={initialProduct} /></AdminToastContext.Provider>);
  return { api, saveDraft, updatePublished, workspace, showToast };
}

async function openDraft() {
  fireEvent.change(await screen.findByRole("combobox", { name: "Menu da modificare" }), { target: { value: "draft" } });
}

describe("salvataggio automatico menu", () => {
  it("apre la bozza e la scheda prodotto richieste senza salvare", async () => {
    const { saveDraft } = setup({ menuId: "draft", productId: "product" });
    expect(await screen.findByLabelText("Nome prodotto 1")).toHaveValue("Bibita");
    expect(screen.getByRole("combobox", { name: "Menu da modificare" })).toHaveValue("draft");
    expect(saveDraft).not.toHaveBeenCalled();
  });
  it("porta il focus sul prodotto pubblicato mantenendo la sola consultazione", async () => {
    const { saveDraft } = setup({ menuId: "published", productId: "product", published: true });
    await screen.findByRole("region", { name: "Anteprima menu" });
    await waitFor(() => expect(screen.getByText("Bibita").closest("article")).toHaveFocus());
    expect(screen.getByRole("combobox", { name: "Menu da modificare" })).toHaveValue("");
    expect(screen.queryByLabelText("Nome prodotto 1")).not.toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
  });
  it("apre il prodotto pubblicato in modifica e salva sullo stesso menu senza ripubblicare", async () => {
    const { api, saveDraft, updatePublished, workspace } = setup(undefined, true);
    const published = workspace.published!;
    updatePublished.mockResolvedValue({
      ...workspace, revision: 2, published: { ...published, products: [{ ...published.products[0], name: "Aranciata" }] },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Torna alla modifica" }));
    fireEvent.click(await screen.findByRole("button", { name: "Modifica Bibita" }));
    const name = await screen.findByLabelText("Nome prodotto 1");
    fireEvent.change(name, { target: { value: "Aranciata" } });
    expect(updatePublished).not.toHaveBeenCalled();
    fireEvent.blur(name);
    await waitFor(() => expect(updatePublished).toHaveBeenCalledWith("store", {
      menuId: "published",
      changes: [{ path: ["products", "product", "name"], expected: "Bibita", value: "Aranciata" }],
    }));
    expect(saveDraft).not.toHaveBeenCalled();
    expect(api.publish).not.toHaveBeenCalled();
  });
  it.each(["Invio", "uscita dal campo"])("salva il nome della sezione con %s e conferma solo dopo la risposta", async completion => {
    const { saveDraft, workspace, showToast } = setup();
    let resolveSave!: (value: MenuWorkspace) => void;
    saveDraft.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "Modifica nome" }));
    const input = screen.getByRole("textbox", { name: "Nome sezione 1" });
    fireEvent.change(input, { target: { value: "Menu Serale" } });
    expect(saveDraft).not.toHaveBeenCalled();
    if (completion === "Invio") fireEvent.keyDown(input, { key: "Enter" });
    else fireEvent.blur(input);
    expect(screen.getByRole("heading", { name: "Menu Serale" })).toBeVisible();
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
    expect(saveDraft.mock.calls[0]).toEqual(["store", 1, expect.objectContaining({
      sections: [expect.objectContaining({ id: "section", name: "Menu Serale" })]
    })]);
    expect(showToast).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Salvataggio automatico…");
    expect(screen.getByRole("status").querySelector("svg")).toHaveClass(styles.saveSpinner);
    resolveSave({ ...workspace, revision: 2, drafts: [saveDraft.mock.calls[0][2]] });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Bozza salvata.", "success"));
    expect(screen.getByRole("status")).toHaveTextContent("Bozza salvata");
    expect(screen.getByRole("status").querySelector("svg")).not.toHaveClass(styles.saveSpinner);
    expect(screen.getByText("Bozza salvata")).toHaveClass(styles.screenReaderOnly);
    expect(saveDraft).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Nome menu"), { target: { value: "Bozza aggiornata" } });
    expect(saveDraft).toHaveBeenCalledTimes(1);
    fireEvent.blur(screen.getByLabelText("Nome menu"));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2));
    expect(saveDraft.mock.calls[1][1]).toBe(2);
  });

  it("aggiunge impasti e formati e salva i nomi soltanto al blur", async () => {
    const { saveDraft, showToast } = setup();
    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: /Impasti e formati/ }));
    for (const singular of ["impasto", "formato"]) {
      fireEvent.click(screen.getByRole("button", { name: `+ Aggiungi ${singular}` }));
      await waitFor(() => expect(screen.getByText("Bozza salvata")).toBeInTheDocument());
      const previous = saveDraft.mock.calls.length;
      showToast.mockClear();
      const input = screen.getByLabelText(`Nome ${singular}`);
      fireEvent.change(input, { target: { value: "C" } });
      fireEvent.change(input, { target: { value: "Classico" } });
      expect(saveDraft).toHaveBeenCalledTimes(previous);
      expect(showToast).not.toHaveBeenCalled();
      fireEvent.blur(input);
      await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(previous + 1));
      await waitFor(() => expect(showToast).toHaveBeenCalledWith("Bozza salvata.", "success"));
      expect(input).toHaveValue("Classico");
      expect(screen.queryByRole("alert")).toBeNull();
    }
    expect(saveDraft.mock.calls.at(-1)?.[2].pizzaCatalog?.doughs[0].name).toBe("Classico");
  });

  it("salva alla perdita del focus del prodotto senza pubblicare né chiudere la scheda", async () => {
    const { api, saveDraft, showToast } = setup();
    await openDraft();
    fireEvent.click(screen.getByRole("button", { name: "Modifica Bibita" }));
    expect(screen.queryByRole("button", { name: /Salva bozza|Salva prodotto|Salva pizza/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Nome prodotto/), { target: { value: "Aranciata" } });
    fireEvent.change(screen.getByLabelText(/^Nome prodotto/), { target: { value: "Aranciata rossa" } });
    expect(saveDraft).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    fireEvent.blur(screen.getByLabelText(/^Nome prodotto/));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith("Bozza salvata.", "success");
    expect(saveDraft.mock.calls[0][2].products[0].name).toBe("Aranciata rossa");
    await waitFor(() => expect(screen.getByRole("button", { name: "Pubblica menu" })).not.toBeDisabled());
    expect(screen.getByLabelText(/^Nome prodotto/)).toHaveValue("Aranciata rossa");
    expect(api.publish).not.toHaveBeenCalled();
  });

  it("mantiene editabili i campi e salva le modifiche successive con la revisione aggiornata", async () => {
    const { saveDraft, workspace } = setup();
    let resolveSave!: (value: MenuWorkspace) => void;
    saveDraft.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
    await openDraft();
    fireEvent.change(screen.getByLabelText("Nome menu"), { target: { value: "Prima modifica" } });
    fireEvent.blur(screen.getByLabelText("Nome menu"));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Nome menu")).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nome menu"), { target: { value: "Ultima modifica" } });
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Pubblica menu" })).toBeDisabled();
    resolveSave({ ...workspace, revision: 2, drafts: [saveDraft.mock.calls[0][2]] });
    await waitFor(() => expect(screen.getByText("Modifiche da salvare")).toBeInTheDocument());
    expect(saveDraft).toHaveBeenCalledTimes(1);
    fireEvent.blur(screen.getByLabelText("Nome menu"));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2));
    expect(saveDraft.mock.calls[1]).toEqual(["store", 2, expect.objectContaining({ name: "Ultima modifica" })]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pubblica menu" })).not.toBeDisabled());
    expect(screen.getByLabelText("Nome menu")).toHaveValue("Ultima modifica");
  });

  it("conserva i dati dopo un errore, evita retry continui e consente di riprovare", async () => {
    const { saveDraft } = setup();
    saveDraft.mockRejectedValueOnce(new Error("Connessione non disponibile"));
    await openDraft();
    fireEvent.change(screen.getByLabelText("Nome menu"), { target: { value: "Da conservare" } });
    fireEvent.blur(screen.getByLabelText("Nome menu"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Connessione non disponibile");
    expect(screen.getByLabelText("Nome menu")).toHaveValue("Da conservare");
    expect(saveDraft).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Pubblica menu" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});


it("salva subito la visibilità della ricetta e conserva la scelta riaprendo il prodotto", async () => {
  const { saveDraft } = setup();
  await openDraft();
  fireEvent.click(screen.getByRole("button", { name: /^Modifica Bibita$/ }));
  const checkbox = screen.getByRole("checkbox", { name: "visualizza ricetta nel menu" });
  expect(checkbox).toBeChecked();
  const recipe = screen.getByRole("group", { name: "Ricetta base" });
  expect(recipe.contains(checkbox)).toBe(true);
  expect(checkbox.compareDocumentPosition(screen.getByRole("button", { name: "Seleziona ingredienti per Ricetta base" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(checkbox);
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
  expect(saveDraft.mock.calls[0][2].products[0]).toMatchObject({ showRecipeInMenu: false, ingredients: {} });
  await waitFor(() => expect(screen.getByText("Bozza salvata")).toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Chiudi scheda" }));
  fireEvent.click(screen.getByRole("button", { name: /^Modifica Bibita$/ }));
  expect(screen.getByRole("checkbox", { name: "visualizza ricetta nel menu" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("checkbox", { name: "visualizza ricetta nel menu" }));
  await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(2));
  expect(saveDraft.mock.calls[1][2].products[0].showRecipeInMenu).toBe(true);
});
