import { expect, test } from "@playwright/test";
import type { MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

test("la descrizione della categoria mostra tutto il testo salvato e si adatta a modifiche e larghezza", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const response = await context.request.get(`${adminOrigin}${menuPath}`);
  expect(response.ok()).toBe(true);
  const workspace = await response.json() as MenuWorkspace;
  const description = "Scegli prima l’impasto, poi il tipo di pizza. Al prezzo della combinazione si aggiungono gli extra selezionati. ".repeat(7);
  const draft: MenuDraft = {
    id: "menu-description", name: "Menu descrizione", products: [],
    sections: [
      { id: "description", name: "Categoria con descrizione", description, productIds: [] },
      { id: "empty", name: "Categoria senza descrizione", productIds: [] },
    ],
  };
  const saved = await context.request.put(`${adminOrigin}${menuPath}/drafts`, {
    headers: { origin: adminOrigin }, data: { revision: workspace.revision, draft },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`${adminOrigin}/operazioni/menu`);
  await page.getByLabel("Menu da modificare").selectOption(draft.id);
  const field = page.getByRole("textbox", { name: "Descrizione", exact: true });
  await expect(field).toHaveValue(description);
  const expectFullText = async () => {
    await expect.poll(() => field.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
  };
  await expectFullText();
  const label = page.locator("label").filter({ has: field }).locator("span");
  expect((await label.boundingBox())!.y + (await label.boundingBox())!.height).toBeLessThan((await field.boundingBox())!.y);
  const desktopHeight = (await field.boundingBox())!.height;

  await page.setViewportSize({ width: 390, height: 844 });
  await expectFullText();
  await expect.poll(async () => (await field.boundingBox())!.height).toBeGreaterThan(desktopHeight);
  const longHeight = (await field.boundingBox())!.height;
  await field.fill("Descrizione breve");
  await expect.poll(async () => (await field.boundingBox())!.height).toBeLessThan(longHeight);
  expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(72);
  await field.fill("Prima riga\nSeconda riga\nTerza riga\nQuarta riga\nQuinta riga\nSesta riga");
  await expectFullText();
  await field.fill("");
  await expectFullText();
  await page.getByRole("navigation", { name: "Categorie del menu" }).getByRole("button", { name: "Categoria senza descrizione", exact: true }).click();
  await expect(field).toHaveValue("");
  expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(72);
  await page.getByRole("navigation", { name: "Categorie del menu" }).getByRole("button", { name: "Categoria con descrizione", exact: true }).click();
  await expect(field).toHaveValue("");
});
