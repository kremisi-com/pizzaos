import { expect, test } from "@playwright/test";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3921";
const base = `${origin}/api/pilot/v1/pilot`;

test("telefono account, avviso e coupon compatti con dettagli nel profilo", async ({ page, context, browser }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  await page.goto(`${origin}/ordina`);
  await page.evaluate(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(),
    cart: { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] }
  })));
  await page.goto(`${origin}/ordina/checkout`);
  const phone = page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true });
  await expect(phone).toHaveValue("");
  await expect(page.getByTestId("checkout-dock")).toContainText("Inserisci il telefono");
  await expect(page.getByText("Il telefono è obbligatorio per confermare l'ordine e procedere al pagamento.")).toBeVisible();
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
  await expect(phone).toHaveValue("3331234567");
  await phone.fill("3337654321");
  await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
  expect(await (await page.request.get(`${base}/customer-contact`)).json()).toEqual({ phone: "3337654321" });
  const anotherBrowser = await browser.newContext();
  try {
    await anotherBrowser.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
    const anotherPage = await anotherBrowser.newPage();
    await anotherPage.goto(`${origin}/ordina/profilo`);
    await expect(anotherPage.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveValue("3337654321");
  } finally { await anotherBrowser.close(); }
});
