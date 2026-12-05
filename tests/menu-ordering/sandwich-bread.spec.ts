import { expect, test } from "./fixture";
import type { IndividualCart, IndividualOrder, IndividualQuote, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL!;
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL!;
const path = "/api/pilot/v1/pilot/stores/roma";

test("pane comune: pubblicazione admin, scelta mobile singola/Menu/Box e comanda", async ({ browser, page, context }, testInfo) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  const headers = { origin: adminOrigin };
  try {
    const store = await (await operator.request.get(`${adminOrigin}${path}`)).json() as IndividualStore;
    const configured = await operator.request.put(`${adminOrigin}${path}`, { headers, data: { ...store, ingredients: [...store.ingredients,
      { id: "sb-white", name: "Pane bianco", stock: 100, food: { contains: ["Glutine"], mayContain: [] } },
      { id: "sb-sesame", name: "Pane al sesamo", stock: 100, food: { contains: ["Glutine", "Sesamo"], mayContain: [] } },
    ] } });
    expect(configured.ok(), await configured.text()).toBe(true);
    const sandwich = { id: "sb-panino", name: "Panino prova pane", productType: "sandwich" as const, description: "", priceCents: 800,
      available: true, ingredients: {}, allergens: [], options: [] };
    const draft: MenuDraft = { id: "sandwich-browser", name: "Menu panini", products: [sandwich,
      { ...sandwich, id: "sb-menu", name: "Menu panino", productType: "meal", priceCents: 1000,
        meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: sandwich.id, priceCents: 50 }] }] } },
      { ...sandwich, id: "sb-box", name: "Box panini", productType: "box", priceCents: 1000,
        meal: { steps: [{ id: "portata", name: "Portata", min: 2, max: 2, allowRepeat: true, alternatives: [{ productId: sandwich.id, priceCents: 50 }] }] } },
    ], sections: [{ id: "panini", name: "Panini", productIds: [sandwich.id, "sb-menu", "sb-box"] }],
    sandwichBreadCatalog: { mode: "none", standardBreadId: "bianco", breads: [
      { id: "bianco", name: "Bianco", description: "", priceCents: 100, available: true, inventoryIngredientId: "sb-white" },
      { id: "sesamo", name: "Sesamo", description: "", priceCents: 250, available: true, inventoryIngredientId: "sb-sesame" },
    ] } };
    const workspace = await (await operator.request.get(`${adminOrigin}${path}/menu-admin`)).json() as MenuWorkspace;
    const saved = await operator.request.put(`${adminOrigin}${path}/menu-admin/drafts`, { headers, data: { revision: workspace.revision, draft } });
    expect(saved.ok(), await saved.text()).toBe(true);
    const admin = await operator.newPage();
    await admin.setViewportSize({ width: 1440, height: 1000 });
    await admin.goto(`${adminOrigin}/operazioni/menu`);
    await admin.getByLabel("Menu da modificare").selectOption(draft.id);
    await admin.getByRole("button", { name: /^Pane e impasti dei panini/ }).click();
    await admin.getByLabel("Scelta del pane per tutti i panini").selectOption("dedicated");
    await expect.poll(async () => {
      const current = await (await operator.request.get(`${adminOrigin}${path}/menu-admin`)).json() as MenuWorkspace;
      return current.drafts.find(item => item.id === draft.id)?.sandwichBreadCatalog?.mode;
    }).toBe("dedicated");
    await admin.screenshot({ path: testInfo.outputPath("panini-admin.png"), fullPage: true });
    await admin.getByRole("button", { name: "Pubblica menu", exact: true }).click();
    const publishing = admin.waitForResponse(response => response.url().endsWith("/menu-admin/publish") && response.request().method() === "POST");
    await admin.getByRole("button", { name: "Conferma pubblicazione", exact: true }).click();
    const published = await publishing;
    expect(published.ok(), await published.text()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    await page.getByRole("button", { name: `Aggiungi ${sandwich.name}`, exact: true }).click();
    const single = page.getByRole("dialog", { name: sandwich.name, exact: true });
    await single.getByRole("button", { name: /^Impasto/ }).click();
    await expect(single.getByRole("radio", { name: /^Bianco/ })).toBeChecked();
    await single.getByRole("radio", { name: /^Sesamo/ }).locator("..").click();
    await expect(single.getByTestId("customization-total-value")).toContainText("9,50");
    await expect(single.getByRole("button", { name: /^Formato/ })).toHaveCount(0);
    await single.screenshot({ path: testInfo.outputPath("panino-mobile.png") });
    await single.getByRole("button", { name: /Aggiungi al carrello/ }).click();
    for (const [name, total] of [["Menu panino", "12,00"], ["Box panini", "14,00"]] as const) {
      await page.getByRole("button", { name: `Aggiungi ${name}`, exact: true }).click();
      const parent = page.getByRole("dialog", { name, exact: true });
      if (name === "Menu panino") await parent.getByRole("radio", { name: new RegExp(`^${sandwich.name}`) }).locator("..").click();
      else { await parent.getByRole("button", { name: `Aumenta ${sandwich.name}` }).click(); await parent.getByRole("button", { name: `Aumenta ${sandwich.name}` }).click(); }
      await parent.getByRole("button", { name: /personalizza scelta/i }).click();
      const detail = page.getByRole("dialog", { name: sandwich.name, exact: true });
      await detail.getByRole("button", { name: /^Impasto/ }).click();
      await detail.getByRole("radio", { name: /^Sesamo/ }).locator("..").click();
      await detail.getByRole("button", { name: name === "Menu panino" ? "Aggiungi al menu" : "Aggiungi alla box", exact: true }).click();
      await expect(parent.getByTestId("customization-total-value")).toContainText(total);
      await expect(parent.getByText(/Impasto: Sesamo/).first()).toBeVisible();
      await parent.getByRole("button", { name: /Aggiungi al carrello/ }).click();
    }
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
    await page.reload();
    const quoting = page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST");
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const quoted = await quoting;
    expect(quoted.ok(), await quoted.text()).toBe(true);
    const quote = await quoted.json() as IndividualQuote;
    expect(quote.lines.map(line => line.unitCents)).toEqual([950, 1200, 1400]);
    const cart = (quoted.request().postDataJSON() as { cart: IndividualCart }).cart;
    const ordered = await context.request.post(`${clientOrigin}/api/pilot/v1/pilot/checkouts`, { headers: { origin: clientOrigin },
      data: { cart, fingerprint: quote.fingerprint, phone: "+393331234567", method: "cash", idempotencyKey: "sandwich-browser-order" } });
    expect(ordered.ok(), await ordered.text()).toBe(true);
    const order = (await ordered.json() as { order: IndividualOrder }).order;
    await admin.goto(`${adminOrigin}/operazioni/ordini`);
    await expect(admin.getByText(sandwich.name, { exact: false }).first()).toBeVisible();
    const orders = await operator.request.get(`${adminOrigin}/api/pilot/v1/pilot/orders?storeId=roma`);
    expect(JSON.stringify(await orders.json())).toContain(order.id);
    expect(order.quote.totalCents).toBe(3550);
  } finally { await operator.close(); }
});
