import { expect, test } from "./fixture";
import { materializePizzaMenu, type IndividualQuote, type IndividualStore, type MenuDraft, type MenuWorkspace, type PizzaComponent } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("impasto delle pizze in Menu e Box: supplemento, annullamento, reload e preventivo", async ({ browser, page, context }, testInfo) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma`;
  const headers = { origin: adminOrigin };
  try {
    const store = await (await operator.request.get(path)).json() as IndividualStore;
    const updated = await operator.request.put(path, { headers, data: { ...store, ingredients: [...store.ingredients,
      { id: "meal-special", name: "Impasto speciale", stock: 100 }, { id: "meal-included", name: "Impasto integrale", stock: 100 }] } });
    expect(updated.ok(), await updated.text()).toBe(true);
    const component = (id: string, name: string, priceCents = 0): PizzaComponent => ({ id, name, description: "", priceCents, available: true, ingredients: {} });
    const seed: MenuDraft = materializePizzaMenu({ id: "meal-dough-browser", name: "Menu", products: [
      { id: "md-meal", name: "Menu pizza", productType: "meal", description: "", priceCents: 1000, available: true, ingredients: {}, allergens: [], options: [],
        meal: { steps: [{ id: "portata", name: "Portata", alternatives: [{ productId: "md-pizza", priceCents: 50 }] }] } },
      { id: "md-box", name: "Box pizza", productType: "box", description: "", priceCents: 1000, available: true, ingredients: {}, allergens: [], options: [],
        meal: { included: [], steps: [{ id: "portata", name: "Portata", min: 2, max: 2, allowRepeat: true, alternatives: [{ productId: "md-pizza", priceCents: 50 }] }] } }
    ], sections: [{ id: "proposte", name: "Proposte", productIds: ["md-pizza", "md-meal", "md-box"] }], pizzaCatalog: {
      doughs: [component("classico", "Classico"), { ...component("integrale", "Integrale", 100), ingredients: { "meal-included": 1 } },
        { ...component("speciale", "Speciale", 250), ingredients: { "meal-special": 1 } }],
      bases: [component("rossa", "Rossa")], formats: [component("tonda", "Tonda")], toppings: [], formulas: [],
      tastes: [{ id: "md-pizza", name: "Pizza", description: "", priceCents: 800, available: true, recommendedDoughId: "integrale",
        standardDoughId: "classico", standardBaseId: "rossa", standardFormatId: "tonda", doughIds: ["classico", "integrale", "speciale"],
        baseIds: ["rossa"], formatIds: ["tonda"], toppingIds: [], includedToppingIds: [] }] }
    });
    const workspace = await (await operator.request.get(`${path}/menu-admin`)).json() as MenuWorkspace;
    const saved = await operator.request.put(`${path}/menu-admin/drafts`, { headers, data: { revision: workspace.revision, draft: seed } });
    expect(saved.ok(), await saved.text()).toBe(true);
    const published = await operator.request.post(`${path}/menu-admin/publish`, { headers, data: { revision: (await saved.json() as MenuWorkspace).revision, draftId: seed.id } });
    expect(published.ok(), await published.text()).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    for (const [name, expected] of [["Menu pizza", "12,00"], ["Box pizza", "14,00"]] as const) {
      await page.getByRole("button", { name: `Aggiungi ${name}`, exact: true }).click();
      const parent = page.getByRole("dialog", { name, exact: true });
      if (name === "Menu pizza") await parent.getByRole("radio", { name: /^Pizza/ }).locator("..").click();
      else { await parent.getByRole("button", { name: "Aumenta Pizza" }).click(); await parent.getByRole("button", { name: "Aumenta Pizza" }).click(); }
      const detail = page.getByRole("dialog", { name: "Pizza", exact: true });
      await parent.getByRole("button", { name: /personalizza scelta/i }).click();
      await detail.getByRole("button", { name: /^Impasto/ }).click();
      const special = detail.getByRole("radio", { name: /^Speciale/ });
      await expect(special.locator("..")).toContainText("+1,50");
      await special.locator("..").click();
      await detail.getByRole("button", { name: "Chiudi personalizzazione" }).click();
      await expect(parent.getByTestId("customization-total-value")).toContainText(name === "Menu pizza" ? "10,50" : "11,00");
      await parent.getByRole("button", { name: /personalizza scelta/i }).click();
      await detail.getByRole("button", { name: /^Impasto/ }).click();
      await special.locator("..").click();
      await detail.getByRole("button", { name: name === "Menu pizza" ? "Aggiungi al menu" : "Aggiungi alla box", exact: true }).click();
      await expect(parent.getByTestId("customization-total-value")).toContainText(expected);
      await parent.screenshot({ path: testInfo.outputPath(`${name === "Menu pizza" ? "menu" : "box"}-impasto-mobile.png`), animations: "disabled" });
      await parent.getByRole("button", { name: /Aggiungi al carrello/ }).click();
    }
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await page.reload();
    await expect(page.getByText(/Speciale.*1,50/)).toHaveCount(2);
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const quoting = page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
    const quoted = await quoting;
    expect(quoted.ok(), await quoted.text()).toBe(true);
    const quote = await quoted.json() as IndividualQuote;
    expect(quote.lines.find(line => line.productId === "md-meal")).toMatchObject({ unitCents: 1200, composition: { mealSteps: [{ priceCents: 200,
      composition: { choices: expect.arrayContaining([expect.objectContaining({ optionId: "dough:speciale", subtotalCents: 150 })]) } }] } });
    expect(quote.lines.find(line => line.productId === "md-box")).toMatchObject({ unitCents: 1400, composition: { mealSteps: [{ quantity: 2, priceCents: 200 }] } });
  } finally { await operator.close(); }
});
