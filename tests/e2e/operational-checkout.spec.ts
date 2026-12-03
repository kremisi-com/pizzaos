import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import type { IndividualCart } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3921";
const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
  { productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotta" },
] };

async function openCheckout(page: Page, draft = cart) {
  await page.goto(`${origin}/ordina`);
  await page.evaluate(value => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: value })), draft);
  await page.goto(`${origin}/ordina/checkout`);
  await expect(page.getByRole("radio", { name: draft.mode === "pickup" ? "Ritiro in pizzeria" : "Consegna a domicilio" })).toBeChecked();
}

test("totale e prossimo passo restano fissi e il contenuto finale è raggiungibile", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await openCheckout(page);
  const dock = page.getByTestId("checkout-dock");
  await expect(dock.getByText("Totale stimato", { exact: true })).toBeVisible();
  await expect(dock.getByText(/16,00\s*€/)).toBeVisible();
  await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
  const summary = page.getByRole("region", { name: "Riepilogo da confermare", exact: true });
  await expect(summary).toBeFocused();
  await expect(page.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toBeDisabled();
  await expect(dock).toContainText(/Inserisci il telefono/);
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill("3331234567");
  await expect(page.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toBeEnabled();
  await mkdir(".codex/evidence", { recursive: true });
  for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    if (viewport.width === 390) await page.screenshot({ path: ".codex/evidence/checkout-aligned-start-mobile.png" });
    const before = await dock.boundingBox();
    const navigation = page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) });
    const navBox = await navigation.boundingBox();
    if (!before || !navBox) throw new Error("Riepilogo o navbar senza dimensioni");
    expect(before.x).toBeGreaterThanOrEqual(0);
    expect(before.x + before.width).toBeLessThanOrEqual(viewport.width);
    expect(before.y).toBeGreaterThan(0);
    expect(before.y + before.height).toBeLessThanOrEqual(navBox.y);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => (await dock.boundingBox())?.y).toBeCloseTo(before.y, 0);
    const summaryBox = await summary.boundingBox();
    if (!summaryBox) throw new Error("Riepilogo senza dimensioni");
    expect(summaryBox.y + summaryBox.height).toBeLessThanOrEqual(before.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `.codex/evidence/checkout-aligned-${viewport.width}x${viewport.height}.png` });
  }
  await page.getByRole("textbox", { name: "Note per l'ordine", exact: true }).fill("Citofono 4");
  await expect(dock).toContainText(/Verifica nuovamente/);
  await expect(dock.getByText("Totale stimato", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
  await expect(summary).toBeFocused();
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  await expect(page.getByRole("link", { name: "Segui l'ordine", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Consegna e pagamento", exact: true })).toHaveCount(0);
  await expect(page.getByText("Il ristorante deve ancora accettarlo.", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Il carrello è vuoto. Scegli dal menu.", { exact: true })).toHaveCount(0);
  for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 740 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    const confirmation = page.getByRole("main", { name: "Ordine inviato", exact: true });
    const footer = page.getByRole("contentinfo");
    await expect(confirmation).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(footer).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("link", { name: "Menu", exact: true })).toBeInViewport({ ratio: 1 });
    const footerLink = await footer.getByRole("link", { name: "PizzaOS", exact: true }).boundingBox();
    const navigation = await page.getByRole("navigation").boundingBox();
    if (!footerLink || !navigation) throw new Error("Footer o navbar senza dimensioni");
    expect(footerLink.y + footerLink.height).toBeLessThan(navigation.y - 16);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight)).toBe(true);
    await page.screenshot({ path: `.codex/evidence/order-confirmation-${viewport.width}x${viewport.height}.png`, fullPage: true });
  }
  await expect(dock).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "I tuoi ordini", exact: true })).toHaveCount(0);
});

test("l'ospite verifica il totale e la consegna richiede un indirizzo selezionato", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCheckout(page);
  const dock = page.getByTestId("checkout-dock");
  await expect(dock.getByRole("link", { name: "Accedi per completare l'ordine", exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Consegna a domicilio", exact: true }).check();
  await expect(page.getByRole("combobox", { name: "Indirizzo completo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true })).toBeDisabled();
  await expect(dock).toContainText(/indirizzo completo/);
  await page.getByRole("radio", { name: "Ritiro in pizzeria", exact: true }).check();
  await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeFocused();
  await expect(dock.getByText("Totale", { exact: true })).toBeVisible();
  await expect(dock.getByRole("link", { name: "Accedi per completare l'ordine", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Conferma e/ })).toHaveCount(0);
});


test("indirizzo fuori zona: errore rosso e ritorno automatico alla modalità", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openCheckout(page, { ...cart, mode: "delivery", address: { text: "Via Roma 10, Milano", latitude: 45.46, longitude: 9.19 } });
  const choices = page.getByRole("group", { name: "Modalità", exact: true });
  const dock = page.getByTestId("checkout-dock");
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill("3331234567");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(choices).not.toBeInViewport();
  await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
  await expect(choices).toBeFocused();
  await expect(choices).toBeInViewport({ ratio: 1 });
  const error = dock.getByText(/fuori dalla zona di consegna/);
  await expect(error).toBeVisible();
  await expect(error).toHaveCSS("color", "rgb(185, 28, 28)");
  await expect(page.getByRole("radio", { name: "Consegna a domicilio", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Ritiro in pizzeria", exact: true }).check();
  await expect(dock.getByText(/fuori dalla zona/)).toHaveCount(0);
  await page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true }).click();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeFocused();
});


test("coupon non applicabile: verifica al clic, errore sotto il campo e rimozione", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openCheckout(page);
  const input = page.getByLabel("Codici coupon");
  await input.fill("INESISTENTE");
  await page.getByRole("button", { name: "Applica coupon" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "Coupon non applicabile" });
  await expect(alert).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(alert).toHaveCSS("color", "rgb(185, 28, 28)");
  expect(await input.getAttribute("aria-describedby")).toBe(await alert.getAttribute("id"));
  await expect(page.getByRole("button", { name: "Conferma e invia ordine" })).toHaveCount(0);
  await input.fill("");
  await page.getByRole("button", { name: "Applica coupon" }).click();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare" })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(input).toHaveAttribute("aria-invalid", "false");
});
