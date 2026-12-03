import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3962";
const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3961";

test("salva il Profilo e presenta le informazioni al cliente e all'ospite su desktop e mobile", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption({ label: "Roma" });
  for (const [label, value] of [
    ["Avviso informativo", "Ingresso dal cortile"], ["Sito web", "https://example.test/locale"],
    ["Facebook", "https://facebook.com/example"], ["Instagram", "https://instagram.com/example"],
    ["Informazioni sugli allergeni", "Chiedi al personale informazioni sugli allergeni."],
    ["Servizi disponibili", "Ritiro in sede e consegna a domicilio"], ["Metodi di pagamento", "Carta e contanti"]
  ]) {
    const field = page.getByLabel(label, { exact: true });
    await field.fill(value);
    const saved = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT", { timeout: 20_000 });
    await field.press("Tab");
    expect((await saved).ok()).toBe(true);
  }
  await page.reload();
  await expect(page.getByLabel("Avviso informativo", { exact: true })).toHaveValue("Ingresso dal cortile");
  await page.goto(`${client}/ordina`, { waitUntil: "domcontentloaded" });
  const information = page.getByRole("link", { name: "Informazioni sul locale", exact: true });
  const profile = page.getByRole("link", { name: "Apri profilo", exact: true });
  await expect(information).toBeVisible();
  await expect(profile).toBeVisible();
  const infoBox = await information.boundingBox();
  const profileBox = await profile.boundingBox();
  expect(infoBox!.x + infoBox!.width).toBeLessThan(profileBox!.x);
  await information.click();
  await expect(page).toHaveURL(/\/ordina\/informazioni\?sede=roma/);
  await expect(page.getByRole("heading", { name: "Roma", exact: true })).toBeVisible();
  await expect(page.getByText("Ingresso dal cortile", { exact: true })).toBeVisible();
  await expect(page.getByText("Ritiro in sede e consegna a domicilio", { exact: true })).toBeVisible();
  await expect(page.getByText("Carta e contanti", { exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Allergeni" }).click();
  await expect(page.getByText("Chiedi al personale informazioni sugli allergeni.", { exact: true })).toBeVisible();
  await mkdir(".codex/evidence/store-information", { recursive: true });
  await page.screenshot({ path: ".codex/evidence/store-information/desktop.png", fullPage: true });
  await context.clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${client}/ordina`, { waitUntil: "domcontentloaded" });
  await expect(information).toBeVisible();
  await expect(profile).toHaveCount(0);
  await information.click();
  await expect(page.getByText("Ingresso dal cortile", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sito web/ })).toHaveAttribute("href", "https://example.test/locale");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: ".codex/evidence/store-information/mobile.png", fullPage: true });
  await page.getByRole("link", { name: "Torna al menu" }).click();
  await expect(information).toBeVisible();
});
