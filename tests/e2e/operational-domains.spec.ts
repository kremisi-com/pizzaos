import { expect, test } from "@playwright/test";

const admin = "http://admin.localhost:3202";
const rider = "http://rider.localhost:3202";

test("dedicated homes and login ignore area and external callback overrides", async ({ page }) => {
  for (const [origin, title, callback] of [[admin, "Accesso ristorante", "/operazioni"], [rider, "Accesso rider", "/rider"]] as const) {
    await page.goto(origin);
    await expect(page.getByRole("link", { name: /Accedi/ }).first()).toBeVisible();
    await page.goto(`${origin}/accesso?area=${origin === admin ? "rider" : "admin"}&callbackUrl=https://evil.example`);
    await expect(page).toHaveTitle(origin === rider ? "PizzaOS Rider" : "PizzaOS Admin");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    const form = page.locator('form[action="/api/pilot/auth/signin/google"]');
    await expect(form.locator('input[name="callbackUrl"]')).toHaveValue(callback);
    await expect(page.getByText(/carrello/i)).toHaveCount(0);
    await form.getByRole("button", { name: "Continua con Google" }).click();
    await expect(page).toHaveURL(`${origin}${callback}`);
  }
});

test("host-only login, explicit roles and direct navigation stay separated", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await context.addCookies([{ name: "host-test-role", value: "rider", url: rider }]);
  await page.goto(rider);
  await expect(page.getByRole("heading", { name: "Le mie consegne" })).toBeVisible();
  await expect(page.getByText("Nessuna consegna assegnata in questo momento.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Area ristorante" })).toHaveCount(0);
  await page.goto(`${rider}/operazioni`);
  await expect(page).toHaveURL(`${rider}/`);
  await expect(page.getByRole("heading", { name: "Le mie consegne" })).toBeVisible();
  await page.goto(admin);
  await expect(page.getByRole("link", { name: /Accedi/ }).first()).toBeVisible();
  await context.addCookies([{ name: "host-test-role", value: "rider", url: admin }]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Accesso non abilitato" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Dashboard", exact: true })).toHaveCount(0);
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.reload();
  await expect(page.getByRole("link", { name: "Dashboard", exact: true })).toBeVisible();
  await context.addCookies([{ name: "host-test-role", value: "operator", url: rider }]);
  await page.goto(rider);
  await expect(page.getByRole("heading", { name: "Accesso non abilitato" })).toBeVisible();
  await context.close();
});

test("rider proxy blocks administrative paths and cross-host writes", async ({ request }) => {
  const blocked = await request.get("http://127.0.0.1:3202/api/pilot/v1/pilot/stores", { headers: { host: "rider.localhost:3202", cookie: "host-test-role=operator" } });
  expect(blocked.status()).toBe(403);
  const crossHost = await request.post("http://127.0.0.1:3202/api/pilot/v1/pilot/rider/deliveries/order/dispatch", {
    headers: { host: "rider.localhost:3202", origin: admin, cookie: "host-test-role=rider" }, data: {}
  });
  expect(crossHost.status()).toBe(403);
  const own = await request.get("http://127.0.0.1:3202/api/pilot/v1/pilot/rider/session", { headers: { host: "rider.localhost:3202", cookie: "host-test-role=rider" } });
  expect(own.ok()).toBe(true);
  expect(await own.json()).toMatchObject({ storeIds: ["roma"] });
  const demo = await request.get("http://127.0.0.1:3202/api/pilot/auth/demo", { headers: { host: "rider.localhost:3202" } });
  expect(demo.status()).toBe(403);
});

test("the route tester requires a verified live administrative session on the admin host", async ({ context, page }) => {
  test.setTimeout(120_000);
  const heading = page.getByRole("heading", { name: "Tester percorso rider" });
  const path = "/tester/rider-path";

  for (const [origin, role, demo] of [
    [admin, null, false],
    [admin, "rider", false],
    [admin, "customer", false],
    [admin, "operator", true],
    [rider, "rider", false],
    [rider, "operator", false],
    [rider, "superadmin", false]
  ] as const) {
    await context.clearCookies();
    if (role) await context.addCookies([{ name: "host-test-role", value: role, url: origin }]);
    if (demo) await context.addCookies([{ name: "pizzaos.demo-session", value: "host-test-demo", url: origin }]);
    const response = await page.goto(`${origin}${path}`, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBeLessThan(500);
    await expect(heading, `${origin} ${role ?? "anonymous"} ${demo ? "demo" : "live"}`).toHaveCount(0);
  }

  for (const role of ["operator", "superadmin"]) {
    await context.addCookies([{ name: "host-test-role", value: role, url: admin }]);
    await page.goto(`${admin}${path}`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(`${admin}${path}`);
    await expect(heading).toBeVisible();
  }
});

test("the route tester simulates GPS, editable stops and an in-memory reset", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.goto(`${admin}/tester/rider-path`);
  const sequence = page.getByRole("region", { name: "Sequenza" });
  const stops = sequence.getByRole("listitem").getByText(/^[A-Z]$/);
  const total = sequence.locator("dd").filter({ hasText: /km/ });
  const gps = page.getByLabel("GPS disponibile", { exact: true });
  await expect(page.getByText("Posizione rider", { exact: true })).toBeVisible();
  await expect(page.getByText("Pizzeria", { exact: true })).toBeVisible();
  await expect(stops).toHaveText(["A", "B"]);
  await expect(sequence.getByText("Distanza totale", { exact: true })).toBeVisible();
  await expect(total).toHaveText(/0,4\d*\s*km/);

  await gps.uncheck();
  await expect(stops).toHaveText(["B", "A"]);
  await gps.check();
  await expect(stops).toHaveText(["A", "B"]);

  await page.getByRole("button", { name: "Aggiungi tappa" }).click();
  const c = page.getByRole("group", { name: /^(Tappa )?C$/ });
  const latitude = c.getByLabel("Latitudine", { exact: true });
  await latitude.fill("");
  await expect(page.getByText("Coordinate non valide", { exact: true })).toBeVisible();
  await latitude.fill("41.9");
  await c.getByLabel("Longitudine", { exact: true }).fill("12.49");
  await expect(stops).toHaveText(["B", "A", "C"]);
  await expect(total).toHaveText(/1,3\d*\s*km/);

  await c.getByLabel("Stato", { exact: true }).selectOption({ label: "In consegna" });
  await expect(stops).toHaveText(["C", "A", "B"]);
  await expect(total).toHaveText(/1,9\d*\s*km/);

  await c.getByRole("button", { name: "Rimuovi tappa" }).click();
  await expect(stops).toHaveText(["A", "B"]);

  await gps.uncheck();
  await page.getByRole("button", { name: "Ripristina esempio" }).click();
  await expect(gps).toBeChecked();
  await expect(stops).toHaveText(["A", "B"]);

  await gps.uncheck();
  await page.reload();
  await expect(gps).toBeChecked();
  await expect(stops).toHaveText(["A", "B"]);
});
