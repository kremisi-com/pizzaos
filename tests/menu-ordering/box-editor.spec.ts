import { expect, test } from "@playwright/test";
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
      sections: [{ id: "box-section", name: "Box", productIds: [] }], products: [] };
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
    await admin.getByRole("button", { name: "Seleziona ingredienti per Sempre incluso nella box" }).click();
    await admin.getByRole("checkbox", { name: "Apribottiglie Box", exact: true }).check();
    await admin.getByRole("searchbox").press("Escape");
    await expect(admin.getByRole("button", { name: "Seleziona ingredienti per Sempre incluso nella box" })).toBeFocused();
    await admin.getByRole("button", { name: "Aggiungi gruppo di scelte", exact: true }).click();
    const choices = admin.getByRole("region", { name: "Scelte del cliente" });
    await choices.getByLabel("Nome gruppo", { exact: true }).fill("Birre");
    await choices.getByLabel("Nome gruppo", { exact: true }).blur();
    await choices.getByRole("combobox", { name: "Quantità richieste", exact: true }).selectOption({ label: "Quantità esatta" });
    await choices.getByRole("spinbutton", { name: "Quantità esatta", exact: true }).fill("3");
    await choices.getByRole("spinbutton", { name: "Quantità esatta", exact: true }).blur();
    await choices.getByRole("checkbox", { name: "Consenti più unità della stessa scelta" }).check();
    for (const option of [{ id: "box-lager", name: "Chiara browser", supplement: "1" }, { id: "box-amber", name: "Ambrata browser", supplement: "0" }]) {
      await choices.getByRole("button", { name: "Aggiungi dal Magazzino", exact: true }).click();
      const alternative = choices.getByRole("group", { name: "Nuova alternativa", exact: true });
      await alternative.getByRole("combobox", { name: "Voce del Magazzino", exact: true }).selectOption(option.id);
      await alternative.getByLabel("Nome scelta", { exact: true }).fill(option.name);
      await alternative.getByLabel("Supplemento in euro", { exact: true }).fill(option.supplement);
      await alternative.getByRole("button", { name: "Conferma alternativa", exact: true }).click();
    }
    await expect(admin.getByRole("status").filter({ hasText: "Bozza salvata" })).toBeVisible();
    const saved = await (await operator.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
    const box = saved.drafts.find(draft => draft.id === candidate.id)!.products[0];
    expect(box.ingredients).toEqual({ "box-opener": 1 });
    expect(box.groups![0]).toMatchObject({ min: 3, max: 3, allowRepeat: true });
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
    await page.goto(`${clientOrigin}/ordina`);
    await expect(page.getByRole("button", { name: "Aggiungi Box birre browser", exact: true })).toHaveCount(0);
    await admin.getByRole("button", { name: "Pubblica menu", exact: true }).click();
    const publishing = admin.waitForResponse(response => response.url().endsWith(`${menuPath}/publish`) && response.request().method() === "POST");
    await admin.getByRole("button", { name: "Conferma pubblicazione", exact: true }).click();
    expect((await publishing).ok()).toBe(true);
    await page.reload();
    await page.getByRole("button", { name: "Aggiungi Box birre browser", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Box birre browser", exact: true });
    await dialog.getByRole("button", { name: "Aggiungi Chiara browser", exact: true }).click();
    await dialog.getByRole("button", { name: "Aggiungi Chiara browser", exact: true }).click();
    await dialog.getByRole("button", { name: "Aggiungi Ambrata browser", exact: true }).click();
    await expect(dialog).toContainText("18,50");
    await dialog.getByRole("button", { name: "Aggiungi", exact: true }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const quoting = page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
    const quoted = await quoting;
    expect(quoted.ok(), await quoted.text()).toBe(true);
    const quote = await quoted.json() as IndividualQuote;
    expect(quote.lines.find(line => line.productId === box.id)?.unitCents).toBe(1850);
  } finally {
    await operator.close();
  }
});
