import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import type { IndividualCart, IndividualStore } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3921";
const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
  { productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotta" },
] };

async function openCheckout(page: Page, draft = cart) {
  await page.goto(`${origin}/ordina`);
  await page.evaluate(value => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: value })), draft);
  await page.goto(`${origin}/ordina/checkout`);
  await page.getByRole("button", { name: "Conferma gli aggiornamenti", exact: true }).click();
  await expect(page.getByRole("radio", { name: draft.mode === "pickup" ? "Ritiro in pizzeria" : "Consegna a domicilio" })).toBeChecked();
}

test("corregge la quantità dal conflitto reale e verifica prima della conferma", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin, httpOnly: true, sameSite: "Lax" }]);
  const endpoint = `${origin}/api/pilot/v1/pilot/stores/roma`;
  const read = await page.request.get(endpoint);
  expect(read.ok()).toBe(true);
  const original = await read.json() as IndividualStore;
  const configured = await page.request.put(endpoint, { headers: { origin }, data: {
    ...original,
    ingredients: [...original.ingredients, { id: "availability-dough", name: original.ingredients[0]!.name, stock: 1 }],
    products: [...original.products, { ...original.products[0]!, id: "availability-pizza", ingredients: { "availability-dough": 1 } }]
  } });
  expect(configured.ok()).toBe(true);
  try {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
    await page.setViewportSize({ width: 390, height: 844 });
    let submissions = 0;
    page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/checkouts")) submissions++; });
    const excess = { ...cart, lines: [{ ...cart.lines[0]!, productId: "availability-pizza", quantity: 3 }] };
    const conflict = page.waitForResponse(response => response.url().endsWith("/quote") && response.status() === 409);
    await openCheckout(page, excess);
    const details = await (await conflict).json();
    expect(details).toMatchObject({ code: "inventory_changed", availability: { issues: [{ availableQuantity: 1, requestedQuantity: 3 }] } });
    const remove = page.getByRole("button", { name: "Rimuovi 2 Pizza", exact: true });
    await expect(remove).toBeVisible();
    await expect(page.getByRole("button", { name: "Riprova caricamento" })).toHaveCount(0);
    const confirm = page.getByRole("button", { name: "Conferma e invia ordine", exact: true });
    await expect(confirm).toBeDisabled();
    await mkdir(".codex/evidence", { recursive: true });
    await page.screenshot({ path: ".codex/evidence/checkout-availability-mobile.png", fullPage: true });
    await remove.click();
    await expect(confirm).toBeEnabled();
    await expect(remove).toHaveCount(0);
    expect(submissions).toBe(0);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "{}").cart);
    expect(saved).toEqual({ ...excess, priceToken: expect.any(String), lines: [{ ...excess.lines[0]!, quantity: 1 }] });
    await confirm.click();
    await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true, level: 1 })).toBeVisible();
    expect(submissions).toBe(1);
  } finally {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin, httpOnly: true, sameSite: "Lax" }]);
    const current = await (await page.request.get(endpoint)).json() as IndividualStore;
    const restored = await page.request.put(endpoint, { headers: { origin }, data: { ...current,
      // Keep stock records referenced by the order just confirmed; restore the published product list.
      products: original.products } });
    expect(restored.ok()).toBe(true);
  }
});

test("un solo clic invia anche con proprietà del preventivo riordinate", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  let quotes = 0;
  let checkouts = 0;
  page.on("request", request => { if (request.method() === "POST" && request.url().endsWith("/checkouts")) checkouts++; });
  await page.route("**/api/pilot/v1/pilot/quote", async route => {
    const response = await route.fetch();
    const quote: unknown = await response.json();
    quotes++;
    // Equivalent JSON from different service/storage paths must not require another confirmation.
    const json: unknown = JSON.parse(JSON.stringify(quote, (_key, value: unknown) => quotes > 1 && value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).reverse()) : value));
    await route.fulfill({ response, json });
  });
  await openCheckout(page);
  const confirm = page.getByRole("button", { name: "Conferma e invia ordine", exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true, level: 1 })).toBeVisible();
  expect(checkouts).toBe(1);
  await expect(confirm).toHaveCount(0);
});

test("totale e prossimo passo restano fissi e il contenuto finale è raggiungibile", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await openCheckout(page);
  const dock = page.getByTestId("checkout-dock");
  await expect(page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true })).toHaveCount(0);
  const summary = page.getByRole("region", { name: "Riepilogo da confermare", exact: true });
  await expect(summary).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Telefono", exact: true })).toHaveCount(0);
  await expect(dock).not.toContainText(/Completa il telefono/);
  await expect(page.getByText(/3331234567/)).toBeVisible();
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
  await expect(page.getByRole("textbox", { name: "Note per l'ordine", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toBeEnabled();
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

test("l'ospite vede solo accesso e conserva le scelte di consegna", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCheckout(page);
  const dock = page.getByTestId("checkout-dock");
  const login = dock.getByRole("link", { name: "Accedi per completare l'ordine", exact: true });
  await expect(login).toBeVisible();
  await expect(login).toHaveAttribute("href", "/accesso?ritorno=%2Fordina%2Fcheckout%3Fsede%3Droma");
  await page.getByRole("radio", { name: "Consegna a domicilio", exact: true }).check();
  await expect(page.getByRole("combobox", { name: "Indirizzo completo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verifica disponibilità e totale", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Conferma e/ })).toHaveCount(0);
  await expect(login).toBeVisible();
});

test("la posizione compila via e civico e aggiorna il preventivo di consegna", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await context.grantPermissions(["geolocation"], { origin });
  await context.setGeolocation({ latitude: 41.901, longitude: 12.501, accuracy: 10 });
  await page.setViewportSize({ width: 390, height: 844 });
  await openCheckout(page);
  const button = page.getByRole("button", { name: "Usa La Mia Posizione", exact: true });
  await expect(button).toHaveCount(0);
  await page.getByRole("radio", { name: "Consegna a domicilio", exact: true }).check();
  await expect(button).toBeVisible();
  const input = page.getByRole("combobox", { name: "Indirizzo completo" });
  await expect(input).toHaveValue("");
  const address = { text: "Via Verdi 10, Roma", latitude: 41.902, longitude: 12.502 };
  const lookup = page.waitForResponse(response => response.url().endsWith("/roma/delivery-address-location"));
  const quote = page.waitForResponse(response => response.url().endsWith("/quote")
    && response.request().postDataJSON().cart?.address?.text === address.text);
  await button.click();
  const locationResponse = await lookup;
  expect(locationResponse.status()).toBe(200);
  expect(locationResponse.request().postDataJSON()).toEqual({ latitude: 41.901, longitude: 12.501 });
  expect(await locationResponse.json()).toEqual(address);
  await expect(input).toHaveValue(address.text);
  const response = await quote;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ deliveryCents: 200 });
  await expect(page.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toBeEnabled();
  await expect(input).toBeEditable();
});


test("indirizzo fuori zona: errore rosso e ritorno automatico alla modalità", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openCheckout(page, { ...cart, mode: "delivery", address: { text: "Via Roma 10, Milano", latitude: 45.46, longitude: 9.19 } });
  const choices = page.getByRole("group", { name: "Modalità", exact: true });
  const dock = page.getByTestId("checkout-dock");
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await expect(choices).toBeFocused();
  await expect(choices).toBeInViewport({ ratio: 1 });
  const error = dock.getByText(/fuori dalla zona di consegna/);
  await expect(error).toBeVisible();
  await expect(error).toHaveCSS("color", "rgb(185, 28, 28)");
  await expect(page.getByRole("radio", { name: "Consegna a domicilio", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Ritiro in pizzeria", exact: true }).check();
  await expect(dock.getByText(/fuori dalla zona/)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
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
  await expect(page.getByRole("button", { name: "Conferma e invia ordine" })).toBeDisabled();
  await input.fill("");
  await page.getByRole("button", { name: "Applica coupon" }).click();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare" })).toBeVisible();
  await expect(alert).toHaveCount(0);
  await expect(input).toHaveAttribute("aria-invalid", "false");
});


test("la tastiera simulata lascia liberi i suggerimenti e la card torna alla chiusura", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/delivery-address-search", route => route.fulfill({ json: Array.from({ length: 5 }, (_, index) => ({
    kind: "address", text: `Via Alessandro Manzoni ${index + 1}, Gallarate`, latitude: 45.66, longitude: 8.79
  })) }));
  await openCheckout(page, { ...cart, mode: "delivery" });
  const dock = page.getByTestId("checkout-dock");
  const input = page.getByRole("combobox", { name: "Indirizzo completo" });
  await expect(dock).toBeVisible();
  await input.fill("Via Manzoni 5 Gallarate");
  await expect(page.getByRole("listbox", { name: "Indirizzi suggeriti" }).getByRole("option")).toHaveCount(5);
  await page.setViewportSize({ width: 390, height: 420 });
  await expect(dock).toBeHidden();
  const last = page.getByRole("option", { name: "Via Alessandro Manzoni 5, Gallarate", exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await last.click();
  await expect(input).toHaveValue("Via Alessandro Manzoni 5, Gallarate");
  await expect(dock).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(dock).toBeVisible();
});
