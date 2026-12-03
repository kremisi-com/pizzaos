import { expect, test } from "@playwright/test";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3921";
const base = `${origin}/api/pilot/v1/pilot`;

test("telefono dopo accesso, checkout senza campo e modifica dal profilo", async ({ page, context, browser }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  await page.goto(`${origin}/ordina`);
  await page.evaluate(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(),
    cart: { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] }
  })));
  await page.goto(`${origin}/ordina/checkout`);
  await expect(page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Telefono per l'ordine", exact: true }).click();
  await expect(page).toHaveURL(/\/accesso\/telefono/);
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill("+393331234567");
  await page.getByRole("button", { name: "Salva telefono", exact: true }).click();
  await expect(page).toHaveURL(/\/ordina\/checkout$/);
  await expect(page.getByText(/3331234567/)).toBeVisible();
  const promotions = page.getByRole("region", { name: "Coupon e fedeltà", exact: true });
  await expect(promotions.getByLabel("Codici coupon")).toBeVisible();
  await expect(promotions.getByText("Saldo punti", { exact: true })).toHaveCount(0);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await promotions.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await promotions.boundingBox())!.height).toBeLessThan(260);
    await page.screenshot({ path: `test-results/checkout-profile/checkout-${width}.png`, fullPage: true });
  }
  await promotions.getByRole("link", { name: "Saldo e dettagli nel profilo" }).click();
  await expect(page).toHaveURL(/\/ordina\/profilo\?sede=roma/);
  await expect(page.getByText("Saldo punti", { exact: true })).toBeVisible();
  const profilePhone = page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true });
  await expect(profilePhone).toBeEnabled();
  await profilePhone.fill("3331234567");
  await page.getByRole("button", { name: "Salva telefono", exact: true }).click();
  await expect(page.getByText("Telefono salvato.", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/checkout-profile/profile-390.png", fullPage: true });
  await page.goto(`${origin}/ordina/checkout`);
  await expect(page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveCount(0);
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await page.goto(`${origin}/accesso/telefono?ritorno=%2Fordina%2Fcheckout`);
  await expect(page).toHaveURL(/\/ordina\/checkout$/);
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
  expect(await (await page.request.get(`${base}/customer-contact`)).json()).toEqual({ phone: "3331234567" });
  const anotherBrowser = await browser.newContext();
  try {
    await anotherBrowser.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
    const anotherPage = await anotherBrowser.newPage();
    await anotherPage.goto(`${origin}/ordina/profilo`);
    await expect(anotherPage.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveValue("3331234567");
  } finally { await anotherBrowser.close(); }
});
