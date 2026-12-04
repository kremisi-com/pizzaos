import { expect, test } from "./fixture";
import { materializePizzaMenu, type IndividualProduct, type IndividualStore, type MenuDraft, type MenuWorkspace, type PizzaComponent } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_ADMIN_URL!;
const storePath = "/api/pilot/v1/pilot/stores/roma";
const menuPath = `${storePath}/menu-admin`;

for (const width of [1440, 390]) {
  test(`preparazione e suggerimenti persistono nei tre pannelli a ${width}px`, async ({ page, context }, testInfo) => {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
    await page.setViewportSize({ width, height: 1000 });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const store = await (await context.request.get(`${origin}${storePath}`, { timeout: 60_000 })).json() as IndividualStore;
    const configured = await context.request.put(`${origin}${storePath}`, { headers: { origin }, data: {
      ...store, ingredients: [...store.ingredients.map(item => ({ ...item, extra: item.extra ? { ...item.extra, enabled: false } : undefined })),
        { id: "pomodoro", name: "Pomodoro", stock: null, food: { contains: [], mayContain: [] } },
        { id: "bufala", name: "Bufala", stock: null, food: { contains: ["Latte"], mayContain: [] } },
        { id: "pesto", name: "Pesto", stock: null, food: { contains: [], mayContain: ["Frutta a guscio"] } },
        { id: "integrale-stock", name: "Impasto integrale", stock: null, food: { contains: ["Glutine"], mayContain: [] } }],
    } });
    expect(configured.ok(), await configured.text()).toBe(true);
    const component = (id: string, name: string): PizzaComponent => ({ id, name, description: "", priceCents: 0, available: true, ingredients: {} });
    const entry = { description: "", priceCents: 800, available: true, standardDoughId: "classico", standardBaseId: "", standardFormatId: "tonda",
      doughIds: ["classico", "integrale"], baseIds: [], formatIds: ["tonda"], toppingIds: ["pomodoro", "bufala", "pesto"], includedToppingIds: ["pomodoro", "bufala", "pesto"] };
    const drink: IndividualProduct = { id: "preparation-acqua", name: "Acqua", productType: "product", description: "", priceCents: 200, available: true,
      ingredients: {}, options: [], allergens: [] };
    const box: IndividualProduct = { ...drink, id: "preparation-box", name: "Box", productType: "box", meal: { steps: [], included: [{ productId: "preparation-pizza-box" }] } };
    const draft: MenuDraft = materializePizzaMenu({ id: "preparazione", name: "Menu", products: [drink, box],
      sections: [{ id: "pizze", name: "Pizze", productIds: ["preparation-pizza", "preparation-pizza-box"] }, { id: "altro", name: "Altro", productIds: ["preparation-acqua", "preparation-box"] }],
      pizzaCatalog: { inventoryMode: "dough-format", customEnabled: false, inventoryExtras: false,
        doughs: [{ ...component("classico", "Classico"), inventoryIngredientId: "dough" },
          { ...component("integrale", "Integrale"), inventoryIngredientId: "integrale-stock", priceCents: 100 }],
        bases: [], formats: [{ ...component("tonda", "Tonda"), doughQuantity: 1 }],
        toppings: ["pomodoro", "bufala", "pesto"].map((id, index) => ({ ...component(id, ["Pomodoro", "Bufala", "Pesto"][index]),
          category: "Ingredienti", ingredients: { [id]: 1 } })),
        formulas: [], tastes: [{ ...entry, id: "preparation-pizza", name: "Pizza" }, { ...entry, id: "preparation-pizza-box", name: "Pizza nella Box" }],
      } });
    const workspace = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
    const saved = await context.request.put(`${origin}${menuPath}/drafts`, { headers: { origin }, data: { revision: workspace.revision, draft } });
    expect(saved.ok(), await saved.text()).toBe(true);

    await page.goto(`${origin}/operazioni/magazzino`);
    const habitual = page.getByRole("group", { name: "Preparazione abituale Bufala" });
    await expect(habitual.getByRole("button", { name: "In cottura", exact: true })).toHaveAttribute("aria-pressed", "true");
    const inventorySave = page.waitForResponse(response => response.url().endsWith(`${storePath}/inventory`) && response.request().method() === "PUT");
    await habitual.getByRole("button", { name: "Post cottura", exact: true }).click();
    expect((await inventorySave).ok()).toBe(true);
    await page.reload();
    await expect(habitual.getByRole("button", { name: "Post cottura", exact: true })).toHaveAttribute("aria-pressed", "true");
    await habitual.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`magazzino-${width}.png`), fullPage: true });

    await page.goto(`${origin}/operazioni/menu`);
    await page.getByLabel("Menu da modificare").selectOption(draft.id);
    await page.getByRole("button", { name: "Modifica Pizza", exact: true }).click();
    const editor = page.getByRole("region", { name: "Modifica pizza" });
    const tomato = editor.getByRole("button", { name: "Preparazione di Pomodoro", exact: true });
    await tomato.getByText("Pomodoro", { exact: true }).click();
    const tomatoMenu = page.getByRole("menu", { name: "Preparazione di Pomodoro", exact: true });
    await expect(tomatoMenu.getByRole("menuitemradio", { name: "In cottura", exact: true })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
    await expect(tomato).toBeFocused();
    await editor.getByRole("button", { name: "Preparazione di Bufala", exact: true }).click({ button: "right" });
    await expect(page.getByRole("menu", { name: "Preparazione di Bufala", exact: true })
      .getByRole("menuitemradio", { name: "Post cottura", exact: true })).toHaveAttribute("aria-checked", "true");
    const bufalaSave = page.waitForResponse(response => response.url().endsWith(`${menuPath}/drafts`) && response.request().method() === "PUT");
    await page.getByRole("menuitemradio", { name: "Post cottura", exact: true }).click();
    expect((await bufalaSave).ok()).toBe(true);
    await editor.getByRole("button", { name: "Preparazione di Pesto", exact: true }).click();
    const pestoSave = page.waitForResponse(response => response.url().endsWith(`${menuPath}/drafts`) && response.request().method() === "PUT");
    await page.getByRole("menuitemradio", { name: "A parte", exact: true }).click();
    expect((await pestoSave).ok()).toBe(true);
    await editor.getByRole("button", { name: "Preparazione di Pesto", exact: true }).click();
    const preparationMenu = await page.getByRole("menu", { name: "Preparazione di Pesto", exact: true }).boundingBox();
    expect(preparationMenu).not.toBeNull();
    expect(preparationMenu!.x).toBeGreaterThanOrEqual(0);
    expect(preparationMenu!.x + preparationMenu!.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`ricetta-${width}.png`), fullPage: true });
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Chiudi scheda pizza", exact: true }).click();
    await page.getByRole("button", { name: "Pubblica menu", exact: true }).click();
    const publish = page.waitForResponse(response => response.url().endsWith(`${menuPath}/publish`) && response.request().method() === "POST");
    await page.getByRole("button", { name: "Conferma pubblicazione", exact: true }).click();
    expect((await publish).ok()).toBe(true);
    await page.reload();
    const preview = page.getByRole("region", { name: "Anteprima menu" });
    const pizza = preview.locator("article").filter({ has: page.locator("strong").getByText("Pizza", { exact: true }) });
    await expect(pizza.getByText(/Pomodoro.*Bufala \(post cottura\).*Pesto \(a parte\)/)).toBeVisible();
    await expect(pizza.getByText(/Contiene.*Latte/)).toBeHidden();
    await pizza.locator("summary").filter({ hasText: "Dettagli e scelte" }).click();
    await expect(pizza.getByText(/Contiene.*Latte/)).toBeVisible();
    await expect(pizza.getByText(/Frutta a guscio/)).toBeVisible();
    const recommend = page.waitForResponse(response => response.url().endsWith(`${menuPath}/published-suggestions`) && response.request().method() === "PATCH");
    await pizza.getByRole("combobox", { name: "Impasto consigliato", exact: true }).selectOption("integrale");
    expect((await recommend).ok()).toBe(true);
    await pizza.getByRole("button", { name: "Seleziona abbinamenti consigliati" }).click();
    const pairing = page.waitForResponse(response => response.url().endsWith(`${menuPath}/published-suggestions`) && response.request().method() === "PATCH");
    await pizza.getByRole("checkbox", { name: "Acqua", exact: true }).check();
    expect((await pairing).ok()).toBe(true);
    await page.reload();
    await pizza.locator("summary").filter({ hasText: "Dettagli e scelte" }).click();
    await expect(pizza.getByRole("combobox", { name: "Impasto consigliato", exact: true })).toHaveValue("integrale");
    await expect(pizza.getByRole("button", { name: "Rimuovi Acqua dagli abbinamenti" })).toBeVisible();
    const referenced = preview.locator("article").filter({ has: page.locator("strong").getByText("Pizza nella Box", { exact: true }) });
    await referenced.locator("summary").filter({ hasText: "Dettagli e scelte" }).click();
    await expect(referenced.getByRole("combobox", { name: "Impasto consigliato", exact: true })).toHaveCount(0);
    const boxPreview = preview.locator("article").filter({ has: page.locator("strong").getByText("Box", { exact: true }) });
    await expect(boxPreview.getByText(/Pomodoro.*Bufala/)).not.toContainText("Impasto");
    await page.getByRole("heading", { name: "Il tuo menu", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`pubblicato-${width}.png`), fullPage: true });
    const result = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
    expect(result.published.pizzaCatalog?.tastes.find(item => item.id === "preparation-pizza")).toMatchObject({
      ingredientPreparation: { bufala: "post_cooking", pesto: "separate" }, recommendedDoughId: "integrale", pairingProductIds: ["preparation-acqua"],
      standardDoughId: "classico",
    });
    expect(errors).toEqual([]);
  });
}
