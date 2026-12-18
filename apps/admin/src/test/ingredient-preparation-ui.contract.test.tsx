import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualIngredient, IndividualProduct, IndividualStore, MenuAdminApi, MenuWorkspace } from "@pizzaos/domain";
import { materializePizzaMenu } from "@pizzaos/domain";
import { StoreConfiguration } from "../features/individual-ordering/components/store-configuration";
import { MenuProductForm } from "../features/catalog/components/menu-product-form";
import { MenuPreview } from "../features/catalog/components/menu-preview";
import { OperationalCatalog } from "../features/catalog/components/operational-catalog";
import { UnsavedChangesProvider } from "../features/unsaved-changes";

afterEach(cleanup);

const ingredients: IndividualIngredient[] = [
  { id: "pomodoro", name: "Pomodoro", stock: 10, food: { contains: [], mayContain: [] } },
  { id: "bufala", name: "Bufala", stock: 10, preparation: "post_cooking", food: { contains: ["Latte"], mayContain: [] } },
  { id: "pesto", name: "Pesto", stock: 10, food: { contains: [], mayContain: ["Frutta a guscio"] } },
];
const product: IndividualProduct = {
  id: "piatto", name: "Piatto", description: "", priceCents: 800, available: true,
  ingredients: { pomodoro: 1, bufala: 1, pesto: 1 }, allergens: [], options: [],
  ingredientPreparation: { pesto: "separate" }, foodIngredients: ingredients,
};

function RecipeEditor() {
  const [current, setCurrent] = useState(product);
  return <><MenuProductForm storeId="sede" product={current} index={0} ingredients={ingredients}
    products={[current]} sections={[]} onChange={change => setCurrent(value => ({ ...value, ...change }))}
    onMove={vi.fn()} onRemove={vi.fn()} onClose={vi.fn()} onUpload={vi.fn()} />
    <output aria-label="Prodotto corrente">{JSON.stringify(current)}</output></>;
}
const current = () => JSON.parse(screen.getByLabelText("Prodotto corrente").textContent!) as IndividualProduct;

it("include la ricetta della base legacy con preparazione ed esclude il panetto tecnico", () => {
  const stock: IndividualIngredient[] = [...ingredients, { id: "panetto", name: "Panetto tecnico", stock: 10 }];
  const pizza: IndividualProduct = { ...product, ingredients: { bufala: 1 }, ingredientPreparation: { pomodoro: "post_cooking" },
    foodIngredients: stock, productType: "pizza", pizza: { kind: "taste", sourceId: "piatto",
      defaultSelections: [{ optionId: "dough:classico", quantity: 1 }, { optionId: "base:rossa", quantity: 1 }] },
    options: [
      { id: "dough:classico", name: "Classico", priceCents: 0, ingredients: { panetto: 1 }, pizza: { kind: "dough", sourceId: "classico" } },
      { id: "base:rossa", name: "Rossa", priceCents: 0, ingredients: { pomodoro: 1 }, pizza: { kind: "base", sourceId: "rossa" } },
    ], groups: [
      { id: "dough", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["dough:classico"] },
      { id: "base", name: "Base", kind: "recipe", min: 1, max: 1, optionIds: ["base:rossa"] },
    ] };
  render(<MenuPreview storeId="sede" menu={{ id: "menu", name: "Menu", products: [pizza],
    sections: [{ id: "pizze", name: "Pizze", productIds: [pizza.id] }] }} ingredients={stock} />);
  const recipe = screen.getByText(/Pomodoro \(post cottura\)/);
  expect(recipe).toBeVisible();
  expect(recipe).not.toHaveTextContent("Panetto tecnico");
});

it("conserva ingredienti omonimi distinti con le rispettive preparazioni", () => {
  const stock: IndividualIngredient[] = [
    { id: "bufala-post", name: "Bufala", stock: 10, preparation: "post_cooking" },
    { id: "bufala-separate", name: "Bufala", stock: 10, preparation: "separate" },
  ];
  const candidate: IndividualProduct = { ...product, ingredients: { "bufala-post": 1, "bufala-separate": 1 },
    ingredientPreparation: undefined, foodIngredients: stock };
  render(<MenuPreview storeId="sede" menu={{ id: "menu", name: "Menu", products: [candidate],
    sections: [{ id: "piatti", name: "Piatti", productIds: [candidate.id] }] }} ingredients={stock} />);
  expect(screen.getByText(/Bufala \(post cottura\).*Bufala \(a parte\)/)).toBeVisible();
});

it("la ricetta di una Box con pizza inclusa esclude l'impasto tecnico della pizza", () => {
  const stock: IndividualIngredient[] = [...ingredients, { id: "panetto", name: "Panetto tecnico", stock: 10 }];
  const pizza: IndividualProduct = { ...product, id: "pizza-inclusa", name: "Pizza inclusa", productType: "pizza",
    ingredients: { pomodoro: 1, bufala: 1 }, ingredientPreparation: { pomodoro: "separate", bufala: "in_cooking" }, foodIngredients: stock,
    pizza: { kind: "taste", sourceId: "pizza-inclusa", defaultSelections: [{ optionId: "dough:classico", quantity: 1 }] },
    options: [{ id: "dough:classico", name: "Classico", priceCents: 0, ingredients: { panetto: 1 }, pizza: { kind: "dough", sourceId: "classico" } }],
    groups: [{ id: "dough", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["dough:classico"] }] };
  const box: IndividualProduct = { ...product, id: "box", name: "Box", productType: "box", ingredients: {},
    ingredientPreparation: undefined, options: [], meal: { steps: [], included: [{ productId: pizza.id }] } };
  render(<MenuPreview storeId="sede" menu={{ id: "menu", name: "Menu", products: [box, pizza],
    sections: [{ id: "box", name: "Box", productIds: [box.id] }] }} ingredients={stock} />);
  const recipe = screen.getByText(/Pomodoro.*Bufala/);
  expect(recipe).toBeVisible();
  expect(recipe).toHaveTextContent("Pomodoro (a parte)");
  expect(recipe).not.toHaveTextContent("Bufala (post cottura)");
  expect(recipe).not.toHaveTextContent("Panetto tecnico");
});

it("annullare Ricarica menu conserva i suggerimenti sporchi e non avvia un'altra lettura", async () => {
  const drink: IndividualProduct = { ...product, id: "acqua", name: "Acqua", ingredients: {} };
  const workspace: MenuWorkspace = { revision: 1, drafts: [], published: { id: "menu", name: "Menu", products: [product, drink],
    sections: [{ id: "piatti", name: "Piatti", productIds: [product.id, drink.id] }] } };
  const read = vi.fn<MenuAdminApi["workspace"]>().mockResolvedValueOnce(workspace)
    .mockRejectedValueOnce(new Error("Aggiornamento non disponibile"))
    .mockResolvedValue(workspace);
  const save = vi.fn<NonNullable<MenuAdminApi["updatePublishedSuggestions"]>>()
    .mockRejectedValue(Object.assign(new Error("Suggerimento non salvato"), { code: "invalid_input" }));
  const api: MenuAdminApi = { workspace: read, updatePublishedSuggestions: save, saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  const view = (refreshVersion: number) => <UnsavedChangesProvider><OperationalCatalog api={api} storeId="sede"
    ingredients={ingredients} onPublished={vi.fn()} refreshVersion={refreshVersion} /></UnsavedChangesProvider>;
  const { rerender } = render(view(0));
  await screen.findByRole("region", { name: "Anteprima menu" });
  rerender(view(1));
  const reload = await screen.findByRole("button", { name: "Ricarica menu" });
  const card = screen.getByText("Piatto", { selector: "strong" }).closest("article")!;
  fireEvent.click(within(card).getByText("Dettagli e scelte", { selector: "summary" }));
  fireEvent.click(within(card).getByRole("button", { name: "Seleziona abbinamenti consigliati" }));
  fireEvent.click(within(card).getByRole("checkbox", { name: "Acqua" }));
  await screen.findByRole("button", { name: "Riprova salvataggio" });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    fireEvent.click(reload);
    await act(async () => {});
    expect(confirm).toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Rimuovi Acqua dagli abbinamenti" })).toBeVisible();
    expect(save).toHaveBeenCalledOnce();
  } finally { confirm.mockRestore(); }
});

describe("preparazione degli ingredienti nell'interfaccia", () => {
  it("assume In cottura in Magazzino e salva subito la scelta senza alterare la ricetta", async () => {
    const store: IndividualStore = { id: "sede", name: "Sede", latitude: 41, longitude: 12, acceptingOrders: true,
      ingredients, products: [product], slots: [], deliveryBands: [] };
    const onSave = vi.fn<(draft: IndividualStore, original: IndividualStore) => Promise<boolean>>().mockResolvedValue(true);
    render(<StoreConfiguration store={store} isNew={false} section="inventory" busy={false}
      onSearchAddress={vi.fn()} onSave={onSave} />);
    const group = within(screen.getByRole("group", { name: "Preparazione abituale Pomodoro" }));
    expect(group.getByRole("button", { name: "In cottura" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(group.getByRole("button", { name: "A parte" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(onSave.mock.calls[0][0].ingredients[0]).toMatchObject({ preparation: "separate", stock: 10 });
    expect(onSave.mock.calls[0][0].products).toEqual([product]);
    expect(screen.queryByText(/contenitore separato/i)).toBeNull();
  });

  it("apre lo stesso menu con freccia e tasto destro, segna l'eredità e chiude con Escape", () => {
    render(<RecipeEditor />);
    const arrow = screen.getByRole("button", { name: "Preparazione di Bufala" });
    fireEvent.click(arrow);
    const menu = within(screen.getByRole("menu", { name: "Preparazione di Bufala" }));
    expect(menu.getAllByRole("menuitemradio")).toHaveLength(3);
    expect(menu.getByRole("menuitemradio", { name: "Post cottura" })).toHaveAttribute("aria-checked", "true");
    fireEvent.keyDown(menu.getByRole("menuitemradio", { name: "Post cottura" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(arrow).toHaveFocus();
    fireEvent.contextMenu(arrow.parentElement!);
    fireEvent.click(within(screen.getByRole("menu", { name: "Preparazione di Bufala" })).getByRole("menuitemradio", { name: "A parte" }));
    expect(current().ingredientPreparation).toEqual({ pesto: "separate", bufala: "separate" });
    expect(ingredients[1].preparation).toBe("post_cooking");
    expect(product.ingredientPreparation).toEqual({ pesto: "separate" });
  });

  it("rimuovere e riselezionare un ingrediente elimina la deroga precedente", () => {
    render(<RecipeEditor />);
    fireEvent.click(screen.getByRole("button", { name: "Rimuovi Pesto da Ricetta base" }));
    expect(current().ingredientPreparation?.pesto).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Seleziona ingredienti per Ricetta base" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Pesto" }));
    expect(current().ingredients.pesto).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preparazione di Pesto" }));
    expect(within(screen.getByRole("menu", { name: "Preparazione di Pesto" }))
      .getByRole("menuitemradio", { name: "In cottura" })).toHaveAttribute("aria-checked", "true");
  });

  it("permette scelta da tastiera e chiude al clic esterno senza una nuova modifica", () => {
    render(<RecipeEditor />);
    const arrow = screen.getByRole("button", { name: "Preparazione di Pomodoro" });
    arrow.focus();
    fireEvent.keyDown(arrow, { key: "ArrowDown" });
    const menu = within(screen.getByRole("menu", { name: "Preparazione di Pomodoro" }));
    const initial = menu.getByRole("menuitemradio", { name: "In cottura" });
    expect(initial).toHaveFocus();
    fireEvent.keyDown(initial, { key: "ArrowDown" });
    const post = menu.getByRole("menuitemradio", { name: "Post cottura" });
    expect(post).toHaveFocus();
    fireEvent.keyDown(post, { key: "Enter" });
    expect(current().ingredientPreparation).toEqual({ pesto: "separate", pomodoro: "post_cooking" });
    fireEvent.click(arrow);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(current().ingredientPreparation).toEqual({ pesto: "separate", pomodoro: "post_cooking" });
  });

  it("mostra la ricetta e le modalità, riservando gli allergeni a Dettagli e scelte anche senza opzioni", () => {
    render(<MenuPreview storeId="sede" menu={{ id: "menu", name: "Menu", products: [product],
      sections: [{ id: "piatti", name: "Piatti", productIds: [product.id] }] }} ingredients={ingredients} />);
    const recipe = screen.getByText(/Pomodoro.*Bufala \(post cottura\).*Pesto \(a parte\)/);
    expect(recipe).toBeVisible();
    expect(recipe).not.toHaveTextContent("Pomodoro (in cottura)");
    const summary = screen.getByText("Dettagli e scelte", { selector: "summary" });
    const details = summary.parentElement!;
    expect(details).not.toHaveAttribute("open");
    expect(details).not.toContainElement(recipe);
    fireEvent.click(summary);
    expect(within(details).getByText(/Latte/)).toBeVisible();
    expect(within(details).getByText(/Frutta a guscio/)).toBeVisible();
  });
});

it("salva e rimuove gli abbinamenti nel pubblicato senza creare né pubblicare una bozza", async () => {
  const drink: IndividualProduct = { ...product, id: "acqua", name: "Acqua", ingredients: {}, ingredientPreparation: undefined };
  let workspace: MenuWorkspace = { revision: 1, drafts: [], published: { id: "pubblicato", name: "Menu",
    products: [product, drink], sections: [{ id: "piatti", name: "Piatti", productIds: [product.id, drink.id] }] } };
  const updatePublishedSuggestions = vi.fn<NonNullable<MenuAdminApi["updatePublishedSuggestions"]>>()
    .mockImplementation(async (_storeId, mutation) => {
      const desired = mutation.changes.pairingProductIds!.value;
      workspace = { ...workspace, revision: workspace.revision + 1, published: { ...workspace.published!,
        products: workspace.published!.products.map(item => item.id === product.id ? { ...item, pairingProductIds: desired } : item) } };
      return workspace;
    });
  const api: MenuAdminApi = { workspace: vi.fn(async () => workspace), updatePublishedSuggestions,
    saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  render(<OperationalCatalog api={api} storeId="sede" ingredients={ingredients} onPublished={vi.fn()} />);
  await screen.findByRole("region", { name: "Anteprima menu" });
  const card = screen.getByText("Piatto", { selector: "strong" }).closest("article")!;
  fireEvent.click(within(card).getByText("Dettagli e scelte", { selector: "summary" }));
  fireEvent.click(within(card).getByRole("button", { name: "Seleziona abbinamenti consigliati" }));
  expect(within(card).queryByRole("checkbox", { name: "Piatto" })).toBeNull();
  fireEvent.click(within(card).getByRole("checkbox", { name: "Acqua" }));
  await waitFor(() => expect(updatePublishedSuggestions).toHaveBeenCalledOnce());
  expect(updatePublishedSuggestions.mock.calls[0]).toEqual(["sede", { menuId: "pubblicato", productId: "piatto",
    changes: { pairingProductIds: { expected: [], value: ["acqua"] } } }]);
  await act(async () => {});
  fireEvent.click(within(card).getByRole("button", { name: "Rimuovi Acqua dagli abbinamenti" }));
  await waitFor(() => expect(updatePublishedSuggestions).toHaveBeenCalledTimes(2));
  expect(updatePublishedSuggestions.mock.calls[1][1].changes.pairingProductIds).toEqual({ expected: ["acqua"], value: [] });
  expect(api.saveDraft).not.toHaveBeenCalled();
  expect(api.publish).not.toHaveBeenCalled();
});

it("modifica e rimuove il consiglio impasto sul pubblicato preservando le scelte incluse", async () => {
  const component = (id: string, name: string) => ({ id, name, description: "", priceCents: 0, available: true, ingredients: {} });
  const menu = materializePizzaMenu({ id: "pubblicato", name: "Menu", products: [],
    sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza"] }], pizzaCatalog: {
      doughs: [component("classico", "Classico"), component("integrale", "Integrale"), component("non-ammesso", "Non ammesso")],
      bases: [component("rossa", "Rossa")], formats: [component("standard", "Standard")], toppings: [], formulas: [],
      tastes: [{ id: "pizza", name: "Pizza", description: "", available: true, priceCents: 800,
        doughIds: ["classico", "integrale"], baseIds: ["rossa"], formatIds: ["standard"], toppingIds: [], includedToppingIds: [],
        standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "standard" }],
    } });
  const workspace: MenuWorkspace = { revision: 1, drafts: [], published: menu };
  const updatePublishedSuggestions = vi.fn<NonNullable<MenuAdminApi["updatePublishedSuggestions"]>>()
    .mockImplementation(async (_storeId, mutation) => {
      const { recommendedDoughId } = mutation.changes;
      return { ...workspace, revision: 2, published: materializePizzaMenu({ ...menu,
        pizzaCatalog: { ...menu.pizzaCatalog!, tastes: menu.pizzaCatalog!.tastes.map(taste => ({ ...taste,
          recommendedDoughId: recommendedDoughId!.value ?? undefined })) } }) };
    });
  const api: MenuAdminApi = { workspace: vi.fn(async () => workspace), updatePublishedSuggestions,
    saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  render(<OperationalCatalog api={api} storeId="sede" ingredients={[]} onPublished={vi.fn()} />);
  await screen.findByRole("region", { name: "Anteprima menu" });
  fireEvent.click(screen.getByText("Dettagli e scelte", { selector: "summary" }));
  const select = screen.getByRole("combobox", { name: "Impasto consigliato" });
  expect(within(select).queryByRole("option", { name: "Non ammesso" })).toBeNull();
  fireEvent.change(select, { target: { value: "integrale" } });
  await waitFor(() => expect(updatePublishedSuggestions).toHaveBeenCalledOnce());
  expect(updatePublishedSuggestions.mock.calls[0][1]).toEqual({ menuId: "pubblicato", productId: "pizza",
    changes: { recommendedDoughId: { expected: null, value: "integrale" } } });
  await waitFor(() => expect(screen.getByRole("combobox", { name: "Impasto consigliato" })).toHaveValue("integrale"));
  await act(async () => {});
  fireEvent.change(screen.getByRole("combobox", { name: "Impasto consigliato" }), { target: { value: "" } });
  await waitFor(() => expect(updatePublishedSuggestions).toHaveBeenCalledTimes(2));
  expect(updatePublishedSuggestions.mock.calls[1][1].changes.recommendedDoughId).toEqual({ expected: "integrale", value: null });
  const canonical = await updatePublishedSuggestions.mock.results[1].value;
  expect(canonical.published!.products[0].pizza!.defaultSelections).toEqual(menu.products[0].pizza!.defaultSelections);
  expect(canonical.published!.pizzaCatalog!.tastes[0].standardDoughId).toBe("classico");
  expect(api.saveDraft).not.toHaveBeenCalled();
  expect(api.publish).not.toHaveBeenCalled();
});

it.each(["meal-step", "box-step", "box-included"] as const)("nasconde l'impasto consigliato della pizza referenziata da %s", async reference => {
  const pizza: IndividualProduct = { ...product, id: "pizza", name: "Pizza", productType: "pizza", pizza: {
    kind: "taste", sourceId: "pizza", defaultSelections: [{ optionId: "classico", quantity: 1 }] },
    options: [{ id: "classico", name: "Classico", priceCents: 0, ingredients: {} },
      { id: "integrale", name: "Integrale", priceCents: 100, ingredients: {} }],
    groups: [{ id: "dough", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["classico", "integrale"] }],
  };
  const composite: IndividualProduct = { ...product, id: "composito", name: "Composito",
    productType: reference === "meal-step" ? "meal" : "box", ingredients: {},
    meal: reference === "box-included" ? { steps: [], included: [{ productId: "pizza" }] } : {
      steps: [{ id: "principale", name: "Principale", alternatives: [{ productId: "pizza", priceCents: 0 }] }],
    } };
  const workspace: MenuWorkspace = { revision: 1, drafts: [], published: { id: "menu", name: "Menu",
    products: [pizza, composite], sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza"] }] } };
  const api: MenuAdminApi = { workspace: vi.fn(async () => workspace), updatePublishedSuggestions: vi.fn(),
    saveDraft: vi.fn(), publish: vi.fn(), removeDraft: vi.fn(), uploadImage: vi.fn() };
  render(<OperationalCatalog api={api} storeId="sede" ingredients={ingredients} onPublished={vi.fn()} />);
  await screen.findByRole("region", { name: "Anteprima menu" });
  const card = screen.getByText("Pizza", { selector: "strong" }).closest("article")!;
  fireEvent.click(within(card).getByText("Dettagli e scelte", { selector: "summary" }));
  expect(within(card).queryByRole("combobox", { name: "Impasto consigliato" })).toBeNull();
  expect(within(card).getByRole("button", { name: "Seleziona abbinamenti consigliati" })).toBeVisible();
  expect(api.updatePublishedSuggestions).not.toHaveBeenCalled();
});
