import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3941";
const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3942";
const assigned = "https://roma-logo.pizzaos.app";

test.afterEach(async ({ context }) => {
  await context.unrouteAll({ behavior: "ignoreErrors" });
});

async function footerVisible(page: Page) {
  const footer = page.getByRole("contentinfo");
  await footer.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const link = footer.getByRole("link", { name: "PizzaOS", exact: true });
  await expect(link).toHaveAttribute("href", "https://www.pizzaos.app/?utm_source=roma-logo.pizzaos.app&utm_medium=referral&utm_campaign=powered_by&utm_content=client_footer");
  await expect(link).toBeInViewport();
  await expect.poll(() => link.evaluate(element => {
    window.scrollTo(0, document.body.scrollHeight);
    const bounds = element.getBoundingClientRect();
    const top = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return element === top || element.contains(top) ? true : {
      path: location.pathname, padding: getComputedStyle(element.closest("footer")!).padding,
      bounds: bounds.toJSON(), scrollY, scrollHeight: document.body.scrollHeight, coveredBy: top?.outerHTML.slice(0, 200)
    };
  })).toBe(true);
}

test("caricamento ottimizzato, identità del locale e footer su mobile e desktop", async ({ page, context }) => {
  await mkdir(".codex/evidence/store-logo", { recursive: true });
  await context.route(url => url.origin === assigned, async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname.endsWith("/stream")) { await route.abort(); return; }
    const response = await route.fetch({ url: `${client}${url.pathname}${url.search}`,
      headers: { ...await request.allHeaders(), host: url.host }, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${admin}/operazioni/profilo`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption({ label: "Roma" });
  const data = await page.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 1600; canvas.height = 800;
    const ctx = canvas.getContext("2d")!; const image = ctx.createImageData(canvas.width, canvas.height);
    for (let offset = 0; offset < image.data.length; offset += 65536) crypto.getRandomValues(image.data.subarray(offset, Math.min(offset + 65536, image.data.length)));
    for (let offset = 3; offset < image.data.length; offset += 4) image.data[offset] = 255;
    ctx.putImageData(image, 0, 0); return canvas.toDataURL("image/png").split(",")[1];
  });
  const original = Buffer.from(data, "base64");
  expect(original.length).toBeGreaterThan(2 * 1024 * 1024);
  expect(original.length).toBeLessThan(5 * 1024 * 1024);
  const upload = page.waitForResponse(response => response.url().endsWith("/stores/roma/logo-images") && response.request().method() === "POST");
  const save = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await page.getByLabel("Logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: original });
  const uploaded = await upload;
  expect(uploaded.ok()).toBe(true);
  expect(uploaded.request().headers()["content-type"]).toBe("image/webp");
  expect(uploaded.request().postDataBuffer()!.length).toBeLessThan(original.length / 10);
  console.info(JSON.stringify({ originalBytes: original.length, uploadedBytes: uploaded.request().postDataBuffer()!.length }));
  expect((await save).ok()).toBe(true);
  await page.reload();
  const preview = page.getByRole("img", { name: "Roma", exact: true });
  await expect(preview).toHaveJSProperty("complete", true);
  expect(await preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(512);
  expect(await preview.evaluate((image: HTMLImageElement) => image.naturalHeight)).toBe(256);
  await page.screenshot({ path: ".codex/evidence/store-logo/admin.png", fullPage: true });

  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).fill("roma-logo");
  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).blur();
  await expect(page.getByRole("link", { name: "roma-logo.pizzaos.app" })).toBeVisible();
  await page.goto(`${assigned}/ordina`, { waitUntil: "domcontentloaded" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("img", { name: "Roma", exact: true })).toHaveJSProperty("complete", true);
  await expect(page.getByRole("img", { name: "PizzaOS", exact: true })).toHaveCount(0);
  await page.screenshot({ path: ".codex/evidence/store-logo/client-mobile.png", fullPage: true });
  await footerVisible(page);

  for (const path of ["/accesso", "/ordina/ordini", "/ordina/profilo", "/ordina/carrello", "/ordina/checkout", "/ordina/gruppo"]) {
    await page.goto(`${assigned}${path}`, { waitUntil: "domcontentloaded" });
    await footerVisible(page);
    if (path === "/accesso") await expect(page.getByRole("img", { name: "Roma", exact: true })).toBeVisible();
  }
  await page.goto(`${assigned}/ordina`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.goto(`${assigned}/ordina/carrello`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("complementary", { name: "Riepilogo ordine" })).toBeVisible();
  await footerVisible(page);
  await page.screenshot({ path: ".codex/evidence/store-logo/cart-footer.png" });
  await page.goto(`${assigned}/ordina/checkout`, { waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("checkout-dock")).toBeVisible();
  await footerVisible(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await footerVisible(page);

  await page.goto(`${admin}/operazioni/profilo`, { waitUntil: "domcontentloaded" });
  const removed = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Rimuovi logo" }).click();
  expect((await removed).ok()).toBe(true);
  await page.goto(`${assigned}/ordina`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("img", { name: "PizzaOS", exact: true })).toBeVisible();
  await page.goto(`${assigned}/accesso`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("img", { name: "PizzaOS", exact: true })).toBeVisible();
});
