import { expect, test } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3942";
const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3941";
const assigned = "https://roma-logo.pizzaos.app";

test.afterEach(async ({ context }) => {
  await context.unrouteAll({ behavior: "ignoreErrors" });
});

test("sceglie sfondo, trascina e ingrandisce il crop, poi lo ritrova nel client", async ({ page, context }) => {
  await mkdir(".codex/evidence/logo-presentation", { recursive: true });
  await context.route(url => url.origin === assigned, async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname.endsWith("/stream")) { await route.abort(); return; }
    const response = await route.fetch({ url: `${client}${url.pathname}${url.search}`,
      headers: { ...await request.allHeaders(), host: url.host }, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption({ label: "Roma" });
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas"); canvas.width = 480; canvas.height = 320;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ea6b25"; context.fillRect(0, 0, 160, 320);
    context.fillStyle = "#003d59"; context.fillRect(320, 0, 160, 320);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const initialSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await page.getByLabel("Logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  expect((await initialSave).ok()).toBe(true);
  const colorSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await page.getByLabel("Codice colore dello sfondo", { exact: true }).fill("#6c1481");
  await page.getByLabel("Codice colore dello sfondo", { exact: true }).blur();
  expect((await colorSave).ok()).toBe(true);
  await page.getByRole("button", { name: "Ritaglia immagine", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Ritaglia immagine", exact: true });
  await expect(editor.getByRole("button", { name: "Applica ritaglio", exact: true })).toBeEnabled({ timeout: 60_000 });
  const zoom = editor.getByRole("slider", { name: "Zoom", exact: true });
  await zoom.focus();
  for (let index = 0; index < 10; index++) await zoom.press("ArrowRight");
  await expect(zoom).toHaveValue("2");
  const frame = editor.getByRole("group", { name: "Anteprima ritaglio logo", exact: true });
  const box = await frame.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 30, box!.y + box!.height / 2 + 15, { steps: 5 });
  await page.mouse.up();
  await page.screenshot({ path: ".codex/evidence/logo-presentation/admin-editor.png" });
  const cropSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT" && response.request().postDataJSON().logoCrop?.zoom === 2);
  await editor.getByRole("button", { name: "Applica ritaglio", exact: true }).click();
  const saved = await cropSave; expect(saved.ok()).toBe(true);
  const crop = saved.request().postDataJSON().logoCrop as { x: number; y: number; zoom: number };
  expect(crop.zoom).toBe(2); expect(crop.x).toBeLessThan(.5); expect(crop.y).toBeLessThan(.5);
  await page.reload();
  await expect(page.getByLabel("Codice colore dello sfondo", { exact: true })).toHaveValue("#6c1481");
  await page.getByRole("button", { name: "Ritaglia immagine", exact: true }).click();
  await expect(zoom).toHaveValue("2");
  await zoom.press("End");
  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Ritaglia immagine", exact: true }).click();
  await expect(zoom).toHaveValue("2");
  await expect(editor.getByRole("button", { name: "Applica ritaglio", exact: true })).toBeEnabled();
  const mobileDialog = await editor.boundingBox();
  expect(mobileDialog!.x).toBeGreaterThanOrEqual(0);
  expect(mobileDialog!.x + mobileDialog!.width).toBeLessThanOrEqual(391);
  await page.screenshot({ path: ".codex/evidence/logo-presentation/admin-editor-mobile.png" });
  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  const siteSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT" && response.request().postDataJSON().orderingSubdomain === "roma-logo");
  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).fill("roma-logo");
  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).blur();
  expect((await siteSave).ok()).toBe(true);
  const site = await context.request.get("http://127.0.0.1:3944/v1/pilot/ordering-site", { headers: {
    "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-origin": assigned
  } });
  expect(await site.json()).toMatchObject({ storeId: "roma", logoBackgroundColor: "#6c1481", logoCrop: crop });
  const storefront = await context.request.get(`${client}/api/pilot/v1/pilot/stores`, { headers: { host: new URL(assigned).host } });
  expect(await storefront.json()).toEqual([expect.objectContaining({ id: "roma", logoBackgroundColor: "#6c1481", logoCrop: crop })]);
  await page.goto(`${assigned}/ordina`, { waitUntil: "domcontentloaded" });
  const logo = page.getByRole("img", { name: "Roma", exact: true });
  await expect(logo).toBeVisible({ timeout: 60_000 });
  const paint = await logo.evaluate(element => ({
    fit: getComputedStyle(element).objectFit,
    transform: getComputedStyle(element).transform,
    background: getComputedStyle(element.closest("div")!).backgroundColor,
    width: element.closest("div")!.getBoundingClientRect().width,
    height: element.closest("div")!.getBoundingClientRect().height
  }));
  expect(paint).toMatchObject({ fit: "cover", transform: "matrix(2, 0, 0, 2, 0, 0)", background: "rgb(108, 20, 129)", width: 184, height: 63 });
  await mkdir(".codex/evidence/logo-presentation", { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(logo).toHaveJSProperty("complete", true);
  await page.screenshot({ path: ".codex/evidence/logo-presentation/client-mobile.png" });
  await page.goto(`${assigned}/accesso`, { waitUntil: "domcontentloaded" });
  await expect(logo).toBeVisible();
  await expect(logo).toHaveCSS("object-fit", "cover");
  await expect(logo).toHaveCSS("transform", "matrix(2, 0, 0, 2, 0, 0)");
});
