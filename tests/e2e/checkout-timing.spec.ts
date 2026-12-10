import { expect, test } from "@playwright/test";
import type { IndividualCart } from "@pizzaos/domain";

const origin = "http://127.0.0.1:3961";
const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
  { productId: "pizza", quantity: 2, optionIds: [], notes: "" },
] };

test("il checkout ospite non segnala fasce assenti mentre carica il catalogo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina`);
  await page.evaluate(value => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: value })), cart);
  let releaseCatalog = () => {};
  let catalogRequested = false;
  const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve; });
  await page.route("**/api/pilot/v1/pilot/stores/roma", async route => {
    catalogRequested = true;
    await catalogGate;
    await route.continue();
  });
  try {
    await page.goto(`${origin}/ordina/checkout`);
    await expect.poll(() => catalogRequested).toBe(true);
    await expect(page.locator("[data-client-page-loader] > div")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Quando?", exact: true })).toHaveCount(0);
    await expect(page.locator("[data-client-route]").getByRole("heading")).toHaveCount(0);
    await expect(page.getByRole("radiogroup", { name: "Fasce orarie" })).toHaveCount(0);
    await expect(page.locator("[data-client-route]").getByText(/\b\d{1,2}:\d{2}\b/)).toHaveCount(0);
    await expect(page.getByText(/Non ci sono fasce disponibili/)).toHaveCount(0);
    await expect(page.getByText(/Prima fascia disponibile:/)).toHaveCount(0);
  } finally {
    releaseCatalog();
  }
  await expect(page.getByText(/Prima fascia disponibile:/)).toBeVisible();
  await expect(page.getByText(/Non ci sono fasce disponibili/)).toHaveCount(0);
});

test("scelta data e slot, coppia flessibile e totale canonico sul checkout mobile", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina`);
  await page.evaluate(value => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: value })), cart);
  await page.goto(`${origin}/ordina/checkout`);
  await page.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
  const timing = page.getByRole("combobox", { name: "Quando?", exact: true });
  await expect(page.getByText(/Prima fascia disponibile:/)).toBeVisible();
  await expect(timing.getByRole("option")).toHaveCount(3);
  await timing.selectOption({ label: "Scegli orario" });
  const slots = page.getByRole("radiogroup", { name: "Fasce orarie" });
  await expect(slots.getByRole("radio").first()).toBeVisible();
  const confirm = page.getByRole("button", { name: "Conferma e invia ordine", exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByRole("button", { name: "Cambia data", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Cambia data", exact: true });
  await expect(panel).toBeVisible();
  await page.screenshot({ path: "test-results/checkout-timing/date-sheet.png" });
  await panel.getByRole("button", { name: /^Domani,/ }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cambia data", exact: true })).toBeFocused();
  await slots.getByRole("radio").first().check();
  await expect(confirm).toBeEnabled();
  await page.screenshot({ path: "test-results/checkout-timing/single-slots.png" });

  await timing.selectOption({ label: "Orario flessibile - 3% sconto" });
  await expect(confirm).toBeDisabled();
  const quoted = page.waitForResponse(response => response.url().endsWith("/quote") && response.request().method() === "POST");
  await slots.getByRole("radio").first().check();
  await expect(confirm).toBeEnabled();
  await page.screenshot({ path: "test-results/checkout-timing/flexible-slots.png" });
  const response = await quoted;
  expect(response.ok()).toBe(true);
  const quote = await response.json() as { totalCents: number; flexibleDiscountCents: number; slotId: string };
  expect(quote).toMatchObject({ totalCents: 1552, flexibleDiscountCents: 48 });
  expect(quote.slotId).toBeTruthy();
  const summary = page.getByRole("region", { name: "Riepilogo da confermare" });
  await expect(summary).toContainText("Orario flessibile - 3% sconto");
  await expect(summary).toContainText("0,48");
  await expect(summary.getByText(/^Orario:/)).toHaveCount(0);
  await expect(slots.getByRole("radio").first()).toBeChecked();
  await page.reload();
  await expect(timing).toHaveValue("flexible");
  await expect(slots.getByRole("radio").first()).toBeChecked();
  await timing.selectOption({ label: "Appena possibile" });
  await expect(page.getByText(/Prima fascia disponibile:/)).toBeVisible();
  await expect(slots).toHaveCount(0);

  await page.setViewportSize({ width: 320, height: 740 });
  await timing.selectOption({ label: "Scegli orario" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
