import { expect, test } from "./fixture";
import type { IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

test("crea e pubblica una Box con tre birre ripetibili e verifica il preventivo cliente", async ({ browser, page, context }, testInfo) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  try {
    const storeResponse = await operator.request.get(`${adminOrigin}/api/pilot/v1/pilot/stores/roma`);
    expect(storeResponse.ok()).toBe(true);
    const store = await storeResponse.json() as IndividualStore;
    const configured = await operator.request.put(`${adminOrigin}/api/pilot/v1/pilot/stores/roma`, {
      headers: { origin: adminOrigin }, data: { ...store, ingredients: [
        ...store.ingredients,
        { id: "box-opener", name: "Apribottiglie Box", stock: 100, food: { contains: [], mayContain: [] } },
        { id: "box-lager", name: "Birra chiara Box", stock: 100, food: { contains: [], mayContain: [] } },
        { id: "box-amber", name: "Birra ambrata Box", stock: 100, food: { contains: [], mayContain: [] } }
      ] }
    });
    expect(configured.ok(), await configured.text()).toBe(true);
    const before = await (await operator.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
    const candidate: MenuDraft = { id: "box-editor-browser", name: "Menu Box browser",
      sections: [{ id: "box-section", name: "Box", productIds: ["box-opener-product", "box-lager-product", "box-amber-product"] }],
      products: [
        { id: "box-opener-product", name: "Apribottiglie Box", description: "", priceCents: 100, productType: "product", available: true, ingredients: { "box-opener": 1 }, allergens: [], options: [] },
        { id: "box-lager-product", name: "Chiara browser", description: "", priceCents: 900, productType: "product", available: true, ingredients: { "box-lager": 1 }, allergens: [], options: [] },
        { id: "box-amber-product", name: "Ambrata browser", description: "", priceCents: 800, productType: "product", available: true, ingredients: { "box-amber": 1 }, allergens: [], options: [] }
      ] };
    const seeded = await operator.request.put(`${adminOrigin}${menuPath}/drafts`, {
      headers: { origin: adminOrigin }, data: { revision: before.revision, draft: candidate }
    });
    expect(seeded.ok(), await seeded.text()).toBe(true);
    const admin = await operator.newPage();
    await admin.setViewportSize({ width: 1440, height: 1000 });
    await admin.goto(`${adminOrigin}/operazioni/menu`);
    await admin.getByRole("combobox", { name: "Menu da modificare", exact: true }).selectOption(candidate.id);
    await admin.getByRole("combobox", { name: "Aggiungi prodotto", exact: true }).first().selectOption("box");
    await admin.getByLabel("Nome prodotto", { exact: true }).fill("Box birre browser");
    await admin.getByLabel("Nome prodotto", { exact: true }).blur();
    await admin.getByLabel("Prezzo base in euro", { exact: true }).fill("16.50");
    await admin.getByLabel("Prezzo base in euro", { exact: true }).blur();
    await admin.getByRole("button", { name: "Seleziona prodotti per Sempre incluso nella box" }).click();
    await admin.getByRole("checkbox", { name: "Apribottiglie Box", exact: true }).check();
    await admin.getByRole("searchbox").press("Escape");
    await expect(admin.getByRole("button", { name: "Seleziona prodotti per Sempre incluso nella box" })).toBeFocused();
    await admin.getByRole("button", { name: "Aggiungi gruppo di scelte", exact: true }).click();
    const choices = admin.getByRole("region", { name: "Scelte del cliente" });
    await choices.getByLabel("Nome gruppo", { exact: true }).fill("Birre");
    await choices.getByLabel("Nome gruppo", { exact: true }).blur();
    await choices.getByRole("combobox", { name: "Quantità richieste", exact: true }).selectOption({ label: "Quantità esatta" });
    await choices.getByRole("spinbutton", { name: "Quantità esatta", exact: true }).fill("3");
    await choices.getByRole("spinbutton", { name: "Quantità esatta", exact: true }).blur();
    await choices.getByRole("checkbox", { name: "Consenti più unità della stessa scelta" }).check();
    for (const option of [{ name: "Chiara browser", supplement: "1" }, { name: "Ambrata browser", supplement: "0" }]) {
      await choices.getByRole("searchbox", { name: "Cerca prodotti", exact: true }).fill(option.name);
      await choices.getByRole("checkbox", { name: option.name, exact: true }).check();
      await choices.getByLabel(`Variazione ${option.name} in euro`, { exact: true }).fill(option.supplement);
      await choices.getByLabel(`Variazione ${option.name} in euro`, { exact: true }).blur();
    }
    await expect(admin.getByRole("status").filter({ hasText: /^Bozza salvata$/ })).toBeVisible();
    const saved = await (await operator.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
    const box = saved.drafts.find(draft => draft.id === candidate.id)!.products.find(product => product.productType === "box")!;
    expect(box.ingredients).toEqual({});
    expect(box.meal!.included).toEqual([{ productId: "box-opener-product" }]);
    expect(box.meal!.steps[0]).toMatchObject({ min: 3, max: 3, allowRepeat: true });
    expect(saved.published).toEqual(before.published);
    await admin.reload();
    await admin.getByRole("combobox", { name: "Menu da modificare", exact: true }).selectOption(candidate.id);
    await admin.getByRole("button", { name: "Modifica Box birre browser", exact: true }).click();
    await expect(admin.getByRole("region", { name: "Riepilogo box" })).toContainText("16,50");
    const groupSummary = admin.getByRole("region", { name: "Scelte del cliente" }).locator("summary").filter({ hasText: "Birre" }).first();
    await groupSummary.focus();
    await groupSummary.press("Enter");
    await groupSummary.press("Tab");
    await expect(choices.getByLabel("Nome gruppo", { exact: true })).toBeFocused();
    for (const width of [1440, 390]) {
      await admin.setViewportSize({ width, height: 900 });
      const summary = admin.getByRole("region", { name: "Riepilogo box" });
      await summary.scrollIntoViewIfNeeded();
      await expect(summary).toBeVisible();
      expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await admin.screenshot({ path: testInfo.outputPath(`box-editor-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    await expect(page.getByRole("button", { name: "Aggiungi Box birre browser", exact: true })).toHaveCount(0);
    await admin.getByRole("button", { name: "Pubblica menu", exact: true }).click();
    const publishing = admin.waitForResponse(response => response.url().endsWith(`${menuPath}/publish`) && response.request().method() === "POST");
    await admin.getByRole("button", { name: "Conferma pubblicazione", exact: true }).click();
    expect((await publishing).ok()).toBe(true);
    await page.reload();
    await page.getByRole("button", { name: "Aggiungi Box birre browser", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Box birre browser", exact: true });
    await dialog.getByRole("button", { name: "Aumenta Chiara browser", exact: true }).click();
    await dialog.getByRole("button", { name: "Aumenta Chiara browser", exact: true }).click();
    await dialog.getByRole("button", { name: "Aumenta Ambrata browser", exact: true }).click();
    await expect(dialog).toContainText("18,50");
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expect(dialog.getByRole("button", { name: /Aggiungi al carrello/ })).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`box-client-${width}.png`) });
    }
    await dialog.getByRole("button", { name: /Aggiungi al carrello/ }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    const cartRow = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Box birre browser", exact: true }) });
    await expect(cartRow).toContainText("2 × Chiara browser (+2,00");
    await expect(cartRow).toContainText("Ambrata browser");
    await expect(cartRow).toContainText("Apribottiglie Box");
    await expect(cartRow).not.toContainText("Birre:");
    await expect(cartRow).not.toContainText("Sempre incluso nella box:");
    await expect(cartRow.getByText("Chiara browser", { exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("box-cart-compact.png"), fullPage: true });
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const quoting = page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
    const quoted = await quoting;
    expect(quoted.ok(), await quoted.text()).toBe(true);
    const quote = await quoted.json() as IndividualQuote;
    expect(quote.lines.find(line => line.productId === box.id)?.unitCents).toBe(1850);
    const summary = page.getByRole("region", { name: "Riepilogo da confermare", exact: true });
    await expect(summary).toContainText("1 × Box birre browser");
    await expect(summary).toContainText("2 × Chiara browser (+2,00");
    await expect(summary).toContainText("Ambrata browser");
    await expect(summary).toContainText("Apribottiglie Box");
    await expect(summary).not.toContainText("Birre:");
    await expect(summary).not.toContainText("Sempre incluso nella box:");
    await expect(summary.getByText("Chiara browser", { exact: true })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath("box-checkout-compact.png"), fullPage: true });
  } finally {
    await operator.close();
  }
});
