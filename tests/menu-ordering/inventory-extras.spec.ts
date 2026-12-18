import { expect, test } from "./fixture";
import { materializePizzaMenu, type IndividualStore, type MenuDraft, type MenuWorkspace, type PizzaComponent } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("salva gli extra del Magazzino quando il campo perde il focus", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  const stock = page.getByLabel("Scorta Impasto", { exact: true });
  await stock.fill("15");
  const saved = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
  await stock.press("Tab");
  const response = await saved;
  expect(response.ok(), await response.text()).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Scorta Impasto", { exact: true })).toHaveValue("15");
  const enabled = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
  await page.getByLabel("Possibile extra Impasto", { exact: true }).check();
  expect((await enabled).ok()).toBe(true);
  for (const label of ["Prezzo extra Impasto in euro", "Quantità necessaria per prodotto Impasto"]) {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(label.startsWith("Prezzo") ? "1" : "2");
    const savedExtra = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
    await page.getByRole("heading", { name: "Magazzino ingredienti", exact: true }).click();
    const response = await savedExtra;
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.reload();
  await expect(page.getByLabel("Prezzo extra Impasto in euro", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("Quantità necessaria per prodotto Impasto", { exact: true })).toHaveValue("2");
  await expect(page.getByText("Scorta disponibile per circa 7 prodotti", { exact: true })).toBeVisible();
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
  await page.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra", exact: true }).click();
  const orderDialog = page.getByRole("dialog", { name: "Imposta ordine extra", exact: true });
  const rows = orderDialog.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Mozzarella senza lattosio");
  const beforeDrag = await (await context.request.get(path)).json() as IndividualStore;
  const source = await rows.last().boundingBox();
  const target = await rows.first().boundingBox();
  if (!source || !target) throw new Error("Righe extra non visibili");
  await page.mouse.move(source.x + 70, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 70, target.y + target.height / 2 - 8, { steps: 15 });
  const overlay = orderDialog.locator('[aria-hidden="true"]').filter({ hasText: "Olive" });
  await expect(overlay).toBeVisible();
  await expect.poll(() => rows.first().evaluate(node => new DOMMatrix(getComputedStyle(node).transform).m42)).toBeGreaterThan(10);
  // Pointer movement previews the order; only release commits it.
  const beforeDrop = await (await context.request.get(path)).json() as IndividualStore;
  expect(beforeDrop.configurationRevision).toBe(beforeDrag.configurationRevision);
  await page.screenshot({ path: "test-results/inventory-extras/extra-order-drag.png" });
  const saving = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
  await page.mouse.up();
  expect((await saving).ok()).toBe(true);
  await expect(rows.first()).toContainText("Olive");
  const toast = orderDialog.getByRole("status").filter({ hasText: "Configurazione salvata." });
  await expect(toast).toBeVisible();
  await expect(toast).toHaveCSS("opacity", "1");
  await page.screenshot({ path: "test-results/inventory-extras/extra-order-dialog.png" });
  await orderDialog.getByRole("button", { name: "Chiudi", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra", exact: true })).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Imposta ordine extra", exact: true }).getByRole("listitem").first()).toContainText("Olive");
  await page.mouse.click(10, 10);
  await expect(orderDialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra", exact: true })).toBeFocused();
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
  // A long list scrolls independently of the fixed close control.
  const current = await (await context.request.get(path)).json() as IndividualStore;
  const extra = current.ingredients.find(item => item.id === "a-mozzarella")!;
  current.ingredients.push(...Array.from({ length: 20 }, (_, index) => ({
    ...extra, id: `scroll-extra-${index}`, extra: { ...extra.extra!, order: index + 2 },
  })));
  expect((await context.request.put(path, { headers, data: current })).ok()).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra", exact: true }).click();
  const close = orderDialog.getByRole("button", { name: "Chiudi", exact: true });
  const beforeScroll = await close.boundingBox();
  const scroller = orderDialog.getByRole("list").locator("..");
  await scroller.hover();
  await page.mouse.wheel(0, 1200);
  await expect.poll(() => scroller.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect((await close.boundingBox())?.y).toBe(beforeScroll?.y);
  await close.click();
});

test("due sessioni conservano campi indipendenti dello stesso ingrediente e rifiutano il conflitto scorta", async ({ browser, context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const other = await browser.newContext();
  await other.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin }]);
  const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma`;
  try {
    const initial = await (await context.request.get(path)).json() as IndividualStore;
    const index = initial.ingredients.findIndex(item => item.id === "dough");
    expect(index).toBeGreaterThanOrEqual(0);
    const stockBefore = initial.ingredients[index].stock;
    if (stockBefore === null || stockBefore < 2) throw new Error("Il fixture richiede una scorta tracciata disponibile.");
    const originalName = initial.ingredients[index].name;
    const renamed = `${originalName} 00`;
    const remote = await other.newPage();
    await page.goto(`${adminOrigin}/operazioni/magazzino`);
    await remote.goto(`${adminOrigin}/operazioni/magazzino?sede=roma`);
    const localName = page.getByLabel(`Nome ingrediente ${index + 1}`, { exact: true });
    // Keep a local edit open while the other session saves another field of the same ingredient.
    await localName.fill(renamed);
    const remoteStock = remote.getByLabel(`Scorta ${originalName}`, { exact: true });
    await remoteStock.fill(String(stockBefore - 1));
    const consumed = remote.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
    await remoteStock.press("Tab");
    const consumedResponse = await consumed;
    expect(consumedResponse.ok(), await consumedResponse.text()).toBe(true);
    const renameSave = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
    await localName.press("Tab");
    const renamedResponse = await renameSave;
    expect(renamedResponse.ok(), await renamedResponse.text()).toBe(true);
    const afterRename = await (await context.request.get(path)).json() as IndividualStore;
    expect(afterRename.ingredients.find(item => item.id === "dough")).toMatchObject({ name: renamed, stock: stockBefore - 1 });
    await expect(page.getByLabel(`Scorta ${renamed}`, { exact: true })).toHaveValue(String(stockBefore - 1));

    // Both sessions now edit stock from the same baseline; only the remote write may win.
    await remote.reload();
    const localStock = page.getByLabel(`Scorta ${renamed}`, { exact: true });
    await localStock.fill(String(stockBefore + 5));
    const winningStock = remote.getByLabel(`Scorta ${renamed}`, { exact: true });
    await winningStock.fill(String(stockBefore - 2));
    const winner = remote.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
    await winningStock.press("Tab");
    const winnerResponse = await winner;
    expect(winnerResponse.ok(), await winnerResponse.text()).toBe(true);
    const conflict = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
    await localStock.press("Tab");
    expect((await conflict).status()).toBe(409);
    await expect(page.getByRole("button", { name: "Riprova salvataggio", exact: true })).toBeVisible();
    await expect(localStock).toHaveValue(String(stockBefore + 5));
    const afterConflict = await (await context.request.get(path)).json() as IndividualStore;
    expect(afterConflict.ingredients.find(item => item.id === "dough")).toMatchObject({ name: renamed, stock: stockBefore - 2 });
  } finally { await other.close(); }
});

test("riconcilia una risposta inventario perduta dopo il commit senza ripetere la scrittura", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma`;
  const loaded = await context.request.get(path);
  expect(loaded.ok(), await loaded.text()).toBe(true);
  const store = await loaded.json() as IndividualStore;
  const ingredient = store.ingredients.find(item => item.stock !== null);
  if (!ingredient || ingredient.stock === null) throw new Error("Il fixture richiede un ingrediente con scorta tracciata.");
  const desired = String(ingredient.stock + 3);
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  const stock = page.getByLabel(`Scorta ${ingredient.name}`, { exact: true });
  let inventoryWrites = 0;
  await page.route("**/api/pilot/v1/pilot/stores/roma/inventory", async route => {
    if (route.request().method() !== "PUT") { await route.continue(); return; }
    inventoryWrites += 1;
    if (inventoryWrites === 1) {
      const committed = await route.fetch();
      expect(committed.ok(), await committed.text()).toBe(true);
      await route.abort("failed");
    } else await route.continue();
  });
  await stock.fill(desired);
  await stock.press("Tab");
  const retry = page.getByRole("button", { name: "Riprova salvataggio", exact: true });
  await expect(retry).toBeVisible();
  await expect(stock).toHaveValue(desired);
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toHaveCount(0);
  expect(inventoryWrites).toBe(1);
  const canonical = await (await context.request.get(path)).json() as IndividualStore;
  expect(canonical.ingredients.find(item => item.id === ingredient.id)?.stock).toBe(Number(desired));
  const reconciled = page.waitForResponse(response => response.url() === path && response.request().method() === "GET");
  await retry.click();
  expect((await reconciled).ok()).toBe(true);
  await expect(retry).toHaveCount(0);
  await expect(stock).toHaveValue(desired);
  expect(inventoryWrites).toBe(1);
  await page.reload();
  await expect(page.getByLabel(`Scorta ${ingredient.name}`, { exact: true })).toHaveValue(desired);
  expect(inventoryWrites).toBe(1);
});
