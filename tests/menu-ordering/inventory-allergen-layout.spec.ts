import { MENU_ALLERGENS } from "@pizzaos/domain";
import { expect, test } from "./fixture";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("allergeni compatti su desktop e mobile", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  const section = page.locator("details").filter({ has: page.locator("summary", { hasText: /^Allergeni$/ }) }).first();
  await section.locator("summary").click();
  const contains = section.getByRole("group", { name: "Contiene", exact: true });
  const traces = section.getByRole("group", { name: "Può contenere", exact: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(section.getByRole("searchbox")).toHaveCount(0);
    for (const group of [contains, traces]) {
      for (const allergen of MENU_ALLERGENS) {
        const button = group.getByRole("button", { name: allergen, exact: true });
        await expect(button).toBeVisible();
        const box = await button.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      }
    }
    await section.screenshot({ path: test.info().outputPath(`allergeni-${width}.png`) });
    const left = await contains.boundingBox();
    const right = await traces.boundingBox();
    if (width === 1440) {
      expect(right!.x).toBeGreaterThan(left!.x);
      expect(right!.y).toBeCloseTo(left!.y, 1);
      const buttons = await contains.getByRole("button").all();
      const first = await buttons[0]!.boundingBox();
      const second = await buttons[1]!.boundingBox();
      expect(first!.y).toBeCloseTo(second!.y, 1);
    } else {
      expect(right!.y).toBeGreaterThanOrEqual(left!.y + left!.height);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const gluten = contains.getByRole("button", { name: "Glutine", exact: true });
  const selected = await gluten.getAttribute("aria-pressed");
  await gluten.focus();
  const saved = page.waitForResponse(response => response.url().endsWith("/stores/roma/inventory") && response.request().method() === "PUT");
  await gluten.press("Space");
  await expect(gluten).toHaveAttribute("aria-pressed", selected === "true" ? "false" : "true");
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await section.locator("summary").click();
  await expect(gluten).toHaveAttribute("aria-pressed", selected === "true" ? "false" : "true");
  await section.screenshot({ path: test.info().outputPath("allergeni-selezionati.png") });
});
