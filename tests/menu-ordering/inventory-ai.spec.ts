import { expect, test } from "./fixture";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("Allergeni AI · selezione, revisione e annullamento senza modifiche", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  let writes = 0;
  page.on("request", request => {
    if (request.method() === "PUT" && request.url().endsWith("/inventory")) writes++;
  });
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 830 });
    await page.getByRole("button", { name: "Allergeni AI" }).click();
    const modal = page.getByRole("dialog", { name: "Allergeni AI" });
    const check = modal.getByRole("checkbox").nth(1);
    const name = await check.getAttribute("aria-label");
    await page.route("**/inventory/allergen-suggestions", route => route.fulfill({ json: [{
      ingredientId: route.request().postDataJSON().ingredientIds[0], name,
      food: { contains: ["Senape"], mayContain: ["Soia"] }
    }] }), { times: 1 });
    await check.check();
    await modal.getByRole("button", { name: "Genera Tramite AI" }).click();
    await modal.getByRole("checkbox", { name: /Verificato/ }).check();
    await expect(modal.getByRole("button", { name: "Conferma e salva" })).toBeEnabled();
    await modal.locator("summary").click();
    expect(await modal.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await modal.screenshot({ path: test.info().outputPath(`revisione-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
  }
  expect(writes).toBe(0);
});
