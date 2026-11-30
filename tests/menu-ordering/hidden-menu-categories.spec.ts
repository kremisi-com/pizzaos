import { expect, test } from "@playwright/test";
import type { IndividualCart, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const storePath = "/api/pilot/v1/pilot/stores/roma";
const menuPath = `${storePath}/menu-admin`;

test("nasconde la categoria con lo switch e usa il componente soltanto nella Box", async ({ browser, page, context }, testInfo) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  try {
    const original = await (await operator.request.get(`${adminOrigin}${storePath}`)).json() as IndividualStore;
    const configured = await operator.request.put(`${adminOrigin}${storePath}`, {
      headers: { origin: adminOrigin }, data: { ...original, ingredients: [...original.ingredients,
        { id: "mini-suppli", name: "Mini supplì", stock: 100, food: { contains: ["Glutine"], mayContain: [] } }
      ] }
    });
    expect(configured.ok(), await configured.text()).toBe(true);
    const draft: MenuDraft = { id: "hidden-categories-browser", name: "Menu categorie browser", sections: [
      { id: "proposte", name: "Proposte", productIds: ["box-suppli"] },
      { id: "componenti", name: "Componenti", description: "Prodotti per composizioni", productIds: ["suppli"] }
    ], products: [
      { id: "suppli", productType: "product", name: "Mini supplì", description: "", priceCents: 150,
        available: true, ingredients: { "mini-suppli": 1 }, allergens: [], options: [] },
      { id: "box-suppli", productType: "box", name: "Box supplì", description: "", priceCents: 600,
        available: true, ingredients: {}, allergens: [], options: [], meal: { steps: [
          { id: "fritti", name: "Fritti", min: 3, max: 3, allowRepeat: true, alternatives: [{ productId: "suppli", priceCents: 0 }] }
        ] } }
    ] };
    let workspace = await (await operator.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
    const saved = await operator.request.put(`${adminOrigin}${menuPath}/drafts`, {
      headers: { origin: adminOrigin }, data: { revision: workspace.revision, draft }
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    workspace = await saved.json() as MenuWorkspace;
    const published = await operator.request.post(`${adminOrigin}${menuPath}/publish`, {
      headers: { origin: adminOrigin }, data: { revision: workspace.revision, draftId: draft.id }
    });
    expect(published.ok(), await published.text()).toBe(true);
    const admin = await operator.newPage();
    await admin.setViewportSize({ width: 1440, height: 1000 });
    await admin.goto(`${adminOrigin}/operazioni/menu`);
    // The previous published version returns to drafts; create an editable copy.
    workspace = await (await operator.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
    const editing: MenuDraft = { ...draft, id: "hidden-categories-edit" };
    const copied = await operator.request.put(`${adminOrigin}${menuPath}/drafts`, {
      headers: { origin: adminOrigin }, data: { revision: workspace.revision, draft: editing }
    });
    expect(copied.ok(), await copied.text()).toBe(true);
    await admin.reload();
    await admin.getByLabel("Menu da modificare").selectOption(editing.id);
    await admin.getByRole("button", { name: "Componenti", exact: true }).click();
    const toggle = admin.getByRole("switch", { name: "Nascondi categoria Componenti", exact: true });
    await expect(toggle).not.toBeChecked();
    const renameBounds = await admin.getByRole("button", { name: "Modifica nome", exact: true }).boundingBox();
    const toggleBounds = await toggle.boundingBox();
    expect(renameBounds && toggleBounds && toggleBounds.x > renameBounds.x).toBeTruthy();
    await toggle.focus();
    await toggle.press("Space");
    await expect(toggle).toBeChecked();
    await expect.poll(async () => {
      const current = await (await operator.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
      return current.drafts.find(item => item.id === editing.id)?.sections.find(item => item.id === "componenti")?.hidden;
    }).toBe(true);
    let publicStore = await (await context.request.get(`${clientOrigin}${storePath}`)).json() as IndividualStore;
    expect(publicStore.products.find(item => item.id === "suppli")?.standaloneAvailable).not.toBe(false);
    for (const width of [1440, 390]) {
      await admin.setViewportSize({ width, height: 900 });
      await toggle.scrollIntoViewIfNeeded();
      await expect(toggle).toBeVisible();
      expect(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await admin.screenshot({ path: testInfo.outputPath(`visibility-switch-${width}.png`) });
    }
    await admin.getByRole("button", { name: "Pubblica menu", exact: true }).click();
    const publishing = admin.waitForResponse(response => response.url().endsWith(`${menuPath}/publish`) && response.request().method() === "POST");
    await admin.getByRole("button", { name: "Conferma pubblicazione", exact: true }).click();
    expect((await publishing).ok()).toBe(true);
    publicStore = await (await context.request.get(`${clientOrigin}${storePath}`)).json() as IndividualStore;
    expect(publicStore.menu?.sections.map(item => item.id)).toEqual(["proposte"]);
    expect(publicStore.products.find(item => item.id === "suppli")).toMatchObject({ available: true, standaloneAvailable: false });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    await expect(page.getByRole("button", { name: "Aggiungi Mini supplì", exact: true })).toHaveCount(0);
    await expect(page.getByText("Componenti", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Aggiungi Box supplì", exact: true }).click();
    const box = page.getByRole("dialog", { name: "Box supplì", exact: true });
    for (let count = 0; count < 3; count++) await box.getByRole("button", { name: "Aumenta Mini supplì", exact: true }).click();
    await expect(box.getByRole("button", { name: /Aggiungi al carrello/ })).toBeEnabled();
    await box.getByRole("button", { name: /Aggiungi al carrello/ }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await expect(page).toHaveURL(/\/ordina\/carrello$/);
    await expect(page.getByText(/3 × Mini supplì/)).toBeVisible();
    const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
      { productId: "box-suppli", quantity: 1, optionIds: [], notes: "", mealSelections: [
        { stepId: "fritti", productId: "suppli", quantity: 3, removedIngredientIds: [], notes: "" }
      ] }
    ] };
    const quoted = await context.request.post(`${clientOrigin}/api/pilot/v1/pilot/quote`, { headers: { origin: clientOrigin }, data: { cart } });
    expect(quoted.ok(), await quoted.text()).toBe(true);
    expect((await quoted.json() as IndividualQuote).subtotalCents).toBe(600);
    const direct = await context.request.post(`${clientOrigin}/api/pilot/v1/pilot/quote`, { headers: { origin: clientOrigin }, data: { cart: {
      ...cart, lines: [{ productId: "suppli", quantity: 1, optionIds: [], notes: "" }]
    } } });
    expect(direct.status()).toBe(409);
    expect(await direct.json()).toMatchObject({ code: "product_unavailable" });
  } finally { await operator.close(); }
});
