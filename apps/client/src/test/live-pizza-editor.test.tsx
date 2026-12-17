import { beforeEach, describe, expect, it, vi } from "vitest";
import { customerMenuSections, menuTelemetryLayout, emptyPizzaCatalog, materializePizzaMenu, materializeSandwich, resolveMenuComposition, type IndividualProduct, type IndividualStore, type MenuSelection, type PizzaComponent, type PizzaEntry } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { LivePizzaEditor } from "../features/customization";
import { OperationalMenu } from "../features/menu";

function fixture() {
  const component = (id: string, name: string, priceCents = 0): PizzaComponent => ({
    id, name, description: "", priceCents, available: true, ingredients: {}
  });
  const standard: PizzaEntry = {
    id: "margherita", name: "Margherita", description: "Pomodoro e mozzarella", priceCents: 600, available: true,
    standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "standard",
    doughIds: ["classico", "integrale"], baseIds: ["rossa", "bianca"], formatIds: ["standard"], toppingIds: ["mozzarella", "basilico"]
  };
  const catalog = emptyPizzaCatalog();
  catalog.doughs = [component("classico", "Classico"), component("integrale", "Integrale", 120)];
  catalog.bases = [{ ...component("rossa", "Rossa"), imagePath: "/images/pizza/rossa-classica.png" }, component("bianca", "Bianca")];
  catalog.formats = [component("standard", "Classica 32 cm")];
  catalog.toppings = [
    { ...component("mozzarella", "Mozzarella", 200), category: "Latticini", ingredients: { latte: 1 } },
    { ...component("basilico", "Basilico", 100), category: "Vegetali", ingredients: { basilico: 1 } }
  ];
  catalog.tastes = [{ ...standard, includedToppingIds: ["mozzarella"], toppingImagePath: "/images/topping/margherita.png",
    previewImages: [{ doughId: "integrale", baseId: "rossa", imagePath: "/images/pizza/rossa-integrale.png" }] }];
  catalog.formulas = [{ ...standard, id: "wild", name: "Wild", offer: "Wild" }];
  const menu = materializePizzaMenu({ id: "menu", name: "Menu", sections: [], products: [], pizzaCatalog: catalog });
  const store: IndividualStore = { id: "store", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true,
    deliveryBands: [], ingredients: [], products: menu.products, slots: [], menu };
  return { store, taste: menu.products.find(product => product.id === "margherita") as IndividualProduct,
    formula: menu.products.find(product => product.id === "wild") as IndividualProduct };
}

beforeEach(() => {
  cleanupDom();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
});

describe("pizza choices after product selection", () => {
  it("lascia vuoto il prezzo degli impasti gratuiti e mostra i supplementi", () => {
    const { store, taste } = fixture();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    domFireEvent.click(domScreen.getByRole("button", { name: /^Impasto/ }));
    const freeDough = domScreen.getByRole("radio", { name: "Classico" });
    expect(freeDough.closest("label")?.textContent).toBe("Classico");
    const paidDough = domScreen.getByRole("radio", { name: /Integrale/ });
    expect(paidDough.closest("label")?.textContent).toMatch(/\+1,20\s*€/);
    domFireEvent.click(paidDough);
    expect((paidDough as HTMLInputElement).checked).toBe(true);
    expect(freeDough.closest("label")?.textContent).toBe("Classico");
    expect(paidDough.closest("label")?.textContent).toMatch(/\+1,20\s*€/);
  });

  it("isola il menu e segue il viewport visibile durante l'apertura della tastiera", () => {
    const { store, taste } = fixture();
    const previousViewport = Object.getOwnPropertyDescriptor(window, "visualViewport");
    const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    const previousPosition = document.body.style.position;
    try {
      renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={vi.fn()} />);
      const dialog = domScreen.getByRole("dialog");
      expect(document.body.style.position).toBe("fixed");
      viewport.height = 380;
      viewport.offsetTop = 42;
      viewport.dispatchEvent(new Event("resize"));
      expect(dialog.style.getPropertyValue("--editor-height")).toBe("380px");
      expect(dialog.style.getPropertyValue("--editor-top")).toBe("42px");
      cleanupDom();
      expect(document.body.style.position).toBe(previousPosition);
      viewport.height = 844;
      viewport.dispatchEvent(new Event("resize"));
      expect(dialog.style.getPropertyValue("--editor-height")).toBe("380px");
    } finally {
      cleanupDom();
      if (previousViewport) Object.defineProperty(window, "visualViewport", previousViewport);
      else Reflect.deleteProperty(window, "visualViewport");
    }
  });
  it("separates visible formulas once and measures the positions shown to customers", () => {
    const { store, formula, taste } = fixture();
    store.products.push({ ...formula, id: "hidden" }, { ...formula, id: "component", standaloneAvailable: false });
    store.menu!.sections = [
      { id: "private", name: "Private", hidden: true, productIds: ["hidden"] },
      { id: "pizza-custom", name: "Pizze", productIds: [formula.id, taste.id, "component"] },
      { id: "other", name: "Other", productIds: [formula.id] }
    ];
    expect(customerMenuSections(store)).toEqual([
      { id: "pizza-custom-2", name: "Pizza custom", productIds: [formula.id] },
      { id: "pizza-custom", name: "Pizze", productIds: [taste.id] }
    ]);
    expect(menuTelemetryLayout(store)?.cells).toEqual([
      { sectionId: "pizza-custom-2", productId: formula.id, position: 0 },
      { sectionId: "pizza-custom", productId: taste.id, position: 0 }
    ]);
    store.products = store.products.filter(item => item.id !== formula.id);
    expect(customerMenuSections(store).map(section => section.name)).toEqual(["Pizze"]);
  });

  it("follows a promotion for a category containing only formulas", () => {
    const { store, formula, taste } = fixture();
    store.menu!.sections = [
      { id: "pizza-custom", name: "Pizze", productIds: [taste.id] },
      { id: "speciali", name: "Speciali", productIds: [formula.id] }
    ];
    const previous = window.location.href;
    try {
      window.history.replaceState(null, "", "?categoria=speciali");
      renderDom(<OperationalMenu store={store} followCategoryLink onAdd={vi.fn()}
        preferences={{ avoid: [], save: vi.fn(), busy: false, message: "", authenticated: false, retry: vi.fn(), available: true }} />);
      expect(document.activeElement?.id).toBe("categoria-pizza-custom-2");
    } finally {
      window.history.replaceState(null, "", previous);
    }
  });

  it("opens dough choices only for a selected pizza and keeps each new pizza independent", () => {
    const { store } = fixture();
    const drink: IndividualProduct = { id: "acqua", name: "Acqua", description: "", allergens: [], ingredients: {}, priceCents: 150, available: true, options: [] };
    store.products.push(drink);
    store.menu!.sections = [{ id: "prodotti", name: "Prodotti", productIds: store.products.map(product => product.id) }];
    const save = vi.fn();
    renderDom(<OperationalMenu store={store} preferences={{ avoid: [], save: vi.fn(), busy: false, message: "", authenticated: false, retry: vi.fn(), available: true }} onAdd={save} />);

    expect(domScreen.queryByRole("heading", { name: "La pizza a modo tuo" })).toBeNull();
    expect(domScreen.queryByRole("radio")).toBeNull();
    expect(domScreen.queryByRole("dialog")).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Acqua" }));
    expect(domScreen.getByRole("dialog", { name: "Acqua" })).toBeTruthy();
    expect(domScreen.queryByRole("button", { name: /^Impasto/ })).toBeNull();
    expect(save).not.toHaveBeenCalled();
    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi" }));
    expect(save).toHaveBeenCalledWith({ productId: "acqua", quantity: 1, optionIds: [], notes: "" });
    expect(domScreen.queryByRole("dialog")).toBeNull();

    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Margherita" }));
    domFireEvent.click(domScreen.getByRole("button", { name: /^Impasto/ }));
    domFireEvent.click(domScreen.getByRole("radio", { name: /Integrale/ }));
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ productId: "margherita", selections: expect.arrayContaining([
      { optionId: "dough:integrale", quantity: 1 }
    ]) }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Margherita" }));
    domFireEvent.click(domScreen.getByRole("button", { name: /^Impasto/ }));
    expect((domScreen.getByRole("radio", { name: /Classico/ }) as HTMLInputElement).checked).toBe(true);
    expect((domScreen.getByRole("radio", { name: /Integrale/ }) as HTMLInputElement).checked).toBe(false);
  });
});

describe("persistent pizza editor using the PoC presentation", () => {
  it("mostra il consiglio soltanto in Impasto senza selezionarlo", () => {
    const { store, taste } = fixture();
    taste.pizza!.recommendedDoughOptionId = "dough:integrale";
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    expect(domScreen.getByRole("button", { name: /Impasto.*Consigliato: Integrale/ })).toBeTruthy();
    domFireEvent.click(domScreen.getByRole("button", { name: /^Impasto/ }));
    expect((domScreen.getByRole("radio", { name: /Classico/ }) as HTMLInputElement).checked).toBe(true);
    expect((domScreen.getByRole("radio", { name: /Integrale/ }) as HTMLInputElement).checked).toBe(false);
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ selections: expect.arrayContaining([
      { optionId: "dough:classico", quantity: 1 }
    ]) }));
  });

  it("non mostra un impasto consigliato esaurito o mancante", () => {
    const { store, taste } = fixture();
    taste.pizza!.recommendedDoughOptionId = "dough:integrale";
    taste.options.find(option => option.id === "dough:integrale")!.available = false;
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    expect(domScreen.queryByText(/Consigliato:/)).toBeNull();
  });

  it("always shows ingredients and allergen icons with informative toasts as choices change", () => {
    const { store, taste } = fixture();
    taste.food = { contains: ["Glutine"], mayContain: ["Sesamo"] };
    taste.foodIngredients = [{ id: "latte", name: "Latte", food: { contains: ["Latte"], mayContain: [] } }];
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={["Latte"]} onClose={vi.fn()} onSave={vi.fn()} />);
    expect(domScreen.queryByRole("button", { name: "Informazioni ingredienti e allergeni" })).toBeNull();
    expect(domScreen.queryByRole("heading", { name: "Ingredienti e allergeni" })).toBeNull();
    expect(domScreen.getByText("Latte", { selector: "p" })).toBeTruthy();
    const gluten = domScreen.getByRole("button", { name: "Contiene Glutine" });
    expect(gluten.textContent).toBe("🌾");
    domFireEvent.click(gluten);
    expect(domScreen.getByText("🌾 Contiene Glutine")).toBeTruthy();
    domFireEvent.click(domScreen.getByRole("button", { name: "Può Contenere Sesamo" }));
    expect(domScreen.getByText("🌱 Può Contenere Sesamo")).toBeTruthy();
    expect(domScreen.queryByText("🌾 Contiene Glutine")).toBeNull();
    expect(domScreen.getByRole("group", { name: "Allergeni della composizione" }).querySelectorAll("button")).toHaveLength(3);
    expect(domScreen.queryByText("Può contenere:")).toBeNull();
    expect(domScreen.getByText(/Da verificare per le tue preferenze: Latte/)).toBeTruthy();
    const allergenLink = domScreen.getByRole("button", { name: "Allergeni" });
    allergenLink.focus();
    domFireEvent.click(allergenLink);
    const details = domScreen.getByRole("dialog", { name: "Allergeni" });
    expect(details.textContent).toContain("Margherita");
    expect(Array.from(details.querySelectorAll("li"), row => row.textContent)).toEqual([
      "🌾GlutineContiene", "🥛LatteContiene", "🌱SesamoPuò contenere"
    ]);
    expect(domScreen.queryByText("🌱 Può Contenere Sesamo")).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Indietro" }));
    expect(domScreen.queryByRole("dialog", { name: "Allergeni" })).toBeNull();
    expect(document.activeElement).toBe(allergenLink);
    domFireEvent.click(domScreen.getByRole("button", { name: /^Ingredienti/ }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella incluso" }));
    expect(domScreen.queryByRole("button", { name: "Contiene Latte" })).toBeNull();
    domFireEvent.click(allergenLink);
    const updated = domScreen.getByRole("dialog", { name: "Allergeni" });
    expect(Array.from(updated.querySelectorAll("h2"), heading => heading.textContent)).toEqual(["Glutine", "Sesamo"]);
    const cancel = new Event("cancel", { bubbles: false, cancelable: true });
    domFireEvent(updated, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(domScreen.queryByRole("dialog", { name: "Allergeni" })).toBeNull();
    expect(domScreen.getByRole("dialog", { name: "Margherita" })).toBeTruthy();
  });

  it.each([true, false])("keeps menu navigation without the preview or incomplete-food notice (assets: %s)", withAssets => {
    const { store, taste } = fixture();
    if (!withAssets) {
      taste.imageId = undefined;
      taste.pizza!.previewImages = [];
      taste.pizza!.toppingImagePath = undefined;
      for (const option of taste.options) if (option.pizza) option.pizza.imagePath = undefined;
    }
    const close = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={close} onSave={vi.fn()} />);
    expect(domScreen.getByRole("heading", { name: taste.name })).toBeTruthy();
    expect(domScreen.queryByRole("img")).toBeNull();
    expect(domScreen.queryByText("La tua pizza prende forma qui.")).toBeNull();
    expect(domScreen.queryByText("Informazione da verificare")).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Chiudi personalizzazione" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it.each(["dough", "format"] as const)("hides %s with at most one available choice and preserves defaults", kind => {
    const { store, taste } = fixture();
    const group = taste.groups!.find(group => group.kind === kind)!;
    const defaultId = taste.pizza!.defaultSelections.find(choice => group.optionIds.includes(choice.optionId))!.optionId;
    const alternative = { ...taste.options.find(option => option.id === defaultId)!, id: `${kind}:unavailable`, name: "Esaurito", available: false };
    taste.options = [...taste.options.filter(option => !group.optionIds.includes(option.id) || option.id === defaultId), alternative];
    group.optionIds = [defaultId, alternative.id];
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    expect(domScreen.queryByRole("heading", { name: kind === "dough" ? "Impasto" : "Formato" })).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ selections: taste.pizza!.defaultSelections }));
  });

  it("shows format choices when multiple formats are available", () => {
    const { store, taste } = fixture();
    const standard = taste.options.find(option => option.pizza?.kind === "format")!;
    taste.options.push({ ...standard, id: "format:maxi", name: "Maxi" });
    taste.groups!.find(group => group.kind === "format")!.optionIds.push("format:maxi");
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    domFireEvent.click(domScreen.getByRole("button", { name: /^Formato/ }));
    expect(domScreen.getByRole("radiogroup", { name: /formato/ }).querySelectorAll('input[type="radio"]')).toHaveLength(2);
    domFireEvent.click(domScreen.getByRole("radio", { name: /Maxi/ }));
    expect((domScreen.getByRole("radio", { name: /Maxi/ }) as HTMLInputElement).checked).toBe(true);
  });

  it("applies initial menu choices to a new line, preview and price", () => {
    const { store, taste } = fixture();
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save}
      initialSelections={[{ optionId: "dough:integrale", quantity: 1 }, { optionId: "base:bianca", quantity: 1 }]} />);
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("7,20");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ quantity: 1, notes: "", selections: expect.arrayContaining([
      { optionId: "dough:integrale", quantity: 1 }, { optionId: "base:bianca", quantity: 1 }, { optionId: "format:standard", quantity: 1 }
    ]) }));
    const savedSelections = save.mock.calls[0][0].selections as { optionId: string; quantity: number }[];
    expect(savedSelections).not.toContainEqual({ optionId: "dough:classico", quantity: 1 });
    expect(savedSelections).not.toContainEqual({ optionId: "base:rossa", quantity: 1 });
  });

  it("keeps existing line choices, quantity and notes ahead of initial menu selections", () => {
    const { store, taste } = fixture();
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save}
      initialSelections={[{ optionId: "dough:integrale", quantity: 1 }, { optionId: "base:bianca", quantity: 1 }]}
      line={{ productId: taste.id, quantity: 3, notes: "Tagliata", optionIds: [], selections: taste.pizza!.defaultSelections }} />);
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("18,00");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiorna scelta/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ quantity: 3, notes: "Tagliata", selections: taste.pizza!.defaultSelections }));
  });

  it.each(["missing", "unavailable"])("requires an explicit replacement for %s required selections", kind => {
    const { store, taste } = fixture();
    const save = vi.fn();
    const selection = kind === "missing" ? "dough:scomparso" : "dough:integrale";
    if (kind === "unavailable") taste.options.find(({ id }) => id === selection)!.available = false;
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save}
      line={{ productId: taste.id, quantity: 1, notes: "", optionIds: [], selections: [
        ...taste.pizza!.defaultSelections.filter(choice => choice.optionId !== "dough:classico"), { optionId: selection, quantity: 1 }
      ] }} />);
    const submit = domScreen.getByRole("button", { name: "Conferma modifica" });
    expect(submit.hasAttribute("disabled")).toBe(true);
    domFireEvent.click(submit);
    expect(save).not.toHaveBeenCalled();
    domFireEvent.click(domScreen.getByRole("radio", { name: /Classico/ }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Conferma modifica" }));
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].selections).not.toContainEqual({ optionId: selection, quantity: 1 });
  });

  it("keeps the PoC sections and standard selections and saves a typed taste line", () => {
    const { store, taste } = fixture();
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    expect(domScreen.getByRole("dialog", { name: "Margherita" }).parentElement).toBe(document.body);
    for (const name of ["Impasto", "Base", "Ingredienti", "Extra", "Note per la cucina"]) {
      expect(domScreen.getByRole("heading", { name }).textContent).toBe(name);
    }
    expect(domScreen.queryByRole("img")).toBeNull();
    domFireEvent.click(domScreen.getByRole("heading", { name: "Impasto" }).closest("button") as HTMLButtonElement);
    domFireEvent.click(domScreen.getByRole("radio", { name: /Integrale/ }));
    expect(domScreen.queryByRole("img")).toBeNull();
    domFireEvent.change(domScreen.getByLabelText("Messaggio opzionale"), { target: { value: "Ben cotta" } });
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("7,20");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ productId: taste.id, kind: "pizza_taste", notes: "Ben cotta",
      selections: expect.arrayContaining([{ optionId: "dough:integrale", quantity: 1 }]) }));
  });

  it("removes included toppings without changing price, and restores them only from the Extra section", () => {
    const { store, taste } = fixture();
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    domFireEvent.click(domScreen.getByRole("heading", { name: "Ingredienti" }).closest("button") as HTMLButtonElement);
    expect(domScreen.queryByRole("button", { name: "Mozzarella extra" })).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella incluso" }));
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("6,00");
    domFireEvent.click(domScreen.getByRole("button", { name: /^Extra/ }));
    const extra = domScreen.getAllByRole("button", { name: "Mozzarella escluso" }).find(button => !button.closest("[inert]"))!;
    domFireEvent.click(extra);
    expect(domScreen.getAllByRole("button", { name: "Mozzarella incluso" }).every(button => button.getAttribute("aria-pressed") === "true")).toBe(true);
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("8,00");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save.mock.calls[0][0].selections).toContainEqual({ optionId: "extra:mozzarella", quantity: 1 });
    expect(save.mock.calls[0][0].selections).not.toContainEqual({ optionId: "remove:mozzarella", quantity: 1 });
  });

  it("matches a taste ingredient with its warehouse extra through the explicit ingredient reference", () => {
    const { store } = fixture();
    const source = store.menu!.pizzaCatalog!;
    source.toppings[0].id = "ingredient:latte";
    source.toppings.push({ ...structuredClone(source.toppings[0]), id: "inventory:latte", inventoryIngredientId: "latte" });
    source.tastes[0].includedToppingIds = ["ingredient:latte"];
    source.tastes[0].toppingIds = ["inventory:latte", "basilico"];
    const taste = materializePizzaMenu({ id: "menu", name: "Menu", sections: [], products: [], pizzaCatalog: source }).products.find(({ id }) => id === "margherita")!;
    store.products = [taste];
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    domFireEvent.click(domScreen.getByRole("heading", { name: "Ingredienti" }).closest("button") as HTMLButtonElement);
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella incluso" }));
    domFireEvent.click(domScreen.getByRole("button", { name: /^Extra/ }));
    domFireEvent.click(domScreen.getAllByRole("button", { name: "Mozzarella escluso" }).find(button => !button.closest("[inert]"))!);
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("8,00");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ selections: expect.arrayContaining([
      { optionId: "extra:inventory:latte", quantity: 1 }
    ]) }));
    expect(save.mock.calls[0][0].selections).not.toContainEqual({ optionId: "remove:ingredient:latte", quantity: 1 });
    const extra = save.mock.calls[0][0].selections as MenuSelection[];
    expect(resolveMenuComposition(taste, extra)).toMatchObject({ valid: true, unitCents: 800, recipe: { latte: 2 } });
    domFireEvent.click(domScreen.getByRole("button", { name: /^Ingredienti/ }));
    domFireEvent.click(domScreen.getAllByRole("button", { name: "Mozzarella incluso" })[0]);
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("6,00");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    const without = save.mock.calls[1][0].selections as MenuSelection[];
    expect(without).toContainEqual({ optionId: "remove:ingredient:latte", quantity: 1 });
    expect(without).not.toContainEqual({ optionId: "extra:inventory:latte", quantity: 1 });
    expect(resolveMenuComposition(taste, without).recipe).not.toHaveProperty("latte");
    domFireEvent.click(domScreen.getAllByRole("button", { name: "Mozzarella escluso" })[0]);
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    const normal = save.mock.calls[2][0].selections as MenuSelection[];
    expect(normal).not.toContainEqual({ optionId: "remove:ingredient:latte", quantity: 1 });
    expect(normal).not.toContainEqual({ optionId: "extra:inventory:latte", quantity: 1 });
    expect(resolveMenuComposition(taste, normal)).toMatchObject({ valid: true, unitCents: 600, recipe: { latte: 1 } });
  });

  it("shows only the extra list after one click and keeps selections when reopened", () => {
    const { store, formula } = fixture();
    renderDom(<LivePizzaEditor store={store} product={formula} disabled={false} avoid={[]} onClose={vi.fn()} onSave={vi.fn()} />);
    const toggle = domScreen.getByRole("button", { name: /^Extra/ });
    expect(toggle.textContent).toContain("Per ancora più gusto!");
    const mozzarella = domScreen.getByRole("button", { name: "Mozzarella escluso" });
    const basilico = domScreen.getByRole("button", { name: "Basilico escluso" });
    expect(mozzarella.closest("[inert]")).not.toBeNull();
    domFireEvent.click(toggle);
    for (const option of [mozzarella, basilico]) expect(option.closest("[inert]")).toBeNull();
    for (const category of ["Latticini", "Vegetali"]) {
      expect(domScreen.queryByRole("heading", { name: category })).toBeNull();
    }
    expect(domScreen.queryByText(/opzioni disponibili/)).toBeNull();
    domFireEvent.click(basilico);
    expect(toggle.textContent).toContain("1 selezionati");
    domFireEvent.click(toggle);
    expect(basilico.closest("[inert]")).not.toBeNull();
    domFireEvent.click(toggle);
    expect(domScreen.getByRole("button", { name: "Basilico incluso" }).getAttribute("aria-pressed")).toBe("true");
    expect(basilico.closest("[inert]")).toBeNull();
  });

  it("starts a formula without taste and discounts distinct extras without quantity controls", () => {
    const { store, formula } = fixture();
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={formula} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    domFireEvent.click(domScreen.getByRole("heading", { name: "Ingredienti" }).closest("button") as HTMLButtonElement);
    expect(domScreen.getByText("Nessun ingrediente del gusto predefinito.")).toBeTruthy();
    domFireEvent.click(domScreen.getByRole("heading", { name: "Extra" }).closest("button") as HTMLButtonElement);
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella escluso" }));
    expect(domScreen.queryByRole("button", { name: "Aggiungi Mozzarella" })).toBeNull();
    expect(domScreen.queryByRole("button", { name: "Togli Mozzarella" })).toBeNull();
    expect(domScreen.queryByLabelText("Quantità Mozzarella")).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: "Basilico escluso" }));
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("7,80");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ kind: "pizza_formula",
      selections: expect.arrayContaining([{ optionId: "extra:mozzarella", quantity: 1 }, { optionId: "extra:basilico", quantity: 1 }]) }));
  });

  it("requires an explicit toggle to correct a saved repeated extra without changing the original line", () => {
    const { store, formula } = fixture();
    const line = { productId: formula.id, quantity: 2, optionIds: [], notes: "Ben cotta",
      selections: [...formula.pizza!.defaultSelections, { optionId: "extra:mozzarella", quantity: 2 }] };
    const original = structuredClone(line);
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={formula} line={line} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    expect((domScreen.getByRole("button", { name: /Aggiorna scelta/ }) as HTMLButtonElement).disabled).toBe(true);
    domFireEvent.click(domScreen.getByRole("button", { name: /^Extra/ }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella incluso" }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella escluso" }));
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiorna scelta/ }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ quantity: 2, notes: "Ben cotta",
      selections: expect.arrayContaining([{ optionId: "extra:mozzarella", quantity: 1 }]) }));
    expect(line).toEqual(original);
  });

  it("keeps distinct extra toppings with the same ingredient and different doses selected together", () => {
    const { store } = fixture();
    const source = store.menu!.pizzaCatalog!;
    source.toppings.push({ ...structuredClone(source.toppings[0]), id: "provola", name: "Provola", priceCents: 170, ingredients: { latte: 3 } });
    source.formulas[0].toppingIds = ["mozzarella", "provola"];
    source.formulas[0].extraOffer = { quota: 0, percent: 0 };
    const formula = materializePizzaMenu({ id: "menu", name: "Menu", sections: [], products: [], pizzaCatalog: source }).products.find(({ id }) => id === "wild")!;
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={formula} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save} />);
    domFireEvent.click(domScreen.getByRole("heading", { name: "Extra" }).closest("button") as HTMLButtonElement);
    domFireEvent.click(domScreen.getByRole("button", { name: "Mozzarella escluso" }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Provola escluso" }));
    expect(domScreen.getByTestId("customization-total-value").textContent).toContain("9,70");
    domFireEvent.click(domScreen.getByRole("button", { name: /Aggiungi al carrello/ }));
    const selected = save.mock.calls[0][0].selections as MenuSelection[];
    expect(selected).toEqual(expect.arrayContaining([{ optionId: "extra:mozzarella", quantity: 1 }, { optionId: "extra:provola", quantity: 1 }]));
    expect(resolveMenuComposition(formula, selected)).toMatchObject({ valid: true, unitCents: 970, recipe: { latte: 4 } });
  });

  it("preserves edit quantity and notes and confirms removal of disappeared selections", () => {
    const { store, taste } = fixture();
    const save = vi.fn();
    renderDom(<LivePizzaEditor store={store} product={taste} disabled={false} avoid={[]} onClose={vi.fn()} onSave={save}
      line={{ productId: taste.id, quantity: 3, notes: "Tagliata", optionIds: [], selections: [
        ...taste.pizza!.defaultSelections, { optionId: "missing", quantity: 1 }
      ] }} />);
    expect(domScreen.getByLabelText("Messaggio opzionale").getAttribute("maxlength")).toBe("500");
    expect(domScreen.getByRole("button", { name: "Conferma modifica" }).hasAttribute("disabled")).toBe(false);
    expect(domScreen.getAllByRole("status").some(node => /opzioni non sono più disponibili e sono state rimosse/.test(node.textContent ?? ""))).toBe(true);
    expect(save).not.toHaveBeenCalled();
    domFireEvent.click(domScreen.getByRole("button", { name: "Conferma modifica" }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ quantity: 3, notes: "Tagliata" }));
  });
});


describe("schede prodotto e abbinamenti", () => {
  it.each(["pizza", "sandwich", "product"])("mostra gli abbinamenti solo dentro la scheda %s e conserva la composizione", type => {
    const { store, taste } = fixture();
    const drink: IndividualProduct = { id: "acqua", name: "Acqua", description: "Naturale", allergens: [], ingredients: {}, priceCents: 150, available: true, options: [] };
    const product = type === "pizza" ? taste : type === "sandwich" ? materializeSandwich({ ...drink,
      id: "panino", name: "Panino", productType: "sandwich", priceCents: 900, ingredients: { pomodoro: 1 },
      foodIngredients: [{ id: "pomodoro", name: "Pomodoro" }], baseIngredientIds: ["pomodoro"]
    }, [{ id: "pomodoro", name: "Pomodoro", stock: null, extra: { enabled: true, priceCents: 100, dose: 1 } }, { id: "formaggio", name: "Formaggio", stock: 10,
      extra: { enabled: true, priceCents: 200, dose: 1 } }]) : { ...drink, id: "bibita", name: "Bibita" };
    product.pairingProductIds = [drink.id];
    store.products = [product, drink];
    store.menu!.sections = [{ id: "prodotti", name: "Prodotti", productIds: store.products.map(item => item.id) }];
    const save = vi.fn();
    renderDom(<OperationalMenu store={store} preferences={{ avoid: [], save: vi.fn(), busy: false, message: "", authenticated: false, retry: vi.fn(), available: true }} onAdd={save} />);
    expect(domScreen.queryByText("Abbinamenti consigliati")).toBeNull();
    domFireEvent.click(domScreen.getByRole("button", { name: `Aggiungi ${product.name}` }));
    const heading = domScreen.getByRole("heading", { name: "Abbinamenti consigliati" });
    const notes = type === "product" ? null : domScreen.getByLabelText("Messaggio opzionale");
    if (notes) expect(heading.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    else expect(domScreen.queryByRole("textbox")).toBeNull();
    if (type !== "product") {
      domFireEvent.click(domScreen.getByRole("button", { name: /^Ingredienti/ }));
      expect(domScreen.queryByRole("button", { name: type === "sandwich" ? "Pomodoro extra" : "Mozzarella extra" })).toBeNull();
      const extras = domScreen.getByRole("button", { name: /^Extra/ });
      expect(extras.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      domFireEvent.click(extras);
      domFireEvent.click(domScreen.getByRole("button", { name: type === "sandwich" ? "Formaggio escluso" : "Basilico escluso" }));
    }
    if (notes) domFireEvent.change(notes, { target: { value: "Da dividere" } });
    domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Acqua al carrello" }));
    expect(save).toHaveBeenCalledWith({ productId: drink.id, quantity: 1, optionIds: [], notes: "" });
    expect(domScreen.getByRole("dialog", { name: product.name })).toBeTruthy();
    if (notes) expect((notes as HTMLInputElement).value).toBe("Da dividere");
    domFireEvent.click(domScreen.getByRole("button", { name: "Chiudi personalizzazione" }));
    expect(domScreen.queryByText("Abbinamenti consigliati")).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);
  });
});


it("configura un abbinamento senza perdere note e selezioni della pizza aperta", () => {
  const { store, taste } = fixture();
  const sandwich = materializeSandwich({ id: "panino", name: "Panino", description: "", productType: "sandwich",
    allergens: [], ingredients: { pomodoro: 1 }, priceCents: 900, available: true, options: []
  }, [{ id: "pomodoro", name: "Pomodoro", stock: null }]);
  taste.pairingProductIds = [sandwich.id];
  store.products = [taste, sandwich];
  store.menu!.sections = [{ id: "prodotti", name: "Prodotti", productIds: store.products.map(item => item.id) }];
  const save = vi.fn();
  renderDom(<OperationalMenu store={store} preferences={{ avoid: [], save: vi.fn(), busy: false, message: "", authenticated: false, retry: vi.fn(), available: true }} onAdd={save} />);
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Margherita" }));
  domFireEvent.change(domScreen.getByLabelText("Messaggio opzionale"), { target: { value: "Ben cotta" } });
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Panino al carrello" }));
  expect(domScreen.getByRole("dialog", { name: "Panino" })).toBeTruthy();
  const closeButtons = domScreen.getAllByRole("button", { name: "Chiudi personalizzazione" });
  domFireEvent.click(closeButtons[closeButtons.length - 1]);
  expect(save).not.toHaveBeenCalled();
  expect((domScreen.getByLabelText("Messaggio opzionale") as HTMLTextAreaElement).value).toBe("Ben cotta");
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Panino al carrello" }));
  const addButtons = domScreen.getAllByRole("button", { name: /[0-9].*Aggiungi al carrello/ });
  domFireEvent.click(addButtons[addButtons.length - 1]);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ productId: "panino" }));
  expect(domScreen.queryByRole("dialog", { name: "Panino" })).toBeNull();
  expect((domScreen.getByLabelText("Messaggio opzionale") as HTMLTextAreaElement).value).toBe("Ben cotta");
});
