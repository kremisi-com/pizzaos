import { expect, test } from "./fixture";
import type { MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

test("la scheda scorre prima dell'elenco e ai bordi prosegue sulla pagina; su mobile scorre la pagina", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const response = await context.request.get(`${adminOrigin}${menuPath}`);
  expect(response.ok()).toBe(true);
  const workspace = await response.json() as MenuWorkspace;
  const products: MenuDraft["products"] = Array.from({ length: 30 }, (_, index) => ({
    id: `scroll-${index}`, name: `Prodotto ${index}`, description: "Descrizione prodotto",
    priceCents: 800, available: true, ingredients: {}, allergens: [], options: [],
  }));
  const draft: MenuDraft = {
    id: "menu-scroll", name: "Menu scroll", products,
    sections: [{ id: "scroll", name: "Prodotti", productIds: products.map(product => product.id) }],
  };
  const saved = await context.request.put(`${adminOrigin}${menuPath}/drafts`, {
    headers: { origin: adminOrigin }, data: { revision: workspace.revision, draft },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto(`${adminOrigin}/operazioni/menu`);
  await page.getByLabel("Menu da modificare").selectOption(draft.id);
  const row = page.getByRole("button", { name: "Modifica Prodotto 0", exact: true });
  await row.click();
  const detail = page.getByRole("complementary", { name: "Scheda di modifica" });
  await expect.poll(() => detail.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0);
  const panel = (await detail.boundingBox())!;
  await page.mouse.move(panel.x + 24, panel.y + 80);
  const initialY = (await row.boundingBox())!.y;
  await page.mouse.wheel(0, 300);
  await expect.poll(() => detail.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect((await row.boundingBox())!.y).toBeCloseTo(initialY, 0);
  await detail.evaluate(element => { element.scrollTop = element.scrollHeight; });
  expect(await detail.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(720);
  await page.mouse.wheel(0, 600);
  await expect.poll(async () => (await row.boundingBox())!.y).toBeLessThan(initialY);
  await expect.poll(() => detail.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(720);
  const scrolledY = (await row.boundingBox())!.y;
  await page.mouse.wheel(0, -100);
  await expect.poll(() => detail.evaluate(element => element.scrollHeight - element.clientHeight - element.scrollTop)).toBeGreaterThan(0);
  expect((await row.boundingBox())!.y).toBeCloseTo(scrolledY, 0);
  await detail.evaluate(element => { element.scrollTop = 0; });
  await page.mouse.wheel(0, -600);
  await expect.poll(async () => (await row.boundingBox())!.y).toBeGreaterThan(scrolledY);

  const shortHeight = Math.ceil(panel.y) + 90;
  await page.setViewportSize({ width: 1600, height: shortHeight });
  await page.getByRole("main").evaluate(element => { element.scrollTop = 0; });
  await expect.poll(() => detail.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(shortHeight);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => detail.evaluate(element => element.scrollHeight - element.clientHeight)).toBe(0);
  await detail.scrollIntoViewIfNeeded();
  await detail.hover();
  const mobileY = (await detail.boundingBox())!.y;
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await detail.boundingBox())!.y).toBeLessThan(mobileY);
});
