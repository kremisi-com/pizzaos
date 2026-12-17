import { expect, test } from "./fixture";
import { materializePizzaMenu, type IndividualQuote, type IndividualProduct, type IndividualStore, type MenuDraft, type MenuWorkspace, type PizzaComponent } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("schede coerenti, abbinamenti interni e personalizzazione delle fasi secondo il tipo", async ({ browser, page, context }, testInfo) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma`;
  const headers = { origin: adminOrigin };
  try {
    const store = await (await operator.request.get(path)).json() as IndividualStore;
    store.ingredients.push({ id: "detail-cheese", name: "Formaggio", stock: 100,
      food: { contains: ["Latte"], mayContain: ["Glutine", "Uova", "Sesamo", "Arachidi", "Soia", "Crostacei"] } });
    for (let index = 0; index < 28; index++) store.ingredients.push({ id: `detail-extra-${index}`,
      name: `Extra ${index}`, stock: 100, extra: { enabled: true, priceCents: 100, dose: 1 } });
    expect((await operator.request.put(path, { headers, data: store })).ok()).toBe(true);
    const drink: IndividualProduct = { id: "detail-drink", name: "Bibita", description: "Fresca", productType: "product",
      priceCents: 200, available: true, ingredients: { "detail-cheese": 1 }, allergens: [], options: [] };
    const sandwich: IndividualProduct = { ...drink, id: "detail-sandwich", name: "Panino", productType: "sandwich",
      priceCents: 900, pairingProductIds: [drink.id] };
    const component = (id: string, name: string): PizzaComponent => ({ id, name, description: "", priceCents: 0, available: true, ingredients: {} });
    const draft: MenuDraft = materializePizzaMenu({ id: "detail-consistency", name: "Menu", products: [drink, sandwich,
      { ...drink, id: "detail-meal", name: "Menu completo", productType: "meal", ingredients: {}, priceCents: 1200, pairingProductIds: [drink.id],
        meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: "detail-pizza", priceCents: 0 }] },
          { id: "bibita", name: "Bibita", alternatives: [{ productId: drink.id, priceCents: 0 }] }] } }
    ], sections: [{ id: "proposte", name: "Proposte", productIds: ["detail-pizza", sandwich.id, drink.id, "detail-meal", "detail-custom"] }],
      pizzaCatalog: { doughs: [{ ...component("classico", "Classico"), ingredients: { dough: 1 } }],
        bases: [component("rossa", "Rossa")], formats: [component("tonda", "Tonda")], toppings: [],
        formulas: [{ id: "detail-custom", name: "Pizza Basic", description: "", priceCents: 1000, available: true,
          standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda", doughIds: ["classico"],
          baseIds: ["rossa"], formatIds: ["tonda"], toppingIds: [], extraOffer: { quota: 3, percent: 50 } }],
        tastes: [{ id: "detail-pizza", name: "Pizza", description: "", priceCents: 800, available: true,
          standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda", doughIds: ["classico"],
          baseIds: ["rossa"], formatIds: ["tonda"], toppingIds: [], includedToppingIds: [], pairingProductIds: [drink.id],
          customizations: { options: [{ id: "variant", name: "Mozzarella senza lattosio", priceCents: 130, ingredients: {} }],
            groups: [{ id: "variants", name: "Varianti", kind: "selection", min: 0, max: 1, allowRepeat: false, optionIds: ["variant"] }] } }] }
    });
    const workspace = await (await operator.request.get(`${path}/menu-admin`)).json() as MenuWorkspace;
    const saved = await operator.request.put(`${path}/menu-admin/drafts`, { headers, data: { revision: workspace.revision, draft } });
    expect(saved.ok(), await saved.text()).toBe(true);
    const published = await operator.request.post(`${path}/menu-admin/publish`, { headers,
      data: { revision: (await saved.json() as MenuWorkspace).revision, draftId: draft.id } });
    expect(published.ok(), await published.text()).toBe(true);
    const current = await (await operator.request.get(path)).json() as IndividualStore;
    current.ingredients.find(item => item.id === "detail-cheese")!.extra = { enabled: true, priceCents: 100, dose: 1 };
    expect((await operator.request.put(path, { headers, data: current })).ok()).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const bar = page.getByRole("navigation", { name: "Scorri le categorie" });
      await expect(bar.getByRole("link")).toHaveText(["Pizza custom", "Proposte"]);
      await bar.getByRole("link", { name: "Pizza custom" }).click();
      const basic = page.getByRole("button", { name: "Aggiungi Pizza Basic", exact: true });
      await expect(basic).toHaveCount(1);
      await expect(basic.locator("xpath=ancestor::section[1]/h3")).toHaveText("Pizza custom");
      await expect(basic).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath(`pizza-custom-${width}.png`) });
    }
    await page.getByRole("button", { name: "Aggiungi Pizza Basic", exact: true }).click();
    const custom = page.getByRole("dialog", { name: "Pizza Basic" });
    await custom.getByRole("button", { name: /^Extra/ }).and(custom.locator("[aria-expanded=false]")).click();
    await custom.getByRole("button", { name: "Extra 0 escluso", exact: true }).click();
    await custom.getByRole("button", { name: /Aggiungi al carrello/ }).click();
    await expect(custom).toHaveCount(0);
    await expect(page.getByText("Abbinamenti consigliati", { exact: true })).toHaveCount(0);
    for (const name of ["Panino", "Pizza"]) {
      await page.getByRole("button", { name: `Aggiungi ${name}`, exact: true }).click();
      const dialog = page.getByRole("dialog", { name, exact: true });
      const extras = dialog.getByRole("button", { name: /^Extra/ }).and(dialog.locator("[aria-expanded]"));
      await dialog.getByRole("button", { name: /^Ingredienti/ }).click();
      await expect(dialog.getByRole("button", { name: / extra$/ })).toHaveCount(0);
      await expect(extras).toHaveAttribute("aria-expanded", "false");
      await extras.click();
      const extraPanel = dialog.locator(`[id="${await extras.getAttribute("aria-controls")}"]`);
      const lastExtra = extraPanel.getByRole("button", { name: "Extra 27 escluso", exact: true });
      await lastExtra.scrollIntoViewIfNeeded();
      const panelBounds = await extraPanel.boundingBox();
      const lastBounds = await lastExtra.boundingBox();
      expect(lastBounds!.y + lastBounds!.height).toBeLessThanOrEqual(panelBounds!.y + panelBounds!.height);
      await lastExtra.click();
      await expect(extraPanel.getByRole("button", { name: "Extra 27 incluso", exact: true })).toBeVisible();
      await extraPanel.getByRole("button", { name: "Formaggio escluso", exact: true }).click();
      await expect(extraPanel.getByRole("button", { name: "Formaggio incluso", exact: true })).toHaveAttribute("aria-pressed", "true");
      const pairing = dialog.getByRole("region", { name: "Abbinamenti consigliati" });
      const headings = await dialog.locator("h2").allTextContents();
      expect(headings.indexOf("Abbinamenti consigliati")).toBeGreaterThan(headings.indexOf("Extra"));
      expect(headings.indexOf("Abbinamenti consigliati")).toBeLessThan(headings.indexOf("Note per la cucina"));
      if (name === "Pizza") {
        const variant = dialog.getByRole("checkbox", { name: "Mozzarella senza lattosio" });
        const control = variant.locator("..");
        await control.click();
        await expect(variant).toBeChecked();
        await expect(control).toHaveText("Selezionato");
        const bounds = await control.boundingBox();
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
        await dialog.locator("[class*='scrollContent']").screenshot({ path: testInfo.outputPath("pizza-varianti.png") });
      }
      const notes = dialog.getByLabel("Messaggio opzionale");
      await notes.fill("Da dividere");
      await expect(page.locator("body")).toHaveCSS("position", "fixed");
      await page.setViewportSize({ width: 390, height: 420 });
      await expect(dialog).toHaveCSS("height", "420px");
      const cta = dialog.getByRole("button", { name: /Aggiungi al carrello/ });
      const ctaBounds = await cta.boundingBox();
      expect(ctaBounds!.y + ctaBounds!.height).toBeLessThanOrEqual(420);
      await notes.scrollIntoViewIfNeeded();
      const notesBounds = await notes.boundingBox();
      expect(notesBounds!.y + notesBounds!.height).toBeLessThanOrEqual(ctaBounds!.y);
      await page.setViewportSize({ width: 390, height: 844 });
      const allergens = dialog.getByRole("button", { name: "Allergeni", exact: true });
      await allergens.scrollIntoViewIfNeeded();
      const iconRow = dialog.getByRole("group", { name: "Allergeni della composizione" });
      const positions = await iconRow.getByRole("button").evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
      expect(positions).toHaveLength(7);
      expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(1);
      const linkBounds = await allergens.boundingBox();
      const firstSectionBounds = await dialog.getByRole("button", { name: /^(Impasto|Base|Formato|Ingredienti)/ }).first().boundingBox();
      expect(firstSectionBounds!.y - (linkBounds!.y + linkBounds!.height)).toBeLessThan(40);
      await dialog.evaluate(element => { element.scrollTop = 0; });
      await dialog.screenshot({ path: testInfo.outputPath(`${name.toLowerCase()}-icone-allergeni.png`) });
      await allergens.click();
      const allergenPage = page.getByRole("dialog", { name: "Allergeni", exact: true });
      await expect(allergenPage).toBeVisible();
      await expect(allergenPage).toHaveCSS("height", "844px");
      await expect(allergenPage.getByRole("heading", { name: "Latte", exact: true })).toBeVisible();
      await expect(allergenPage.getByText("Contiene", { exact: true }).first()).toBeVisible();
      await expect(allergenPage.getByText("Può contenere", { exact: true })).toHaveCount(6);
      await expect(allergenPage.getByRole("listitem")).toHaveCount(7);
      const rows = await allergenPage.getByRole("listitem").evaluateAll(items => items.map(item => {
        const bounds = item.getBoundingClientRect();
        return { x: bounds.x, y: bounds.y, bottom: bounds.bottom, right: bounds.right };
      }));
      for (let index = 1; index < rows.length; index++) {
        expect(rows[index].x).toBe(rows[0].x);
        expect(rows[index].y).toBeGreaterThanOrEqual(rows[index - 1].bottom);
        expect(rows[index].right).toBeLessThanOrEqual(390);
      }
      await allergenPage.screenshot({ path: testInfo.outputPath(`${name.toLowerCase()}-allergeni.png`) });
      await allergenPage.getByRole("button", { name: "Indietro" }).click();
      await expect(allergenPage).toHaveCount(0);
      await expect(allergens).toBeFocused();
      await expect(notes).toHaveValue("Da dividere");
      await expect(extraPanel.getByRole("button", { name: "Formaggio incluso", exact: true })).toHaveAttribute("aria-pressed", "true");
      await allergens.click();
      await page.keyboard.press("Escape");
      await expect(allergenPage).toHaveCount(0);
      await expect(dialog).toBeVisible();
      await pairing.getByRole("button", { name: "Aggiungi Bibita al carrello" }).click();
      const confirmation = pairing.getByRole("status");
      await expect(confirmation).toHaveText("Bibita aggiunto al carrello");
      await expect(confirmation).toHaveCSS("font-weight", "700");
      await expect(confirmation).toHaveCSS("margin-bottom", "0px");
      await expect(confirmation.locator("svg")).toHaveAttribute("aria-hidden", "true");
      await expect(confirmation.locator("svg")).toHaveCSS("color", "rgb(21, 128, 61)");
      await expect(pairing).toHaveCSS("padding-bottom", "16px");
      await expect(notes).toHaveValue("Da dividere");
      await pairing.scrollIntoViewIfNeeded();
      await dialog.screenshot({ path: testInfo.outputPath(`${name.toLowerCase()}-abbinamenti.png`) });
      await dialog.getByRole("button", { name: "Chiudi personalizzazione" }).click();
      await expect(page.locator("body")).not.toHaveCSS("position", "fixed");
      await expect(page.getByText("Abbinamenti consigliati", { exact: true })).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Aggiungi Menu completo", exact: true }).click();
    const meal = page.getByRole("dialog", { name: "Menu completo", exact: true });
    const main = meal.getByRole("button", { name: /^Portata/ });
    const beverage = meal.getByRole("button", { name: /^Bibita / });
    const add = meal.getByRole("button", { name: /[0-9].*Aggiungi al carrello/ });
    await expect(meal).toHaveCSS("height", "844px");
    await expect(add).toBeDisabled();
    await expect(main).toHaveAttribute("aria-expanded", "true");
    const pizzaChoice = meal.getByRole("radio", { name: /^Pizza/ });
    await expect(pizzaChoice).not.toHaveAccessibleName(/Incluso/i);
    await meal.getByRole("radiogroup", { name: "Portata" }).getByText("Pizza", { exact: true }).click();
    const pizzaDetail = page.getByRole("dialog", { name: "Pizza", exact: true });
    await expect(pizzaDetail).toHaveCount(0);
    await meal.getByRole("button", { name: /personalizza scelta.*Portata/i }).click();
    await expect(pizzaDetail).toBeVisible();
    await expect(pizzaDetail).toHaveCSS("height", "844px");
    for (const name of ["Impasto", "Formato", "Extra", "Abbinamenti consigliati", "Quantità"]) {
      await expect(pizzaDetail.getByRole("heading", { name, exact: true })).toHaveCount(0);
    }
    for (const included of await pizzaDetail.getByText("Incluso", { exact: true }).all()) {
      expect(await included.evaluate(element => element.closest("button")?.hasAttribute("aria-pressed"))).toBe(true);
    }
    await pizzaDetail.getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ }).fill("Da scartare");
    await page.keyboard.press("Escape");
    await expect(pizzaDetail).toHaveCount(0);
    await expect(meal).toBeVisible();
    await expect(main).toHaveAttribute("aria-expanded", "false");
    await expect(beverage).toHaveAttribute("aria-expanded", "true");
    await expect(add).toBeDisabled();
    await meal.getByRole("button", { name: /personalizza scelta.*Portata/i }).click();
    await expect(pizzaDetail.getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ })).toHaveValue("");
    await pizzaDetail.getByRole("button", { name: /Aggiungi al menu/i }).click();
    await expect(pizzaDetail).toHaveCount(0);
    await expect(main).toHaveAttribute("aria-expanded", "false");
    await expect(main).toHaveAccessibleName(/Pizza/);
    await expect(meal.getByText("Pizza", { exact: true }).first()).toBeVisible();
    await expect(meal.getByRole("button", { name: /Personalizza Scelta.*Portata/i })).toBeVisible();
    await expect(beverage).toHaveAttribute("aria-expanded", "true");
    await expect(add).toBeDisabled();
    await meal.getByRole("radiogroup", { name: "Bibita" }).getByText("Bibita", { exact: true }).click();
    const drinkDetail = page.getByRole("dialog", { name: "Bibita", exact: true });
    await expect(drinkDetail).toHaveCount(0);
    await expect(beverage).toHaveAttribute("aria-expanded", "false");
    await expect(beverage).toBeFocused();
    await expect(beverage).toHaveAccessibleName("Bibita Bibita");
    await beverage.click();
    await expect(meal.getByRole("radio", { name: /^Bibita/ })).toBeChecked();
    await beverage.click();
    await expect(add).toBeEnabled();
    await meal.getByRole("button", { name: /personalizza scelta.*Bibita/i }).click();
    await expect(drinkDetail).toHaveCSS("height", "844px");
    await expect(drinkDetail.getByRole("button", { name: /incluso|escluso/ })).toHaveCount(0);
    const drinkNotes = drinkDetail.getByRole("textbox", { name: /Note per la cucina|Messaggio opzionale/ });
    await page.setViewportSize({ width: 390, height: 420 });
    const childScroll = drinkDetail.locator("[class*='scrollContent']");
    await childScroll.evaluate(element => { element.scrollTop = 0; });
    await page.mouse.move(195, 160);
    await page.mouse.wheel(0, 3000);
    await expect.poll(() => childScroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await expect(drinkNotes).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await drinkNotes.fill("Fredda");
    await drinkNotes.scrollIntoViewIfNeeded();
    const childCta = drinkDetail.getByRole("button", { name: /Aggiungi al menu/i });
    await expect(childCta).toBeInViewport();
    const fieldBox = await drinkNotes.boundingBox(); const ctaBox = await childCta.boundingBox();
    expect(fieldBox).not.toBeNull(); expect(ctaBox).not.toBeNull();
    expect(fieldBox!.y + fieldBox!.height).toBeLessThanOrEqual(ctaBox!.y);
    await drinkDetail.screenshot({ path: testInfo.outputPath("menu-scelta-mobile.png"), animations: "disabled" });
    await childCta.click();
    await expect(drinkDetail).toHaveCount(0);
    await expect(add).toBeEnabled();
    await meal.getByRole("button", { name: /personalizza scelta.*Bibita/i }).click();
    await expect(drinkNotes).toHaveValue("Fredda");
    await drinkNotes.fill("Da scartare");
    await drinkDetail.getByRole("button", { name: /Chiudi/ }).click();
    await meal.getByRole("button", { name: /Personalizza Scelta.*Bibita/i }).click();
    await expect(drinkNotes).toHaveValue("Fredda");
    await drinkDetail.getByRole("button", { name: /Aggiungi al menu/i }).click();
    const finalNotes = meal.getByLabel("Messaggio opzionale");
    const mealScroll = meal.locator("[class*='scrollContent']");
    await mealScroll.evaluate(element => { element.scrollTop = 0; });
    await page.mouse.move(195, 300);
    await page.mouse.wheel(0, 5000);
    await expect.poll(() => mealScroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await expect(finalNotes).toBeInViewport();
    const notesBounds = await finalNotes.boundingBox();
    const addBounds = await add.boundingBox();
    expect(notesBounds!.y + notesBounds!.height).toBeLessThanOrEqual(addBounds!.y);
    await finalNotes.fill("Da dividere");
    const pairings = meal.getByRole("region", { name: "Abbinamenti consigliati" });
    const headings = await meal.locator("h2").allTextContents();
    expect(headings.indexOf("Abbinamenti consigliati")).toBeGreaterThan(headings.indexOf("Bibita"));
    expect(headings.indexOf("Abbinamenti consigliati")).toBeLessThan(headings.indexOf("Note per la cucina"));
    await expect(pairings.getByRole("button")).toHaveCount(1);
    await pairings.getByRole("button", { name: "Aggiungi Bibita al carrello" }).click();
    await expect(finalNotes).toHaveValue("Da dividere");
    await expect(beverage).toHaveAccessibleName(/Bibita/);
    await expect(meal.getByRole("button", { name: "Scelta Successiva" })).toHaveCount(0);
    await pairings.scrollIntoViewIfNeeded();
    await meal.screenshot({ path: testInfo.outputPath("menu-completo-mobile.png"), animations: "disabled" });
    await add.click();
    await expect(meal).toHaveCount(0);
    await page.getByRole("link", { name: /^Carrello/ }).click();
    const quoting = page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST");
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const quoted = await quoting;
    expect(quoted.ok(), await quoted.text()).toBe(true);
    const quote = await quoted.json() as IndividualQuote;
    expect(quote.lines.find(line => line.productId === "detail-custom")?.unitCents).toBe(1050);
    expect(quote.lines.find(line => line.productId === "detail-meal")).toMatchObject({ unitCents: 1200,
      composition: { mealSteps: [ { stepId: "portata", productId: "detail-pizza", removedIngredientIds: [] },
        { stepId: "bibita", productId: "detail-drink", notes: "Fredda", removedIngredientIds: [] } ] } });
    const request = quoted.request().postDataJSON() as { cart: { lines: { productId: string; notes: string }[] } };
    expect(request.cart.lines.find(line => line.productId === "detail-meal")?.notes).toBe("Da dividere");
    expect(request.cart.lines.filter(line => line.productId === "detail-meal")).toHaveLength(1);
    expect(request.cart.lines.some(line => line.productId === "detail-pizza")).toBe(false);
  } finally { await operator.close(); }
});
