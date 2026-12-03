import { expect, test } from "./fixture";
import { materializePizzaMenu, type IndividualStore, type MenuDraft, type MenuWorkspace, type PizzaComponent } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("salva gli extra del Magazzino quando il campo perde il focus", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  const stock = page.getByLabel("Scorta Impasto", { exact: true });
  await stock.fill("15");
  const saved = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma"));
  await stock.press("Tab");
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Scorta Impasto", { exact: true })).toHaveValue("15");
  const enabled = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma"));
  await page.getByLabel("Possibile extra Impasto", { exact: true }).check();
  expect((await enabled).ok()).toBe(true);
  for (const label of ["Prezzo extra Impasto in euro", "Dose per aggiunta Impasto"]) {
    const field = page.getByLabel(label, { exact: true });
    await field.fill("1");
    const savedExtra = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma"));
    await page.getByRole("heading", { name: "Magazzino ingredienti", exact: true }).click();
    const response = await savedExtra;
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.reload();
  await expect(page.getByLabel("Prezzo extra Impasto in euro", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("Dose per aggiunta Impasto", { exact: true })).toHaveValue("1");
});

test("mostra subito gli extra con scorta ignota o positiva e nasconde lo zero", async ({ browser, context, page }) => {
  const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  try {
    const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma`;
    const headers = { origin: adminOrigin };
    const store = await (await operator.request.get(path)).json() as IndividualStore;
    store.outOfStockBehavior = "hide";
    store.ingredients.find(item => item.id === "dough")!.extra = undefined;
    store.ingredients.push({ id: "pomodoro", name: "Pomodoro", stock: null });
    expect((await operator.request.put(path, { headers, data: store })).ok()).toBe(true);
    const component = (id: string): PizzaComponent => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients: {} });
    const draft: MenuDraft = materializePizzaMenu({ id: "extra-browser", name: "Menu", products: [],
      sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza-extras-browser"] }], pizzaCatalog: {
        inventoryMode: "dough-format", bases: [], toppings: [], formulas: [],
        doughs: [{ ...component("classico"), inventoryIngredientId: "dough" }],
        formats: [{ ...component("tonda"), doughQuantity: 1 }],
        tastes: [{ id: "pizza-extras-browser", name: "Pizza", description: "", priceCents: 800, available: true,
          standardDoughId: "classico", standardBaseId: "", standardFormatId: "tonda", doughIds: ["classico"], baseIds: [],
          formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] }],
      } });
    let workspace = await (await operator.request.get(`${path}/menu-admin`)).json() as MenuWorkspace;
    const saved = await operator.request.put(`${path}/menu-admin/drafts`, { headers, data: { revision: workspace.revision, draft } });
    expect(saved.ok(), await saved.text()).toBe(true);
    workspace = await saved.json() as MenuWorkspace;
    const published = await operator.request.post(`${path}/menu-admin/publish`, { headers, data: { revision: workspace.revision, draftId: draft.id } });
    expect(published.ok(), await published.text()).toBe(true);
    for (const stock of [null, 5, 0]) {
      const current = await (await operator.request.get(path)).json() as IndividualStore;
      Object.assign(current.ingredients.find(item => item.id === "pomodoro")!, { stock, extra: { enabled: true, priceCents: 100, dose: 1 } });
      const response = await operator.request.put(path, { headers, data: current });
      expect(response.ok(), await response.text()).toBe(true);
      await page.goto(`${clientOrigin}/ordina`);
      await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Pizza", exact: true });
      const extras = dialog.getByRole("button", { name: /^Extra\b/ });
      if (await extras.getAttribute("aria-expanded") === "false") await extras.click();
      if (stock === 0) {
        await expect(dialog.getByText("Nessun extra disponibile.")).toBeVisible();
        await expect(dialog.getByRole("button", { name: "Pomodoro escluso", exact: true })).toHaveCount(0);
      } else {
        await expect(dialog.getByRole("button", { name: "Pomodoro escluso", exact: true })).toBeEnabled();
      }
    }
  } finally { await operator.close(); }
});


test("riordina gli extra dal Magazzino e aggiorna la scheda cliente senza pubblicazione", async ({ browser, context, page }) => {
  const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma`;
  const headers = { origin: adminOrigin };
  const store = await (await context.request.get(path)).json() as IndividualStore;
  store.ingredients.forEach(item => { if (item.extra) item.extra.enabled = false; });
  store.ingredients.push(
    { id: "a-mozzarella", name: "Mozzarella senza lattosio", stock: null, extra: { enabled: true, priceCents: 130, dose: null } },
    { id: "z-olive", name: "Olive", stock: null, extra: { enabled: true, priceCents: 100, dose: 1 } },
  );
  expect((await context.request.put(path, { headers, data: store })).ok()).toBe(true);
  const component = (id: string): PizzaComponent => ({ id, name: id, description: "", priceCents: 0, available: true, ingredients: {} });
  const draft: MenuDraft = materializePizzaMenu({ id: "ordered-extra-browser", name: "Menu", products: [],
    sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza-ordered-extra"] }], pizzaCatalog: {
      inventoryMode: "dough-format", bases: [], toppings: [], formulas: [],
      doughs: [{ ...component("classico"), inventoryIngredientId: "dough" }], formats: [{ ...component("tonda"), doughQuantity: 1 }],
      tastes: [{ id: "pizza-ordered-extra", name: "Pizza", description: "", priceCents: 800, available: true,
        standardDoughId: "classico", standardBaseId: "", standardFormatId: "tonda", doughIds: ["classico"], baseIds: [],
        formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] }],
    } });
  let workspace = await (await context.request.get(`${path}/menu-admin`)).json() as MenuWorkspace;
  const saved = await context.request.put(`${path}/menu-admin/drafts`, { headers, data: { revision: workspace.revision, draft } });
  expect(saved.ok(), await saved.text()).toBe(true);
  workspace = await saved.json() as MenuWorkspace;
  const published = await context.request.post(`${path}/menu-admin/publish`, { headers, data: { revision: workspace.revision, draftId: draft.id } });
  expect(published.ok(), await published.text()).toBe(true);
  const revision = (await published.json() as MenuWorkspace).revision;
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  await page.getByRole("searchbox", { name: "Cerca ingrediente" }).fill("non presente");
  await page.getByRole("button", { name: "Imposta ordine extra", exact: true }).click();
  const orderDialog = page.getByRole("dialog", { name: "Imposta ordine extra", exact: true });
  const rows = orderDialog.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Mozzarella senza lattosio");
  const saving = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma"));
  await rows.last().dragTo(rows.first());
  expect((await saving).ok()).toBe(true);
  await expect(rows.first()).toContainText("Olive");
  await page.screenshot({ path: "test-results/inventory-extras/extra-order-dialog.png" });
  await orderDialog.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Imposta ordine extra", exact: true })).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Imposta ordine extra", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Imposta ordine extra", exact: true }).getByRole("listitem").first()).toContainText("Olive");
  expect((await (await context.request.get(`${path}/menu-admin`)).json() as MenuWorkspace).revision).toBe(revision);
  const customer = await browser.newContext();
  try {
    const client = await customer.newPage();
    await client.goto(`${clientOrigin}/ordina`);
    await client.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
    const dialog = client.getByRole("dialog", { name: "Pizza", exact: true });
    await dialog.getByRole("button", { name: /^Extra\b/ }).click();
    await expect(dialog.getByRole("heading", { level: 3 }).filter({ hasText: /^(Olive|Mozzarella senza lattosio)$/ })).toHaveText(["Olive", "Mozzarella senza lattosio"]);
    await expect(dialog.getByText("Varianti", { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Mozzarella senza lattosio escluso", exact: true }).click();
    await expect(dialog.getByTestId("customization-total-value")).toHaveText("9,30 €");
  } finally { await customer.close(); }
});
