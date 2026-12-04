import type { MenuDraft, MenuWorkspace } from "@pizzaos/domain";
import { expect, test } from "./fixture";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const workspacePath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

for (const width of [1440, 390]) {
  test(`utilizzi ingredienti e apertura schede a ${width}px`, async ({ context, page }, testInfo) => {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
    const response = await context.request.get(`${adminOrigin}${workspacePath}`);
    let workspace = await response.json() as MenuWorkspace;
    for (const id of ["draft-a", "draft-b"]) {
      const draft: MenuDraft = { ...workspace.published, id, name: "Menu omonimo" };
      const saved = await context.request.put(`${adminOrigin}${workspacePath}/drafts`, {
        headers: { origin: adminOrigin }, data: { revision: workspace.revision, draft }
      });
      expect(saved.ok(), await saved.text()).toBe(true);
      workspace = await saved.json() as MenuWorkspace;
    }
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${adminOrigin}/operazioni/magazzino`);
    const stock = page.getByLabel("Scorta Impasto", { exact: true });
    const remove = page.getByRole("button", { name: "Rimuovi ingrediente", exact: true });
    await expect(stock).toBeVisible();
    const extraOrder = page.getByRole("button", { name: "Ordine di visualizzazione degli ingredienti extra", exact: true });
    await expect(extraOrder).toBeVisible();
    await expect(page.getByText("Visualizza Utilizzi ( 1 )", { exact: true })).toBeVisible();
    if (width === 1440) {
      const heading = page.getByRole("heading", { name: "Magazzino ingredienti", exact: true });
      const description = page.getByText("Le risorse già impegnate dagli ordini devono restare disponibili.", { exact: true });
      const headingBox = await heading.boundingBox();
      const descriptionBox = await description.boundingBox();
      const buttonBox = await extraOrder.boundingBox();
      expect(buttonBox!.x).toBeGreaterThan(headingBox!.x + headingBox!.width);
      expect(Math.abs(buttonBox!.y + buttonBox!.height / 2 - (headingBox!.y + descriptionBox!.y + descriptionBox!.height) / 2)).toBeLessThan(3);
      const stockBox = await stock.boundingBox();
      const removeBox = await remove.boundingBox();
      expect(Math.abs(stockBox!.y + stockBox!.height / 2 - removeBox!.y - removeBox!.height / 2)).toBeLessThan(3);
    }
    let saves = 0;
    context.on("request", request => { if (request.method() === "PUT") saves++; });
    await expect(page.getByRole("table")).toHaveCount(0);
    await page.getByText(/^Visualizza Utilizzi/).click();
    const table = page.getByRole("table");
    await expect(table).toBeVisible();
    await expect(table.getByText("draft-a", { exact: true })).toBeVisible();
    await expect(table.getByText("draft-b", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`utilizzi-${width}.png`), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);

    const draftRow = table.getByRole("row").filter({ has: page.getByText("draft-b", { exact: true }) });
    const draftTabPromise = page.waitForEvent("popup");
    await draftRow.getByRole("link", { name: "Pizza", exact: true }).click();
    const draftTab = await draftTabPromise;
    await expect(draftTab.getByLabel("Menu da modificare")).toHaveValue("draft-b");
    await expect(draftTab.getByLabel("Nome prodotto 1", { exact: true })).toHaveValue("Pizza");
    await draftTab.reload();
    await expect(draftTab.getByLabel("Nome prodotto 1", { exact: true })).toHaveValue("Pizza");
    await draftTab.close();

    const publishedRow = table.getByRole("row").filter({ has: page.getByText("Pubblicato", { exact: true }) });
    const publishedTabPromise = page.waitForEvent("popup");
    await publishedRow.getByRole("link", { name: "Pizza", exact: true }).click();
    const publishedTab = await publishedTabPromise;
    await expect(publishedTab.getByLabel("Menu da modificare")).toHaveValue("");
    await expect(publishedTab.getByLabel("Nome prodotto 1", { exact: true })).toHaveCount(0);
    await expect(publishedTab.locator("article[tabindex='-1']")).toBeFocused();
    await publishedTab.close();
    expect(saves).toBe(0);
  });
}
