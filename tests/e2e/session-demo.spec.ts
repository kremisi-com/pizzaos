import { expect, test, type Page } from "@playwright/test";

// Runs only with playwright.session-demo.config.ts and its isolated service fixture.
const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3301";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3302";
const demoPassword = "session-demo-browser-password";
const surfaces = [{ name: "client", origin: clientOrigin }, { name: "admin", origin: adminOrigin }];

test("informative pubbliche senza autenticazione e accesso generico senza sede", async ({ page, request }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${clientOrigin}/accesso`);
  const policy = page.getByRole("link", { name: "Privacy Policy PizzaOS" });
  await expect(policy).toHaveAttribute("href", "/privacy/pizzaos.pdf");
  await expect(policy).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("link", { name: "Privacy La Pizza Speciale" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const name of ["pizzaos", "la-pizza-speciale"]) {
    const response = await request.get(`${clientOrigin}/privacy/${name}.pdf`, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/pdf");
    expect((await response.body()).subarray(0, 5).toString()).toBe("%PDF-");
  }
});

async function signInDemo(page: Page, origin: string) {
  await page.goto(`${origin}/poc`);
  await expect(page.getByRole("heading", { name: "Accedi alla demo PizzaOS" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continua con Google" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Dichiaro di avere almeno 18 anni" })).toHaveCount(0);
  const password = page.getByLabel(/password/i);
  await expect(password).toBeVisible();
  await password.fill(demoPassword);
  await page.getByRole("button", { name: "Entra nella demo" }).click();
  await expect(page).toHaveURL(`${origin}/poc`);
  await expect(page.getByRole("complementary", { name: "Modalità demo" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Esci", exact: true })).toBeVisible();
  const mode = await page.request.get(`${origin}/api/pilot/auth/mode`);
  expect(mode.status()).toBe(200);
  expect(await mode.json()).toEqual({ mode: "demo" });
}

for (const [provider, button] of [["google", "Continua con Google"], ["nodemailer", "Inviami un link di accesso"]] as const) {
  test(`client: ${provider} requires an adult declaration only at sign-in`, async ({ page }) => {
    const adult = page.getByRole("checkbox", { name: "Dichiaro di avere almeno 18 anni" });
    await page.goto(`${clientOrigin}/ordina`);
    await expect(page.getByRole("heading", { name: "La tua prossima pizza." })).toBeVisible();
    await expect(adult).toHaveCount(0);
    const endpoint = `${clientOrigin}/api/pilot/auth/signin/${provider}`;
    await page.route(endpoint, route => route.fulfill({ status: 204 }));
    await page.goto(`${clientOrigin}/accesso`);
    await page.getByLabel("La tua email").fill("cliente@example.test");
    const submit = page.getByRole("button", { name: button });
    await expect(adult).not.toBeChecked();
    await expect(submit).toBeDisabled();
    await adult.check();
    const submitted = page.waitForRequest(endpoint);
    await submit.click();
    const request = await submitted;
    expect(request.method()).toBe("POST");
    expect(new URLSearchParams(request.postData() ?? "").getAll("adult")).toEqual(["1"]);
  });
}

for (const surface of surfaces) {
  test(`${surface.name}: invalid credentials return to the POC entry`, async ({ page }) => {
    await page.goto(`${surface.origin}/poc`);
    await page.getByLabel(/password/i).fill("wrong-password");
    await page.getByRole("button", { name: "Entra nella demo" }).click();
    await expect(page).toHaveURL(`${surface.origin}/poc?errore=demo`);
    await expect(page.getByRole("alert").filter({ hasText: "Credenziali demo non valide" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Modalità demo" })).toHaveCount(0);
  });

  test(`${surface.name}: login verifies mode, persistent routes are isolated and logout revokes access`, async ({ page }) => {
    await signInDemo(page, surface.origin);
    if (surface.name === "admin") {
      await expect(page.getByRole("link", { name: "Analytics and AI", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Reset Demo", exact: true })).toBeVisible();
    }
    const liveRoutes = surface.name === "client" ? ["/ordina"] : ["/operazioni", "/rider"];
    for (const route of liveRoutes) {
      await page.goto(`${surface.origin}${route}`);
      await expect(page).toHaveURL(`${surface.origin}/`);
      await expect(page.getByRole("button", { name: "Esci", exact: true })).toBeVisible();
    }
    for (const path of ["session", "stores", "orders", "events?cursor=0"]) {
      const response = await page.request.get(`${surface.origin}/api/pilot/v1/pilot/${path}`);
      expect(response.status()).toBe(403);
      expect(await response.json()).toMatchObject({ code: "demo_session" });
    }
    const quote = await page.request.post(`${surface.origin}/api/pilot/v1/pilot/quote`, { headers: { origin: surface.origin }, data: {} });
    expect(quote.status()).toBe(403);
    expect(await quote.json()).toMatchObject({ code: "demo_session" });
    await page.getByRole("button", { name: "Esci", exact: true }).click();
    await expect(page).toHaveURL(`${surface.origin}/accesso`);
    const mode = await page.request.get(`${surface.origin}/api/pilot/auth/mode`);
    expect(await mode.json()).toEqual({ mode: "live" });
    await page.goto(`${surface.origin}/`);
    if (surface.name === "client") {
      await expect(page.getByRole("heading", { name: "La tua prossima pizza." })).toBeVisible();
      await page.goto(`${surface.origin}/menu`);
      await expect(page).toHaveURL(`${surface.origin}/ordina`);
    } else {
      await expect(page.getByRole("button", { name: "Esci", exact: true })).toHaveCount(0);
    }
  });
}

test("client: guest and forged browser state cannot open any protected POC route", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos.demo-session", value: "forged", url: clientOrigin }]);
  await page.goto(`${clientOrigin}/ordina`);
  await page.evaluate(() => {
    window.localStorage.setItem("PIZZAOS_MODE", "demo");
    window.localStorage.setItem("pizzaos:mode", "demo");
  });
  await page.goto(`${clientOrigin}/poc`);
  await expect(page.getByRole("heading", { name: "Accedi alla demo PizzaOS" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Modalità demo" })).toHaveCount(0);
  for (const path of ["/menu", "/products", "/product/product-margherita", "/cart", "/checkout", "/orders", "/group-order", "/rewards", "/profile"]) {
    await page.goto(`${clientOrigin}${path}`);
    const destination = path === "/orders" ? "/ordina/ordini" : path === "/cart" ? "/ordina/carrello" : path === "/checkout" ? "/ordina/checkout" : "/ordina";
    await expect(page).toHaveURL(`${clientOrigin}${destination}`);
    if (path === "/orders") await expect(page.getByRole("heading", { name: "Ordini passati", exact: true })).toBeVisible();
    else if (destination === "/ordina") await expect(page.getByRole("heading", { name: "La tua prossima pizza." })).toBeVisible();
  }
});

test("client: simulated card checkout confirms an order without card data or Stripe traffic", async ({ page }) => {
  const stripeRequests: string[] = [];
  page.on("request", (request) => {
    if (/https?:\/\/[^/]*stripe\.(com|network)\//i.test(request.url())) stripeRequests.push(request.url());
  });
  await signInDemo(page, clientOrigin);
  await page.goto(`${clientOrigin}/product/product-margherita`);
  await page.getByRole("button", { name: "Aggiungi al carrello" }).click();
  await page.getByRole("link", { name: "Vai al carrello" }).click();
  await page.getByTestId("cart-checkout-link").click();
  await expect(page.getByRole("heading", { name: "Checkout", exact: true })).toBeVisible();
  await page.getByLabel(/carta/i).check();
  await expect(page.getByLabel(/Ultime 4 cifre|Numero carta|Scadenza|CVC/i)).toHaveCount(0);
  await expect(page.locator('iframe[src*="stripe"], script[src*="stripe"]')).toHaveCount(0);
  await page.getByTestId("checkout-submit-button").click();
  await expect(page.getByRole("heading", { name: "Il tuo ordine è confermato" })).toBeVisible();
  expect(stripeRequests).toEqual([]);
});
