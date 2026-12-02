import { expect, test } from "./fixture";
import type { IndividualStore } from "@pizzaos/domain";
const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";

test("la card compatta apre il dettaglio da descrizione, prezzo, spazio e tastiera", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/pilot/v1/pilot/stores/roma", async route => {
    const response = await route.fetch();
    const store: IndividualStore = await response.json();
    await route.fulfill({ response, json: { ...store, products: store.products.map(product => ({ ...product, allergens: [] })) } });
  });
  await page.goto(`${clientOrigin}/ordina`);
  const trigger = page.getByRole("button", { name: "Aggiungi Pizza", exact: true });
  const card = page.getByRole("article").filter({ has: trigger });
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveText("Pizza");
  expect(await trigger.evaluate(element => getComputedStyle(element).color)).not.toBe("rgb(255, 255, 255)");
  const heading = card.getByRole("heading", { name: "Pizza", exact: true });
  const price = heading.locator("strong");
  const titleBox = await trigger.boundingBox();
  const priceBox = await price.boundingBox();
  expect(titleBox).not.toBeNull();
  expect(priceBox).not.toBeNull();
  expect(Math.abs(titleBox!.y - priceBox!.y)).toBeLessThan(5);
  expect(priceBox!.x).toBeGreaterThan(titleBox!.x + titleBox!.width);
  const cardBox = await card.boundingBox();
  expect(cardBox!.height).toBeLessThan(110);
  await card.screenshot({ path: testInfo.outputPath("menu-card-mobile.png") });
  const dialog = page.getByRole("dialog", { name: "Pizza", exact: true });
  async function confirmProduct() {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await expect(dialog.getByRole("status", { name: "Quantità Pizza", exact: true })).toHaveText("1");
    await dialog.getByRole("button", { name: "Aggiungi", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  await trigger.click();
  await expect(dialog).toBeVisible();
  const header = dialog.locator("header");
  const footer = dialog.locator("footer");
  await expect(header).toHaveCSS("border-bottom-width", "0px");
  await expect(footer).toHaveCSS("border-top-width", "1px");
  const headerBox = await header.boundingBox();
  const footerBox = await footer.boundingBox();
  expect(Math.abs(footerBox!.y - headerBox!.y - headerBox!.height)).toBeLessThan(1);
  await dialog.getByRole("button", { name: "Chiudi personalizzazione" }).click();
  await expect(page.getByRole("link", { name: /^Carrello/ })).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => {
    const raw = localStorage.getItem("pizzaos.individual-cart.v1");
    const draft = raw ? JSON.parse(raw) as { cart: { lines: unknown[] } } : null;
    return draft?.cart.lines.length ?? 0;
  })).toBe(0);
  const descriptionBox = await card.getByText("Pizza del pilota", { exact: true }).boundingBox();
  await card.click({ position: { x: descriptionBox!.x - cardBox!.x + 10, y: descriptionBox!.y - cardBox!.y + 5 } });
  await confirmProduct();
  await card.click({ position: { x: priceBox!.x - cardBox!.x + 5, y: priceBox!.y - cardBox!.y + 5 } });
  await confirmProduct();
  await card.click({ position: { x: cardBox!.width - 22, y: cardBox!.height - 12 } });
  await confirmProduct();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await confirmProduct();
  await page.keyboard.press("Space");
  await confirmProduct();
  await page.getByRole("link", { name: /^Carrello/ }).click();
  await page.getByRole("link", { name: /Vai al checkout/ }).click();
  const verify = page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true });
  await expect(verify).toBeEnabled();
  const [response] = await Promise.all([
    page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST"),
    verify.click()
  ]);
  expect(response.ok(), await response.text()).toBe(true);
  expect((await response.json()).totalCents).toBe(4000);
});

test("il gruppo conferma più porzioni dalla scheda senza note cucina", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina/gruppo`);
  await expect(page.getByLabel("Link invito", { exact: true })).toHaveValue(/#invito=/);
  await page.getByRole("link", { name: "Sfoglia il menu →", exact: true }).click();
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Pizza", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
  await dialog.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
  await dialog.getByRole("button", { name: "Diminuisci quantità Pizza", exact: true }).click();
  await expect(dialog.getByRole("status", { name: "Quantità Pizza", exact: true })).toHaveText("2");
  await expect(dialog.locator("footer strong")).toHaveText(/16,00/);
  const price = await dialog.locator("footer strong").boundingBox();
  const counter = await dialog.getByRole("group", { name: "Quantità Pizza", exact: true }).boundingBox();
  expect(counter!.x).toBeGreaterThan(price!.x + price!.width);
  expect(Math.abs(counter!.y - price!.y)).toBeLessThan(30);
  expect(await dialog.evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(255, 255, 255)");
  await dialog.screenshot({ path: testInfo.outputPath("simple-product-quantity-mobile.png") });
  await dialog.getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("link", { name: /^Carrello/ }).click();
  await expect(page.getByLabel("Le mie scelte").getByRole("button", { name: "Aumenta quantità Pizza di Alice", exact: true })).toBeVisible();
  await expect(page.getByLabel("Le mie scelte").getByRole("textbox", { name: "Note per Pizza di Alice", exact: true })).toHaveValue("");
  await expect(page.getByLabel("Le mie scelte").getByRole("article").filter({ has: page.getByRole("button", { name: "Aumenta quantità Pizza di Alice", exact: true }) }).locator("span[aria-live=polite]")).toHaveText("2");
});
