import { expect, test } from "@playwright/test";

test("la landing apre entrambi i POC senza modulo né password", async ({ page, context }) => {
  await context.route(url => !url.hostname.endsWith(".localhost"), route => route.abort());
  await page.goto("http://landing.localhost:3903");
  await page.getByRole("banner").getByRole("button", { name: "Apri la demo", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  const destinations = [
    { button: "Demo Web-App Cliente", origin: "http://client.localhost:3901" },
    { button: "Demo Dashboard Admin", origin: "http://admin.localhost:3902" },
  ];
  for (const { button, origin } of destinations) {
    const opened = context.waitForEvent("page");
    await dialog.getByRole("button", { name: button }).click();
    const demo = await opened;
    await expect(demo).toHaveURL(`${origin}/poc`);
    await expect(demo.getByRole("complementary", { name: "Modalità demo" })).toBeVisible();
    await expect(demo.getByLabel("Password demo")).toHaveCount(0);
    const operations = await demo.evaluate(async () => {
      const response = await fetch("/api/pilot/v1/pilot/stores");
      return { status: response.status, body: await response.json() };
    });
    expect(operations.status).toBe(403);
    expect(operations.body).toMatchObject({ code: "demo_session" });
  }
});

test("la hero copre la prima schermata con le immagini originali", async ({ page, context }) => {
  await context.route(url => !url.hostname.endsWith(".localhost"), route => route.abort());
  await page.setViewportSize({ width: 1844, height: 945 });
  await page.goto("http://landing.localhost:3903");
  const hero = page.locator("#hero");
  await expect(hero.getByRole("heading", { level: 1 })).toBeVisible();
  for (const asset of ["admin-dashboard", "phone-mockup", "delivery-card"]) {
    const image = hero.locator('img[src*="' + asset + '.png"]');
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
  await page.evaluate(() => document.fonts.ready);
  expect(await hero.evaluate(el => el.getBoundingClientRect().bottom)).toBeCloseTo(945, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await hero.evaluate(el => el.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(640);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
