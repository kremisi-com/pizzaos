import { expect, test } from "./fixture";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("converte la scorta e la dose nel magazzino e le conserva alla riapertura", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin }]);
  await page.goto(`${admin}/operazioni/magazzino`);
  const unit = page.getByLabel("Unità di misura Impasto", { exact: true });
  const stock = page.getByLabel("Scorta Impasto", { exact: true });
  const save = () => page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
  await expect(unit).toHaveValue("pz");
  page.once("dialog", dialog => dialog.accept());
  let response = save();
  await unit.selectOption("kg");
  expect((await response).ok()).toBe(true);
  await stock.fill("4.125");
  response = save();
  await stock.blur();
  expect((await response).ok()).toBe(true);
  response = save();
  await unit.selectOption("g");
  expect((await response).ok()).toBe(true);
  await expect(stock).toHaveValue("4125");
  await page.reload();
  await expect(unit).toHaveValue("g");
  await expect(stock).toHaveValue("4125");
});
