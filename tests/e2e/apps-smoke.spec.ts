import { expect, test } from "@playwright/test";
import { pocOrigin } from "./poc-origins";
import { loginDemo } from "./demo-login";

const APP_ROUTES = [
  {
    name: "landing",
    url: pocOrigin("landing"),
    title: /PizzaOS/
  },
  {
    name: "client",
    url: pocOrigin("client"),
    title: "PizzaOS Client"
  },
  {
    name: "admin",
    url: pocOrigin("admin"),
    title: "PizzaOS Admin"
  }
] as const;

test.describe("apps smoke", () =>
{
  for (const route of APP_ROUTES)
  {
    test(`${route.name} root route loads shared shell`, async ({ page, context }) =>
    {
      if (route.name !== "landing") await loginDemo(context.request, route.url);
      await page.goto(route.url);

      await expect(page).toHaveTitle(route.title);
      if (route.name === "landing") await expect(page.getByRole("link", { name: "PizzaOS – torna alla home" })).toBeVisible();
      else {
        await expect(page.getByLabel("Modalità demo")).toBeVisible();
        if (route.name === "client") await expect(page.getByTestId("client-reset-button")).toBeVisible();
        else await expect(page.getByRole("button", { name: "Reset Demo", exact: true })).toBeVisible();
      }
    });
  }
});

test("landing ripete le animazioni dopo tre secondi senza barra", async ({ page }) => {
  await page.route("https://**/*", route =>
    route.request().url().startsWith(pocOrigin("landing")) ? route.continue() : route.abort()
  );
  await page.clock.install();
  await page.goto(pocOrigin("landing"));
  const scene = page.locator(".ai .stage");
  const last = scene.locator(".chat").first().locator("p").last();
  await expect(page.locator(".transport")).toHaveCount(0);
  await expect(page.getByText("Simulazione", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Ripeti|Pausa/ })).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(last).toBeVisible();
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toBeInViewport();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(async () => {
    await page.clock.runFor(250);
    return last.isVisible();
  }, { intervals: [20] }).toBe(false);
  for (let i = 0; i < 3; i++) {
    await page.clock.runFor(1550);
    await expect(scene.locator(".chat").first().locator("p").nth(i + 1)).toBeVisible();
  }
  await page.clock.runFor(2999);
  await expect(last).toBeVisible();
  await page.clock.runFor(1);
  await expect(last).toBeHidden();

  const slider = page.locator(".capacity .stage input").first();
  await slider.scrollIntoViewIfNeeded();
  await page.locator(".capacity .stage input").nth(1).press("Shift+Tab");
  await expect(slider).toBeFocused();
  await slider.press("End");
  await expect(slider).toHaveValue("6");
  await page.clock.runFor(4000);
  await expect(slider).toHaveValue("6");
  await slider.blur();
  await page.clock.runFor(3000);
  await expect(slider).toHaveValue("2");

  const fiscal = page.locator(".fiscal .stage");
  await fiscal.scrollIntoViewIfNeeded();
  await fiscal.getByRole("button").click();
  await page.clock.runFor(3000);
  await expect(fiscal.getByRole("button")).toHaveText("Simula pagamento");
  await page.clock.runFor(1550);
  await expect(fiscal.getByRole("button")).toHaveText("Stampa scontrino");
  await page.clock.runFor(1550);
  await expect(fiscal.locator(".paper")).toBeVisible();
  await page.clock.runFor(2999);
  await expect(fiscal.locator(".paper")).toBeVisible();
  await page.clock.runFor(1);
  await expect(fiscal.locator(".paper")).toHaveCount(0);
});
