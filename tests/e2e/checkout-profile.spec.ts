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
  await page.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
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
  await expect(page.getByRole("region", { name: "Coupon e fedeltà" }).getByText("Saldo punti", { exact: true })).toBeVisible();
  const profilePhone = page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true });
  await expect(profilePhone).toBeEnabled();
  await profilePhone.fill("3331234567");
  await profilePhone.blur();
  await page.getByRole("button", { name: "Conferma nuovi dati", exact: true }).click();
  await expect(page.getByText("Modifiche salvate.", { exact: true })).toBeVisible();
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

test("profilo mobile completo: nascita, dati fiscali, preferenze e coupon persistenti", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "bob", url: origin }]);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina/profilo?sede=roma`);
  await expect(page.getByRole("heading", { name: "Profilo", exact: true })).toBeVisible();
  const name = page.getByRole("textbox", { name: "Nome", exact: true });
  await name.fill("Bob aggiornato"); await name.blur();
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill("3337654321");
  await page.getByLabel("Data di nascita", { exact: true }).fill("1990-02-28");
  expect((await (await page.request.get(`${base}/customer-profile`)).json()).birthDate).toBeNull();
  await page.getByRole("button", { name: "Conferma nuovi dati", exact: true }).click();
  await expect(page.getByLabel("Data di nascita", { exact: true })).toHaveAttribute("readonly", "");
  await page.locator("#fatturazione > summary").click();
  for (const [label, value] of [["Nome e cognome", "Bob aggiornato"], ["Codice fiscale", "RSSLCU80A01H501A"], ["Indirizzo", "Via Roma 1"], ["CAP", "00100"], ["Comune", "Roma"], ["Provincia", "RM"]]) {
    const input = page.getByRole("textbox", { name: label, exact: true }); await input.fill(value); await input.blur();
  }
  await expect.poll(async () => (await (await page.request.get(`${base}/customer-profile`)).json()).billing?.city).toBe("Roma");
  await page.locator("#comunicazioni > summary").click();
  await page.getByRole("checkbox", { name: "Offerte via email", exact: true }).check();
  await expect.poll(async () => (await (await page.request.get(`${base}/stores/roma/customer-communications`)).json()).email).toBe(true);
  const operator = await browser.newContext();
  try {
    await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
    const couponResponse = await operator.request.post(`${base}/stores/roma/promotions/coupons`, { headers: { origin }, data: {
      code: "PROFILO", active: true, kind: "percent", value: 1000, startsAt: null, endsAt: null, minimumCents: 0,
      productIds: [], globalLimit: null, perCustomerLimit: 1, public: true
    } });
    expect(couponResponse.ok()).toBe(true); const coupon = await couponResponse.json();
    const assigned = await operator.request.post(`${base}/stores/roma/customer-coupons/assign`, { headers: { origin }, data: { couponId: coupon.id, customerId: "bob", requestId: "profile-browser-assignment" } });
    expect(assigned.ok()).toBe(true);
    await page.reload();
    await expect(page.getByText("PROFILO", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Copia codice", exact: true }).first().click();
    await expect(page.getByText("Codice copiato.", { exact: true })).toBeVisible();
    expect(await (await page.request.get(`${base}/customer-profile`)).json()).toMatchObject({ name: "Bob aggiornato", birthDate: "1990-02-28", billing: { city: "Roma" } });
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/checkout-profile/profile-complete-${width}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  } finally { await operator.close(); }
});


test("intolleranze: pillole inizialmente spente, salvataggio e cancellazione", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  await page.goto(`${origin}/ordina/profilo?sede=roma`);
  await page.locator("#preferenze-alimentari > summary").click();
  const panel = page.locator("#preferenze-alimentari");
  const gluten = panel.getByRole("button", { name: "Glutine", exact: true });
  const save = panel.getByRole("button", { name: "Salva", exact: true });
  const clear = panel.getByRole("button", { name: "Cancella", exact: true });
  await expect(gluten).toBeEnabled();
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  await expect(panel.locator('button[aria-pressed="false"]')).toHaveCount(15);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const left = (await save.boundingBox())!; const right = (await clear.boundingBox())!;
    expect(Math.abs(left.width - right.width)).toBeLessThan(1);
    expect(Math.abs(left.y - right.y)).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.screenshot({ path: `test-results/checkout-profile/intolleranze-${width}.png` });
  }
  await gluten.click(); await expect(gluten).toHaveAttribute("aria-pressed", "true");
  await gluten.click(); await expect(gluten).toHaveAttribute("aria-pressed", "false");
  await gluten.focus(); await page.keyboard.press("Space");
  await expect(gluten).toHaveAttribute("aria-pressed", "true");
  await save.click(); await expect(panel.getByRole("status")).toHaveText("Preferenze salvate.");
  await page.reload(); await page.locator("#preferenze-alimentari > summary").click();
  await expect(gluten).toHaveAttribute("aria-pressed", "true");
  await clear.click(); await expect(gluten).toHaveAttribute("aria-pressed", "false");
  await page.reload(); await page.locator("#preferenze-alimentari > summary").click();
  await expect(gluten).toBeEnabled();
  await expect(panel.locator('button[aria-pressed="false"]')).toHaveCount(15);
});
