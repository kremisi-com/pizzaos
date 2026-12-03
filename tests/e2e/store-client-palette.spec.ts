import { expect, test, type Locator } from "@playwright/test";
import type { IndividualStore } from "@pizzaos/domain";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL!;
const client = process.env.PIZZAOS_E2E_CLIENT_URL!;
const path = "/api/pilot/v1/pilot/stores/roma";
const palette = { primary: "#224488", secondary: "#773355" };

async function theme(element: Locator, primary: string, secondary: string) {
  await expect(element).toBeVisible();
  await expect.poll(() => element.evaluate(node => ({
    primary: getComputedStyle(node).getPropertyValue("--pizzaos-color-primary").trim().toUpperCase(),
    secondary: getComputedStyle(node).getPropertyValue("--pizzaos-color-secondary").trim().toUpperCase(),
  }))).toEqual({ primary: primary.toUpperCase(), secondary: secondary.toUpperCase() });
}

test("il Profilo salva la palette, il client la conserva dopo reload e la isola per sede fino al reset", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption({ label: "Roma" });
  for (const [label, value] of [["Colore primario", palette.primary], ["Colore secondario", palette.secondary]]) {
    const saving = page.waitForResponse(response => response.url().endsWith(`${path}/profile`) && response.request().method() === "PUT");
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(label, { exact: true }).blur();
    const response = await saving;
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.reload();
  await expect(page.getByLabel("Colore primario", { exact: true })).toHaveValue(palette.primary);
  await expect(page.getByLabel("Colore secondario", { exact: true })).toHaveValue(palette.secondary);
  const saved = await context.request.get(`${admin}${path}`);
  expect(saved.ok()).toBe(true);
  expect((await saved.json() as IndividualStore).clientPalette).toEqual(palette);
  await page.getByLabel("Colore primario", { exact: true }).scrollIntoViewIfNeeded();
  await page.getByRole("region", { name: "Colori del client", exact: true }).screenshot({ path: testInfo.outputPath("profilo-palette.png") });

  const customer = await context.newPage();
  await customer.setViewportSize({ width: 390, height: 844 });
  await customer.goto(`${client}/ordina`, { waitUntil: "domcontentloaded" });
  await customer.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
  const pizza = customer.getByRole("button", { name: "Aggiungi Pizza", exact: true });
  await theme(pizza, palette.primary, palette.secondary);
  await pizza.click();
  const dialog = customer.getByRole("dialog");
  await theme(dialog.getByRole("button", { name: "Aggiungi", exact: true }), palette.primary, palette.secondary);
  await dialog.getByRole("button", { name: "Aggiungi", exact: true }).click();
  const cart = customer.getByRole("link", { name: /^Carrello/ });
  await theme(cart, palette.primary, palette.secondary);
  await expect(cart).toHaveCSS("background-color", "rgb(119, 51, 85)");
  await customer.reload();
  await theme(pizza, palette.primary, palette.secondary);
  await customer.screenshot({ path: testInfo.outputPath("client-palette-mobile.png"), fullPage: true });
  await cart.click();
  await theme(customer.getByRole("link", { name: /Vai al checkout/ }), palette.primary, palette.secondary);
  await customer.goto(`${client}/ordina`, { waitUntil: "domcontentloaded" });
  await customer.getByLabel("Scegli la sede").selectOption({ label: "Napoli" });
  await theme(customer.getByRole("button", { name: "Aggiungi Marinara", exact: true }), "#B74424", "#0A384F");
  await customer.reload();
  await theme(customer.getByRole("button", { name: "Aggiungi Marinara", exact: true }), "#B74424", "#0A384F");
  await customer.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
  await theme(pizza, palette.primary, palette.secondary);

  const resetting = page.waitForResponse(response => response.url().endsWith(`${path}/profile`) && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Ripristina colori PizzaOS", exact: true }).click();
  const reset = await resetting;
  expect(reset.ok(), await reset.text()).toBe(true);
  expect((await reset.json() as IndividualStore).clientPalette).toBeNull();
  await customer.reload();
  await theme(pizza, "#B74424", "#0A384F");
  await page.reload();
  await expect(page.getByLabel("Colore primario", { exact: true })).toHaveValue("#B74424");
  await expect(page.getByLabel("Colore secondario", { exact: true })).toHaveValue("#0A384F");
});

test("bianco e giallo mantengono leggibili azioni, carrello e navigazione attiva", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption({ label: "Roma" });
  for (const [label, value] of [["Colore primario", "#FFFFFF"], ["Colore secondario", "#FFFF00"]]) {
    const saving = page.waitForResponse(response => response.url().endsWith(`${path}/profile`) && response.request().method() === "PUT");
    await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByLabel(label, { exact: true }).blur();
    const response = await saving;
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.getByLabel("Colore primario", { exact: true }).scrollIntoViewIfNeeded();
  await page.getByRole("region", { name: "Colori del client", exact: true }).screenshot({ path: testInfo.outputPath("profilo-palette-chiare.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${client}/ordina`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
  await theme(page.getByRole("button", { name: "Aggiungi Pizza", exact: true }), "#FFFFFF", "#FFFF00");
  const browse = page.getByRole("link", { name: "Sfoglia il menu", exact: true });
  await expect(browse).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(browse).toHaveCSS("color", "rgb(0, 0, 0)");
  const active = page.getByRole("button", { name: "Ordina", exact: true });
  await expect(active).toHaveCSS("color", "rgb(0, 0, 0)");
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  const add = page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true });
  await expect(add).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(add).toHaveCSS("color", "rgb(0, 0, 0)");
  await page.screenshot({ path: testInfo.outputPath("dialog-bianco.png"), fullPage: true });
  await add.click();
  const cart = page.getByRole("link", { name: /^Carrello/ });
  await expect(cart).toHaveCSS("background-color", "rgb(255, 255, 0)");
  await expect(cart).toHaveCSS("color", "rgb(0, 0, 0)");
  await page.screenshot({ path: testInfo.outputPath("menu-bianco-carrello-giallo.png"), fullPage: true });
  await page.reload();
  await expect(page.getByRole("link", { name: /^Carrello/ })).toHaveCSS("color", "rgb(0, 0, 0)");
});
