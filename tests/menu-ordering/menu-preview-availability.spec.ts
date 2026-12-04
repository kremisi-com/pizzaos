import { expect, test } from "./fixture";
import type { IndividualProduct, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { materializePizzaMenu } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_ADMIN_URL!;
const storePath = "/api/pilot/v1/pilot/stores/roma";
const menuPath = `${storePath}/menu-admin`;

test("i riepiloghi comuni sono consultabili da tastiera su desktop e mobile", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
  const component = (id: string, priceCents = 0) => ({ id, name: id, description: "", priceCents, available: true, ingredients: {} });
  const entry = { id: "pizza", name: "Pizza di prova", description: "", priceCents: 800, available: true,
    standardDoughId: "Classico", standardBaseId: "", standardFormatId: "Tonda", doughIds: ["Classico", "Integrale"],
    baseIds: [], formatIds: ["Tonda"], toppingIds: [], includedToppingIds: [] };
  const menu = materializePizzaMenu({ id: "riepiloghi", name: "Menu di prova", products: [],
    sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza", "custom"] }],
    pizzaCatalog: { doughs: [component("Classico"), component("Integrale", 150)], formats: [component("Tonda")],
      bases: [], toppings: [], tastes: [entry], formulas: [{ ...entry, id: "custom", name: "Combinazione", extraOffer: { quota: 2, percent: 30 } }],
      defaults: { doughId: "Classico", baseId: "", formatId: "Tonda" }, customEnabled: true },
    sandwichBreadCatalog: { mode: "pizza", breads: [] },
  });
  // Isolate presentation from writes: the preview receives a published snapshot.
  await page.route(`**${menuPath}`, route => route.fulfill({ json: { revision: 1, drafts: [], published: menu } }));
  await page.goto(`${origin}/operazioni/menu`);
  const preview = page.getByRole("region", { name: "Anteprima menu" });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const title = preview.getByRole("heading", { name: "Menu di prova", exact: true });
    const trigger = preview.getByRole("button", { name: "Impasti e Formati" });
    if (width === 1440) {
      const headingBox = (await title.boundingBox())!;
      const buttonBox = (await trigger.boundingBox())!;
      expect(buttonBox.x).toBeGreaterThan(headingBox.x + headingBox.width);
      expect(Math.abs(buttonBox.y + buttonBox.height / 2 - headingBox.y - headingBox.height / 2)).toBeLessThan(3);
    }
    for (const name of ["Impasti e Formati", "Pane e impasti dei panini", "Pizza custom"]) {
      const button = preview.getByRole("button", { name });
      await button.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name, exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Chiudi" })).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath(`riepilogo-${width}-${name.split(" ")[0]}.png`) });
      if (name === "Pizza custom") await dialog.getByRole("button", { name: "Chiudi" }).click();
      else await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(button).toBeFocused();
    }
    for (const article of await preview.locator("article").all()) {
      await article.getByText("Dettagli e scelte", { exact: true }).click();
      await expect(article.locator("details ul")).toHaveCount(0);
      await expect(article.getByText("Allergeni", { exact: true })).toBeVisible();
      await article.getByText("Dettagli e scelte", { exact: true }).click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`anteprima-${width}.png`), fullPage: true });
  }
});

test("la preview pubblicata spiega gli esauriti sotto Mostra fasi con dettaglio richiudibile", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
  // The first proxy request also compiles the API route in the isolated Next dev server.
  const store = await (await context.request.get(`${origin}${storePath}`, { timeout: 60_000 })).json() as IndividualStore;
  const configured = await context.request.put(`${origin}${storePath}`, { headers: { origin }, data: {
    ...store, outOfStockBehavior: "hide", ingredients: [...store.ingredients,
      { id: "preview-bread", name: "Bocconcini", stock: 0 }, { id: "preview-boat", name: "Barchetta pronta", stock: 0 }],
  } });
  expect(configured.ok(), await configured.text()).toBe(true);
  const child = (id: string, name: string, ingredient: string): IndividualProduct => ({
    id, name, productType: "product", description: "", priceCents: 500, available: true,
    ingredients: { [ingredient]: null }, options: [], allergens: [],
  });
  const children = [child("bread", "Bocconcini", "preview-bread"), child("boat", "Barchetta", "preview-boat")];
  const meal: IndividualProduct = { ...child("meal", "Menu Classico", "preview-bread"), ingredients: {}, productType: "meal",
    meal: { steps: [{ id: "starter", name: "Antipastino", alternatives: children.map(item => ({ productId: item.id, priceCents: 0 })) }] } };
  const draft: MenuDraft = { id: "preview-availability", name: "Menu", products: [...children, meal],
    sections: [{ id: "test", name: "Elementi di test", productIds: [...children.map(item => item.id), meal.id] }] };
  const workspace = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
  const saved = await context.request.put(`${origin}${menuPath}/drafts`, { headers: { origin }, data: { revision: workspace.revision, draft } });
  expect(saved.ok(), await saved.text()).toBe(true);
  const revision = (await saved.json() as MenuWorkspace).revision;
  const published = await context.request.post(`${origin}${menuPath}/publish`, { headers: { origin }, data: { revision, draftId: draft.id } });
  expect(published.ok(), await published.text()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${origin}/operazioni/menu`);
  const preview = page.getByRole("region", { name: "Anteprima menu" });
  const mealRow = preview.locator("article").filter({ hasText: "Menu Classico" });
  const phases = mealRow.locator("summary").filter({ hasText: "Mostra fasi" });
  const exhausted = mealRow.locator("summary").filter({ hasText: "Esaurito" });
  await expect(exhausted).toBeVisible();
  await expect(mealRow.getByText("Magazzino: Bocconcini · Scorta 0")).toBeHidden();
  expect((await exhausted.boundingBox())!.y).toBeGreaterThanOrEqual((await phases.boundingBox())!.y + (await phases.boundingBox())!.height);
  await phases.click();
  const phaseDetails = phases.locator("..");
  await expect(phaseDetails.getByRole("listitem").filter({ hasText: "Bocconcini" })).toContainText("Esaurito");
  await expect(phaseDetails.getByRole("listitem").filter({ hasText: "Barchetta" })).toContainText("Esaurito");
  await exhausted.focus();
  await page.keyboard.press("Enter");
  await expect(mealRow.getByText("Fase Antipastino: nessuna alternativa disponibile.")).toBeVisible();
  await expect(mealRow.getByText("Magazzino: Bocconcini · Scorta 0")).toBeVisible();
  await expect(mealRow.getByText("Magazzino: Barchetta pronta · Scorta 0")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("preview-esaurimento.png"), fullPage: true });
  await exhausted.click();
  await expect(mealRow.getByText("Magazzino: Bocconcini · Scorta 0")).toBeHidden();
});
