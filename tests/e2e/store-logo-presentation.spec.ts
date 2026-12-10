import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3942";
const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3941";
const assigned = "https://roma-logo.pizzaos.app";

async function uploadLogo(page: Page, width: number, height: number) {
  const encoded = await page.evaluate(({ width, height }) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#ea6b25";
    context.fillRect(0, 0, width / 3, height);
    context.fillStyle = "#003d59";
    context.fillRect(width * 2 / 3, 0, width / 3, height);
    return canvas.toDataURL("image/png").split(",")[1];
  }, { width, height });
  const save = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await page.getByLabel("Logo", { exact: true }).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(encoded, "base64") });
  expect((await save).ok()).toBe(true);
}

test.afterEach(async ({ context }) => {
  await context.unrouteAll({ behavior: "ignoreErrors" });
});

test("sceglie sfondo, riduce e trascina il logo, poi ritrova il ritaglio nel client", async ({ page, context }) => {
  await mkdir(".codex/evidence/logo-presentation", { recursive: true });
  await context.route(url => url.origin === assigned, async route => {
    const request = route.request(); const url = new URL(request.url());
    if (url.pathname.endsWith("/stream")) { await route.abort(); return; }
    const response = await route.fetch({ url: `${client}${url.pathname}${url.search}`,
      headers: { ...await request.allHeaders(), host: url.host }, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo?sede=roma`, { waitUntil: "domcontentloaded" });
  const editor = page.getByRole("dialog", { name: "Ritaglia immagine", exact: true });
  const zoom = editor.getByRole("slider", { name: "Zoom", exact: true });
  const frame = editor.getByRole("group", { name: "Anteprima ritaglio logo", exact: true });
  const image = frame.getByRole("img", { name: "Roma", exact: true });
  const edit = page.getByRole("button", { name: "Ritaglia immagine", exact: true });
  const apply = editor.getByRole("button", { name: "Applica ritaglio", exact: true });
  for (const [width, height] of [[320, 320], [96, 480], [480, 96]]) {
    await uploadLogo(page, width, height);
    await edit.click();
    await expect(apply).toBeEnabled({ timeout: 60_000 });
    await zoom.press("Home");
    await expect(frame).toHaveCSS("background-image", /^repeating-linear-gradient\(135deg/);
    const [frameBox, imageBox] = await Promise.all([frame.boundingBox(), image.boundingBox()]);
    if (!frameBox || !imageBox) throw new Error("Geometria dell'anteprima assente");
    expect(imageBox.width / imageBox.height).toBeCloseTo(width / height, 2);
    expect(Math.min(imageBox.width / frameBox.width, imageBox.height / frameBox.height)).toBeCloseTo(.25, 2);
    await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  }
  await uploadLogo(page, 480, 320);
  const colorSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await page.getByLabel("Codice colore dello sfondo", { exact: true }).fill("#6c1481");
  await page.getByLabel("Codice colore dello sfondo", { exact: true }).blur();
  expect((await colorSave).ok()).toBe(true);
  await edit.click();
  await expect(apply).toBeEnabled({ timeout: 60_000 });
  await expect(zoom).toHaveValue("1");
  await expect(frame).toHaveCSS("background-image", "none");
  await zoom.press("Home");
  await expect(zoom).toHaveValue("0.25");
  await expect(frame).toHaveCSS("background-image", /^repeating-linear-gradient\(135deg/);
  await expect(image).toHaveCSS("background-color", "rgb(108, 20, 129)");
  const box = await frame.boundingBox();
  const centered = await image.boundingBox();
  if (!box || !centered) throw new Error("Geometria dell'anteprima assente");
  expect(centered.width).toBeCloseTo(box.width / 4, 1);
  expect(centered.width / centered.height).toBeCloseTo(480 / 320, 2);
  expect(centered.x + centered.width / 2).toBeCloseTo(box.x + box.width / 2, 1);
  expect(centered.y + centered.height / 2).toBeCloseTo(box.y + box.height / 2, 1);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 15, { steps: 5 });
  await page.mouse.up();
  const moved = await image.boundingBox();
  expect(moved?.x).toBeCloseTo(centered.x + 30, 0);
  expect(moved?.y).toBeCloseTo(centered.y + 15, 0);
  await page.screenshot({ path: ".codex/evidence/logo-presentation/admin-editor.png" });
  const cropSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT" && response.request().postDataJSON().logoCrop?.zoom === .25);
  await editor.getByRole("button", { name: "Applica ritaglio", exact: true }).click();
  const saved = await cropSave; expect(saved.ok()).toBe(true);
  const crop = saved.request().postDataJSON().logoCrop as { x: number; y: number; zoom: number };
  expect(crop.zoom).toBe(.25); expect(crop.x).toBeGreaterThan(.5); expect(crop.y).toBeGreaterThan(.5);
  const preview = page.getByRole("img", { name: "Roma", exact: true });
  await expect(preview.locator("..")).toHaveCSS("background-image", "none");
  await expect(preview).toHaveCSS("width", "46px");
  await page.reload();
  await expect(page.getByLabel("Codice colore dello sfondo", { exact: true })).toHaveValue("#6c1481");
  await page.getByRole("button", { name: "Ritaglia immagine", exact: true }).click();
  await expect(zoom).toHaveValue("0.25");
  await zoom.press("End");
  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Ritaglia immagine", exact: true }).click();
  await expect(zoom).toHaveValue("0.25");
  await expect(editor.getByRole("button", { name: "Applica ritaglio", exact: true })).toBeEnabled();
  const mobileDialog = await editor.boundingBox();
  expect(mobileDialog!.x).toBeGreaterThanOrEqual(0);
  expect(mobileDialog!.x + mobileDialog!.width).toBeLessThanOrEqual(391);
  await page.screenshot({ path: ".codex/evidence/logo-presentation/admin-editor-mobile.png" });
  await editor.getByRole("button", { name: "Annulla", exact: true }).click();
  const siteSave = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT" && response.request().postDataJSON().orderingSubdomain === "roma-logo");
  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).fill("roma-logo");
  await page.getByRole("button", { name: "Salva e conferma", exact: true }).click();
  expect((await siteSave).ok()).toBe(true);
  const site = await context.request.get("http://127.0.0.1:3944/v1/pilot/ordering-site", { headers: {
    "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-origin": assigned
  } });
  expect(await site.json()).toMatchObject({ storeId: "roma", logoBackgroundColor: "#6c1481", logoCrop: crop });
  const storefront = await context.request.get(`${client}/api/pilot/v1/pilot/stores`, { headers: { host: new URL(assigned).host } });
  expect(await storefront.json()).toEqual([expect.objectContaining({ id: "roma", logoBackgroundColor: "#6c1481", logoCrop: crop })]);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${assigned}/ordina`, { waitUntil: "domcontentloaded" });
  const logo = page.getByRole("img", { name: "Roma", exact: true });
  await expect(logo).toBeVisible({ timeout: 60_000 });
  const clientFrame = logo.locator("..");
  await expect(clientFrame).toHaveCSS("background-color", "rgb(108, 20, 129)");
  await expect(clientFrame).toHaveCSS("background-image", "none");
  await expect(logo).toHaveCSS("width", "46px");
  await mkdir(".codex/evidence/logo-presentation", { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(logo).toHaveJSProperty("complete", true);
  await page.screenshot({ path: ".codex/evidence/logo-presentation/client-mobile.png" });
  await page.goto(`${assigned}/accesso`, { waitUntil: "domcontentloaded" });
  await expect(logo).toBeVisible();
  await expect(clientFrame).toHaveCSS("background-color", "rgb(108, 20, 129)");
  await expect(clientFrame).toHaveCSS("background-image", "none");
  await expect.poll(async () => {
    const [frameBox, logoBox] = await Promise.all([clientFrame.boundingBox(), logo.boundingBox()]);
    return frameBox && logoBox ? logoBox.width / frameBox.width : 0;
  }).toBeCloseTo(.25, 2);
});
