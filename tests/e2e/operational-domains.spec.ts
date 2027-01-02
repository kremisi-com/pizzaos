import { expect, test, type Locator, type Page } from "@playwright/test";
import type { RestaurantRegistrationView, RestaurantStoreOverview } from "@pizzaos/domain";

const admin = "http://admin.localhost:3202";
const rider = "http://rider.localhost:3202";
const osmTile = /^https:\/\/(?:[a-z]+\.)?tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png(?:\?.*)?$/;
const onboardingApi = "/api/pilot/v1/pilot/restaurant-onboarding";
const restaurant: RestaurantStoreOverview = {
  storeId: "roma", registrationId: "test-roma", name: "Roma", email: "operator@example.test",
  billingStatus: "active", connectStatus: "not_connected", renews: true, periodEndsAt: "2027-01-08T00:00:00Z",
  graceEndsAt: null, publishedAt: null, subdomain: null, canPublish: false, canManage: true,
  publication: { status: "blocked", blockers: ["stripe", "address", "menu"] },
  invoices: [{
    id: "in_test_roma", number: "01", status: "paid", totalCents: 9900, paidCents: 9900, dueCents: 0,
    createdAt: "2026-11-28T12:00:00Z", issuedAt: "2026-11-28T22:59:59Z", paidAt: "2026-12-02T12:01:00Z",
    url: "https://invoice.stripe.com/pizzaos-test"
  }]
};

function stopCard(page: Page, id: string) {
  return page.getByRole("group", { name: id, exact: true });
}

function slotEditor(container: Page | Locator, id: string) {
  return container.getByRole("group", { name: `Timeslot ordine ${id}`, exact: true });
}

function slot(editor: Locator, label: string) {
  return editor.getByRole("button", { name: label, exact: true });
}

async function chooseWindow(page: Page, id: string, first: string, last: string) {
  const card = stopCard(page, id);
  await card.getByRole("button", { name: "Timeslot", exact: true }).click();
  const editor = slotEditor(card, id);
  await slot(editor, first).click();
  await slot(editor, last).click();
}

async function tileLayout(map: Locator) {
  return map.evaluate((region, tileUrlPattern) => {
    const tileUrl = new RegExp(tileUrlPattern);
    const bounds = region.getBoundingClientRect();
    const tiles = Array.from(region.querySelectorAll("img")).flatMap((image) => {
      const { left, top, right, bottom } = image.getBoundingClientRect();
      if (!tileUrl.test(image.src) || !image.complete || !image.naturalWidth ||
        left >= bounds.right || right <= bounds.left || top >= bounds.bottom || bottom <= bounds.top) return [];
      const path = new URL(image.src).pathname;
      const zoom = Number(path.split("/")[1]);
      return [{ path, zoom, left: Math.round(left - bounds.left), top: Math.round(top - bounds.top) }];
    }).sort((left, right) => left.path.localeCompare(right.path));
    return { width: Math.round(bounds.width), height: Math.round(bounds.height), tiles };
  }, osmTile.source);
}

async function expectMapClipping(map: Locator) {
  const mapBounds = await map.boundingBox();
  if (!mapBounds) throw new Error("Expected a visible map");
  for (const control of [map.getByRole("button", { name: "Ingrandisci" }), map.getByRole("button", { name: "Riduci" }),
    map.getByRole("link", { name: /OpenStreetMap/ })]) {
    await expect(control).toBeVisible();
    const bounds = await control.boundingBox();
    if (!bounds) throw new Error("Expected a visible map control");
    expect(bounds.x).toBeGreaterThanOrEqual(mapBounds.x);
    expect(bounds.y).toBeGreaterThanOrEqual(mapBounds.y);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(mapBounds.y + mapBounds.height);
  }
  await expect(map.locator("svg path, svg polyline").first()).toBeVisible();

  const clipped = await map.evaluate((region, tileUrlPattern) => {
    const tileUrl = new RegExp(tileUrlPattern);
    const rect = region.getBoundingClientRect();
    const mapImages = Array.from(region.querySelectorAll("img")).filter((image) => tileUrl.test(image.src));
    const mapLines = Array.from(region.querySelectorAll("svg path, svg polyline"));
    return [...mapImages, ...mapLines].every((layer) => {
      for (let ancestor = layer.parentElement; ancestor && region.contains(ancestor); ancestor = ancestor.parentElement) {
        const { overflowX, overflowY, clipPath } = getComputedStyle(ancestor);
        const clipsOverflow = overflowX !== "visible" && overflowY !== "visible";
        const bounds = ancestor.getBoundingClientRect();
        if ((clipsOverflow || clipPath !== "none") && bounds.left >= rect.left - 1 && bounds.top >= rect.top - 1 &&
          bounds.right <= rect.right + 1 && bounds.bottom <= rect.bottom + 1) return true;
      }
      return false;
    });
  }, osmTile.source);
  expect(clipped).toBe(true);
}

test.beforeEach(async ({ context }) => {
  await context.route(osmTile, (route) => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dce4d9"/></svg>',
  }));
});

test("dedicated homes and login ignore area and external callback overrides", async ({ page }) => {
  for (const [origin, title, callback] of [[admin, "Accesso ristorante", "/operazioni"], [rider, "Accesso rider", "/rider"]] as const) {
    await page.goto(origin);
    await expect(page.getByRole("link", { name: /Accedi/ }).first()).toBeVisible();
    await page.goto(`${origin}/accesso?area=${origin === admin ? "rider" : "admin"}&callbackUrl=https://evil.example`);
    await expect(page).toHaveTitle(origin === rider ? "PizzaOS Rider" : "PizzaOS Admin");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Dichiaro di avere almeno 18 anni" })).toHaveCount(0);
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

test("restaurant registration preserves the exact login return and resumes from payment confirmation", async ({ context, page }) => {
  test.setTimeout(120_000);
  const details = { firstName: "Giulia", lastName: "Rossi", phone: "+39 02123456", restaurantName: "Roma", address: "Via Roma 1, Milano" };
  let registration: RestaurantRegistrationView["registration"] = null;
  await context.route(`${admin}${onboardingApi}/registration`, async route => {
    if (route.request().method() === "PUT") {
      expect(route.request().postDataJSON()).toEqual(details);
      registration = { details, stage: "plan", email: "operator@example.test", storeId: null };
    }
    return route.fulfill({ json: { plan: { name: "Grow", amountCents: 9900, currency: "eur", interval: "month" }, registration } });
  });
  await context.route(`${admin}${onboardingApi}/registration/checkout`, route => {
    registration = { details, stage: "payment_pending", email: "operator@example.test", storeId: null };
    return route.fulfill({ json: { url: "https://checkout.stripe.com/pizzaos-test" } });
  });
  await context.route("https://checkout.stripe.com/pizzaos-test", route => route.fulfill({
    contentType: "text/html", body: '<a href="http://admin.localhost:3202/registrazione">Torna a PizzaOS</a>'
  }));
  let subscription: RestaurantStoreOverview = {
    ...restaurant, canManageBilling: true, periodEndsAt: new Date(Date.now() + 30 * 86400000).toISOString()
  };
  await context.route(`${admin}${onboardingApi}/stores/roma`, route => route.fulfill({ json: subscription }));
  await context.route(`${admin}${onboardingApi}/stores/roma/billing`, route => route.fulfill({ json: {
    details: { name: "Roma", email: "operator@example.test", line1: "Via Roma 1", line2: null, city: "Roma",
      state: "RM", postalCode: "00100", country: "IT" }, vatIds: [],
    card: { revision: "saved-card", brand: "visa", last4: "4242", expMonth: 12, expYear: 2035 }
  } }));
  await context.route(`${admin}${onboardingApi}/stores/roma/renewal`, route => {
    expect(route.request().postDataJSON()).toEqual({
      expected: subscription.renews, enabled: !subscription.renews, expectedPeriodEndsAt: subscription.periodEndsAt
    });
    subscription = { ...subscription, renews: !subscription.renews, billingStatus: subscription.renews ? "ending" : "active" };
    return route.fulfill({ json: subscription });
  });
  await page.goto(`${admin}/registrazione`);
  await expect(page).toHaveURL(`${admin}/accesso?area=registrazione`);
  await expect(page.getByRole("heading", { name: "Verifica la tua email" })).toBeVisible();
  await context.addCookies([{ name: "host-test-role", value: "customer", url: admin }]);
  await page.getByRole("button", { name: "Continua con Google" }).click();
  await expect(page).toHaveURL(`${admin}/registrazione`);
  for (const [label, value] of [
    ["Nome", details.firstName], ["Cognome", details.lastName], ["Telefono", details.phone],
    ["Nome della pizzeria", details.restaurantName], ["Indirizzo della sede", details.address]
  ]) await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole("button", { name: "Continua al piano" }).click();
  await expect(page.getByRole("heading", { name: "Grow" })).toBeVisible();
  await expect(page.getByText(/si rinnova automaticamente/)).toBeVisible();
  await page.getByRole("button", { name: "Vai al pagamento" }).click();
  await page.getByRole("link", { name: "Torna a PizzaOS" }).click();
  await expect(page.getByText("In attesa della conferma del pagamento da Stripe.")).toBeVisible();
  registration = { details, stage: "preparation", email: "operator@example.test", storeId: "roma" };
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.getByRole("link", { name: "Continua con Stripe" }).click();
  await expect(page.getByRole("heading", { name: "Stripe per gli ordini" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Email operative" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collega un conto esistente" })).toBeVisible();
  await page.getByRole("link", { name: "Abbonamento" }).click();
  await expect(page.getByRole("link", { name: /Scarica PDF/ })).toHaveAttribute(
    "href", `${onboardingApi}/stores/roma/billing/invoices/in_test_roma/pdf`
  );
  await expect(page.getByRole("heading", { name: "Carta di rinnovo" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Dati di fatturazione" })).toBeVisible();
  await page.getByRole("button", { name: "Programma disdetta" }).click();
  await page.getByRole("button", { name: "Conferma" }).click();
  await expect(page.getByText("Fine servizio", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Riattiva rinnovo" }).click();
  await page.getByRole("button", { name: "Conferma" }).click();
  await expect(page.getByText("Prossimo rinnovo", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Gestisci abbonamento su Stripe" })).toHaveCount(0);
});

test("super admin starts globally and retains the pizzeria banner across operations and reload", async ({ context, page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1634, height: 946 });
  await context.addCookies([{ name: "host-test-role", value: "superadmin", url: admin }]);
  await context.route(`${admin}${onboardingApi}/platform*`, route => route.fulfill({
    json: { restaurants: [restaurant], collectedCents: 9900, outstandingCents: 0, upcomingRenewals: 1 }
  }));
  await context.route(`${admin}${onboardingApi}/stores/roma`, route => route.fulfill({ json: restaurant }));
  await page.goto(admin, { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(`${admin}/piattaforma`);
  await expect(page.getByRole("heading", { name: "Canoni PizzaOS" })).toBeVisible();
  await page.getByRole("link", { name: "Roma", exact: true }).click();
  await expect(page.getByRole("link", { name: "Apri fattura 01" })).toBeVisible();
  await page.getByRole("link", { name: "Entra nella pizzeria" }).click();
  const banner = page.getByLabel("Contesto super admin");
  await expect(banner).toContainText("Pizzeria: Roma");
  await page.getByRole("link", { name: "Integrazioni" }).click();
  await expect(page).toHaveURL(`${admin}/operazioni/integrazioni?sede=roma`);
  await page.reload();
  await expect(banner).toContainText("Pizzeria: Roma");
  await expect(banner).toHaveJSProperty("offsetWidth", 1634);
  await expect(banner).toHaveJSProperty("offsetTop", 0);
  const navigation = page.getByRole("navigation", { name: "Navigazione admin" });
  const sidebar = page.getByRole("complementary").filter({ has: navigation });
  await expect(sidebar.getByRole("button", { name: "Ricarica sedi" })).toBeInViewport();
  await expect(sidebar.getByRole("button", { name: "Esci" })).toBeInViewport({ ratio: 1 });
  await expect(sidebar.getByText("superadmin", { exact: true })).toHaveCount(0);
  expect(await sidebar.evaluate(element => element.scrollHeight - element.clientHeight)).toBe(0);
  const collapse = page.getByRole("button", { name: "Nascondi sidebar" });
  expect((await collapse.boundingBox())!.y).toBeGreaterThanOrEqual((await banner.boundingBox())!.height);
  await collapse.click();
  await expect(navigation).toHaveCount(0);
  await expect(banner).toHaveJSProperty("offsetWidth", 1634);
  await page.getByRole("button", { name: "Mostra sidebar" }).click();
  await expect(navigation).toBeVisible();
  await expect(page.getByRole("button", { name: "Collega un conto esistente" })).toHaveCount(0);
  await banner.getByRole("link", { name: "Torna alla dashboard PizzaOS" }).click();
  await expect(page).toHaveURL(`${admin}/piattaforma`);
  await expect(banner).toHaveCount(0);
});

test("the super admin navigates the console, keeps a filtered selection and reads invoices by issue date", async ({ context, page }) => {
  test.setTimeout(120_000);
  const secondInvoice = {
    ...restaurant.invoices[0], id: "in_test_roma_02", number: "02",
    createdAt: "2026-11-27T23:00:00Z", issuedAt: "2026-11-28T23:00:00Z", url: null
  };
  await context.addCookies([{ name: "host-test-role", value: "superadmin", url: admin }]);
  await context.route(`${admin}${onboardingApi}/platform*`, route => {
    const url = new URL(route.request().url());
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";
    return route.fulfill({ json: {
      restaurants: [{ ...restaurant, invoices: [...restaurant.invoices, secondInvoice] }],
      collectedCents: from <= "2026-12-02" && to >= "2026-12-02" ? 19800 : 0,
      outstandingCents: 0, upcomingRenewals: 1
    } });
  });
  const restaurantsUrl = `${admin}/piattaforma/pizzerie`;
  const selectedUrl = `${restaurantsUrl}?pizzeria=${restaurant.registrationId}`;
  const invoicesUrl = `${admin}/piattaforma/canoni`;
  await page.goto(restaurantsUrl, { waitUntil: "domcontentloaded" });
  const restaurantLink = page.getByRole("link", { name: restaurant.name, exact: true });
  await expect(restaurantLink).toBeVisible();
  await restaurantLink.focus();
  await restaurantLink.press("Enter");
  await expect(page).toHaveURL(selectedUrl);
  const detailTitle = page.getByRole("heading", { name: restaurant.name, exact: true });
  await expect(detailTitle).toBeVisible();
  await expect(page.getByText(/indirizzo/i)).toBeVisible();
  await expect(page.getByText(/menu.*prodotto disponibile/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Pubblica pizzeria" })).toHaveCount(0);
  await page.getByLabel("Cerca", { exact: true }).fill("una sede inesistente");
  await expect(restaurantLink).toHaveCount(0);
  await expect(detailTitle).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(restaurantsUrl);
  await expect(detailTitle).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(selectedUrl);
  await expect(detailTitle).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(detailTitle).toBeVisible();
  await expect(page.getByRole("link", { name: "Entra nella pizzeria" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByRole("navigation").getByRole("link", { name: "Canoni PizzaOS" }).click();
  await expect(page).toHaveURL(invoicesUrl);
  await expect(page.getByRole("navigation").getByRole("link", { name: "Canoni PizzaOS" })).toHaveAttribute("aria-current", "page");
  const start = page.getByLabel("Dal", { exact: true });
  const end = page.getByLabel("Al", { exact: true });
  const applyPeriod = page.getByRole("button", { name: "Applica periodo" });
  const [startBounds, endBounds, applyBounds] = await Promise.all([start.boundingBox(), end.boundingBox(), applyPeriod.boundingBox()]);
  if (!startBounds || !endBounds || !applyBounds) throw new Error("Controlli del periodo non visibili.");
  expect(startBounds.x + startBounds.width).toBeLessThanOrEqual(endBounds.x);
  expect(endBounds.x + endBounds.width).toBeLessThanOrEqual(applyBounds.x);
  await start.fill("2026-11-28");
  await end.fill("2026-11-28");
  await applyPeriod.click();
  const invoiceTable = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Fattura" }) });
  const firstInvoice = invoiceTable.getByRole("row").filter({ has: page.getByRole("link", { name: /\b01\b/ }) });
  await expect(firstInvoice).toBeVisible();
  await expect(firstInvoice.getByRole("link", { name: /\b01\b/ })).toHaveAttribute("href", restaurant.invoices[0].url!);
  await expect(invoiceTable.getByText("02", { exact: true })).toHaveCount(0);
  await end.fill("2026-11-29");
  await applyPeriod.click();
  await expect(invoiceTable.getByText("02", { exact: true })).toBeVisible();
  await expect(invoiceTable.getByRole("link", { name: /\b02\b/ })).toHaveCount(0);
  await firstInvoice.getByRole("link", { name: restaurant.name, exact: true }).click();
  await expect(page).toHaveURL(selectedUrl);
  await expect(detailTitle).toBeVisible();
});

test("il SuperAdmin abilita solo la sede scelta e riconcilia la risposta persa senza un secondo invio", async ({ context, page }) => {
  let cashOrders = { enabled: false, revision: "0" };
  let writes = 0;
  await context.addCookies([{ name: "host-test-role", value: "superadmin", url: admin }]);
  await context.route(new RegExp(`${onboardingApi}/platform(?:\\?.*)?$`), route => route.fulfill({
    json: { restaurants: [
      { ...restaurant, subdomain: "roma", cashOrders, publication: { status: "published", blockers: [] } },
      { ...restaurant, name: "Milano", registrationId: "test-milano", storeId: "milano", cashOrders: { enabled: false, revision: "0" } }
    ], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }
  }));
  await context.route(`${admin}${onboardingApi}/stores/roma/cash-orders`, async route => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({ expectedRevision: cashOrders.revision, enabled: !cashOrders.enabled });
    cashOrders = { enabled: !cashOrders.enabled, revision: String(++writes) };
    if (writes === 1) await route.abort("connectionreset");
    else await route.fulfill({ json: cashOrders });
  });
  const enable = page.getByRole("button", { name: "Abilita ordini in contanti" });
  const disable = page.getByRole("button", { name: "Disabilita ordini in contanti" });
  const confirm = page.getByRole("button", { name: "Conferma", exact: true });
  await page.goto(`${admin}/piattaforma/pizzerie`);
  await page.getByRole("link", { name: "Roma", exact: true }).click();
  await enable.click();
  await page.getByRole("link", { name: "Milano", exact: true }).click();
  await expect(enable).toBeDisabled();
  await expect(confirm).toHaveCount(0);
  expect(writes).toBe(0);
  await page.getByRole("link", { name: "Roma", exact: true }).click();
  await enable.click();
  await confirm.click();
  await expect(disable).toBeEnabled();
  expect(writes).toBe(1);
  await disable.click();
  await confirm.click();
  await expect(enable).toBeEnabled();
  expect(writes).toBe(2);
});

test("il superadmin legge il consumo AI e riconcilia l’oscuramento se perde la risposta", async ({ context, page }) => {
  test.setTimeout(120_000);
  let visibility = { hidden: false, revision: "0" };
  await context.addCookies([{ name: "host-test-role", value: "superadmin", url: admin }]);
  await context.route(new RegExp(`${onboardingApi}/platform(?:\\?.*)?$`), route => route.fulfill({
    json: { restaurants: [{ ...restaurant, siteVisibility: visibility }], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0 }
  }));
  await context.route(`${admin}${onboardingApi}/platform/ai-usage`, route => route.fulfill({
    json: { month: "2026-12", trackingSince: "2026-12-01T10:00:00Z", inputTokens: 10, outputTokens: 20, totalTokens: 30, unmeasuredRequests: 1 }
  }));
  await context.route(`${admin}${onboardingApi}/stores/${restaurant.storeId}/site-visibility`, async route => {
    expect(route.request().method()).toBe("PATCH");
    const change = route.request().postDataJSON() as { expectedRevision: string; hidden: boolean };
    expect(change.expectedRevision).toBe(visibility.revision);
    visibility = { hidden: change.hidden, revision: change.hidden ? "1" : "2" };
    if (change.hidden) {
      await route.abort("connectionreset");
    } else {
      await route.fulfill({ json: visibility });
    }
  });

  await page.goto(`${admin}/piattaforma`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Consumo AI" })).toBeVisible();
  await expect(page.getByText("30", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Apri fatturazione OpenAI" })).toHaveAttribute("href", "https://platform.openai.com/account/billing");
  await page.getByRole("link", { name: restaurant.name, exact: true }).click();
  await page.getByRole("button", { name: "Oscura sito", exact: true }).click();
  await page.getByRole("button", { name: "Conferma", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: restaurant.name }).getByText("Sito oscurato")).toBeVisible();
  await expect(page.getByRole("link", { name: "Entra nella pizzeria" })).toBeVisible();
  await page.getByRole("button", { name: "Riattiva sito", exact: true }).click();
  await expect(page.getByRole("button", { name: "Oscura sito", exact: true })).toBeVisible();
  expect(visibility).toEqual({ hidden: false, revision: "2" });
});

test("all console routes require an administrative superadmin session on the admin host", async ({ context, page }) => {
  test.setTimeout(120_000);
  const pages = ["/piattaforma", "/piattaforma/pizzerie", "/piattaforma/canoni"];
  const headings = page.getByRole("heading", { name: /^(Dashboard PizzaOS|Pizzerie|Canoni PizzaOS)$/ });
  for (const [origin, role, demo] of [
    [admin, null, false],
    [admin, "operator", false],
    [admin, "superadmin", true],
    [rider, "superadmin", false]
  ] as const) {
    await context.clearCookies();
    if (role) await context.addCookies([{ name: "host-test-role", value: role, url: origin }]);
    if (demo) await context.addCookies([{ name: "pizzaos.demo-session", value: "host-test-demo", url: origin }]);
    for (const route of pages) {
      const response = await page.goto(`${origin}${route}`, { waitUntil: "domcontentloaded" });
      expect(response?.status()).toBeLessThan(500);
      await expect(headings, `${origin}${route} ${role ?? "guest"}`).toHaveCount(0);
    }
  }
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

test("the route tester simulates pickups and deliveries from editable stops on the Busto Arsizio map", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  const [tileResponse] = await Promise.all([
    page.waitForResponse((response) => osmTile.test(response.url())),
    page.goto(`${admin}/tester/rider-path`, { waitUntil: "domcontentloaded" }),
  ]);
  expect(tileResponse.ok()).toBe(true);

  const clock = page.getByLabel("Ora simulata", { exact: true });
  const speed = page.getByLabel("Velocità effettiva (km/h)", { exact: true });
  const deliveryTime = page.getByLabel("Tempo per consegna (min)", { exact: true });
  const pickupTime = page.getByLabel("Tempo di ritiro (min)", { exact: true });
  const slotDuration = page.getByLabel("Durata timeslot (min)", { exact: true });
  const map = page.getByRole("region", { name: "Mappa di Busto Arsizio" });
  const log = page.getByRole("region", { name: "Registro eventi" });
  await expect(clock).toHaveValue("19:15");
  await expect(speed).toHaveValue("15");
  await expect(deliveryTime).toHaveValue("3");
  await expect(pickupTime).toHaveValue("4");
  await expect(slotDuration).toHaveValue("30");
  await expect(page.getByRole("heading", { name: "Sequenza", exact: true })).toBeVisible();
  await expect(map.getByRole("link", { name: /OpenStreetMap/ })).toBeVisible();
  await expect(log).toBeVisible();

  const firstExampleStop = page.getByRole("group", { name: /^(Tappa )?A$/ });
  const secondExampleStop = page.getByRole("group", { name: /^(Tappa )?B$/ });
  const firstExampleLatitude = firstExampleStop.getByLabel("Latitudine", { exact: true });
  const firstExampleLongitude = firstExampleStop.getByLabel("Longitudine", { exact: true });
  await firstExampleLatitude.fill("45.63");
  await firstExampleLongitude.fill("8.88");
  await firstExampleStop.getByRole("button", { name: "Posiziona sulla mappa", exact: true }).click();
  const mapBounds = await map.boundingBox();
  if (!mapBounds) throw new Error("Expected a visible map");
  await map.click({ position: { x: mapBounds.width / 2 + 20, y: mapBounds.height / 2 + 15 } });
  await expect.poll(async () => Number(await firstExampleLatitude.inputValue())).toBeCloseTo(45.611828, 2);
  await expect.poll(async () => Number(await firstExampleLongitude.inputValue())).toBeCloseTo(8.852122, 2);

  await clock.fill("19:20");
  await speed.fill("18");
  await pickupTime.fill("5");
  await deliveryTime.fill("2");
  await expect(log).toContainText(/19:20/);
  await expect(log).toContainText(/velocità/i);

  await page.getByRole("button", { name: "Aggiungi tappa", exact: true }).click();
  const stop = page.getByRole("group", { name: /^(Tappa )?C$/ });
  const state = stop.getByLabel("Stato", { exact: true });
  const latitude = stop.getByLabel("Latitudine", { exact: true });
  const longitude = stop.getByLabel("Longitudine", { exact: true });
  await latitude.fill("45.63");
  await longitude.fill("8.88");
  await expect(latitude).toHaveValue("45.63");
  await expect(longitude).toHaveValue("8.88");
  await expect(stop).toContainText("19:00–19:30");
  await chooseWindow(page, "C", "19:00–19:30", "21:30–22:00");
  await expect(stop).toContainText("19:00–22:00");
  await state.selectOption({ label: "Da ritirare" });
  await expect(page.getByText("Giro attuale", { exact: true })).toBeVisible();
  for (const exampleStop of [firstExampleStop, secondExampleStop]) {
    await exampleStop.getByRole("button", { name: "Rimuovi tappa", exact: true }).click();
  }
  await expect(log).toContainText(/aggiunt[oa].*\bC\b|\bC\b.*aggiunt[oa]/i);
  await expect(log).toContainText(/rimoss[oa]|rimozione|scart/i);
  await expect(log).toContainText(/ricalcol/i);

  const next = page.getByRole("button", { name: "Esegui prossima tappa", exact: true });
  await next.click();
  await expect(state.locator("option:checked")).toHaveText("A bordo");
  await expect(clock).not.toHaveValue("19:20");
  await expect(log).toContainText(/ritir\w*.*\bC\b|\bC\b.*ritir\w*/i);
  const afterPickup = await clock.inputValue();
  await expect(log).toContainText(afterPickup);
  await next.click();
  await expect(state.locator("option:checked")).toHaveText("Consegnata");
  await expect(clock).not.toHaveValue(afterPickup);
  await expect(log).toContainText(/consegn\w*.*\bC\b|\bC\b.*consegn\w*/i);
  await expect(log).toContainText(await clock.inputValue());
  const origin = page.getByRole("group", { name: "Posizione rider" });
  await expect.poll(async () => Number(await origin.getByLabel("Latitudine", { exact: true }).inputValue()))
    .toBeCloseTo(Number(await latitude.inputValue()), 5);
  await expect.poll(async () => Number(await origin.getByLabel("Longitudine", { exact: true }).inputValue()))
    .toBeCloseTo(Number(await longitude.inputValue()), 5);

  await page.getByRole("button", { name: "Ripristina esempio" }).click();
  await expect(clock).toHaveValue("19:15");
  await expect(speed).toHaveValue("15");
  await expect(deliveryTime).toHaveValue("3");
  await expect(pickupTime).toHaveValue("4");
  await expect(firstExampleStop).toBeVisible();
  await expect(secondExampleStop).toBeVisible();
  await expect(stop).toHaveCount(0);
  await expect(log).not.toContainText(/19:20|\bC\b/);
});

test("the route tester uses the store's configured slot capacity within the simulated session", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.goto(`${admin}/tester/rider-path`);

  await page.getByLabel("Ora simulata", { exact: true }).fill("19:05");
  const add = page.getByRole("button", { name: "Aggiungi ordine simulato", exact: true });
  await add.click();

  const order = stopCard(page, "C");
  const map = page.getByRole("region", { name: "Mappa di Busto Arsizio" });
  const route = page.getByRole("region", { name: "Sequenza" });
  const log = page.getByRole("region", { name: "Registro eventi" });
  await expect(order.getByLabel("Stato", { exact: true })).toHaveValue("pending");
  await expect(order).toContainText("19:00–19:30");
  await expect(map.getByRole("button", { name: "C", exact: true })).toBeVisible();
  await expect(route).toContainText("Ritiro C");
  await expect(log).toContainText("Aggiunto ordine C, da ritirare.");

  await add.click();
  await expect(stopCard(page, "D")).toContainText("20:00–20:25");
  await expect(route.getByText(/min di ritardo/)).toHaveCount(0);
  await add.click();
  await expect(page.getByRole("status")).toContainText("Nessuna fascia con posto nella sessione.");
  await expect(stopCard(page, "E")).toHaveCount(0);

  await page.getByRole("button", { name: "Ripristina esempio", exact: true }).click();
  await expect(order).toHaveCount(0);
  await expect(map.getByRole("button", { name: "C", exact: true })).toHaveCount(0);
});

test("the route tester replaces the simulated stops only after validating the whole CSV", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.goto(`${admin}/tester/rider-path`);
  const clock = page.getByLabel("Ora simulata", { exact: true });
  await clock.fill("18:43");
  const importButton = page.getByRole("button", { name: "Importa CSV", exact: true });
  const header = "id;ricevuto_alle;inizio_fascia;fine_fascia;latitudine;longitudine";
  const first = "1;18:43;19:00;19:30;45,614;8,85";
  const second = "2;18:52;19:30;20:00;45,608;8,854";
  const chooseCsv = async (rows: string[], name = "ordini.csv") => {
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), importButton.click()]);
    await chooser.setFiles({ name, mimeType: "text/csv", buffer: Buffer.from([header, ...rows].join("\r\n")) });
  };

  await chooseCsv([first, second]);
  await expect(page.getByRole("status")).toContainText("Importati 2 ordini.");
  await expect(stopCard(page, "A")).toHaveCount(0);
  await expect(stopCard(page, "B")).toHaveCount(0);
  await expect(clock).toHaveValue("18:43");
  await expect(stopCard(page, "1")).toContainText("Ricevuto alle 18:43");
  await expect(stopCard(page, "2")).toContainText("19:30–20:00");
  await expect(page.getByRole("region", { name: "Mappa di Busto Arsizio" }).getByRole("button", { name: "2", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Sequenza" })).toContainText("Ritiro 1, 2");

  await chooseCsv([first, "3;18:52;20:00;19:30;45,61;8,85"]);
  await expect(page.getByRole("alert").filter({ hasText: "Riga 3" })).toContainText("Fascia oraria non valida.");
  await expect(stopCard(page, "2")).toBeVisible();
  await expect(stopCard(page, "3")).toHaveCount(0);

  await page.evaluate(() => {
    const readText = File.prototype.text;
    File.prototype.text = function () {
      const read = readText.call(this);
      if (this.name !== "lento.csv") return read;
      document.body.dataset.csvRead = "pending";
      return new Promise<string>((resolve, reject) => {
        window.addEventListener("release-csv-read", () => {
          void read.then(resolve, reject).finally(() => { delete document.body.dataset.csvRead; });
        }, { once: true });
      });
    };
  });
  const releaseRead = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("release-csv-read")));
    await expect(page.locator("body")).not.toHaveAttribute("data-csv-read", "pending");
  };
  await chooseCsv([first], "lento.csv");
  await expect(page.locator("body")).toHaveAttribute("data-csv-read", "pending");
  await chooseCsv([second]);
  await expect(page.getByRole("status")).toContainText("Importato 1 ordine.");
  await releaseRead();
  await expect(stopCard(page, "2")).toBeVisible();
  await expect(stopCard(page, "1")).toHaveCount(0);

  await chooseCsv([first], "lento.csv");
  await expect(page.locator("body")).toHaveAttribute("data-csv-read", "pending");
  await page.getByRole("button", { name: "Ripristina esempio", exact: true }).click();
  await releaseRead();
  await expect(stopCard(page, "A")).toBeVisible();
  await expect(stopCard(page, "1")).toHaveCount(0);
});

test("the route tester shares slot selections between a stop card and its map marker", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.goto(`${admin}/tester/rider-path`);

  const duration = page.getByLabel("Durata timeslot (min)", { exact: true });
  const card = stopCard(page, "A");
  const map = page.getByRole("region", { name: "Mappa di Busto Arsizio" });
  const marker = map.getByRole("button", { name: "A", exact: true });
  const mapEditor = slotEditor(map, "A");
  const cardEditor = slotEditor(card, "A");
  await expect(card).toContainText("19:00–19:30");
  await expect(stopCard(page, "B")).toContainText("19:30–20:00");

  await marker.click();
  await expect(slot(mapEditor, "19:00–19:30")).toHaveAttribute("aria-pressed", "true");
  await slot(mapEditor, "20:00–20:30").click();
  await expect(card).toContainText("20:00–20:30");
  await expect(slot(mapEditor, "19:00–19:30")).toHaveAttribute("aria-pressed", "false");
  await slot(mapEditor, "19:00–19:30").click();
  await expect(card).toContainText("19:00–20:30");
  await expect(slot(mapEditor, "19:30–20:00")).toHaveAttribute("aria-pressed", "true");
  await slot(mapEditor, "19:00–19:30").click();
  await expect(card).toContainText("19:00–19:30");
  await expect(slot(mapEditor, "19:30–20:00")).toHaveAttribute("aria-pressed", "false");
  await map.getByRole("button", { name: "Chiudi timeslot", exact: true }).click();

  await card.getByRole("button", { name: "Timeslot", exact: true }).click();
  await duration.fill("15");
  await expect(slot(cardEditor, "19:00–19:30")).toHaveAttribute("aria-pressed", "true");
  await expect(slot(cardEditor, "19:15–19:30")).toHaveCount(0);
  await duration.press("Enter");
  await expect(slot(cardEditor, "19:00–19:15")).toHaveAttribute("aria-pressed", "true");
  await expect(slot(cardEditor, "19:15–19:30")).toHaveAttribute("aria-pressed", "true");

  await duration.fill("0");
  await duration.press("Tab");
  await expect(duration).toHaveValue("15");
  await expect(slot(cardEditor, "19:15–19:30")).toHaveAttribute("aria-pressed", "true");
  await duration.fill("45");
  await duration.press("Tab");
  await expect(duration).toHaveValue("45");
  await expect(card).toContainText("Seleziona timeslot");
  await expect(page.getByRole("region", { name: "Registro eventi" })).toContainText(/timeslot/i);

  await slot(cardEditor, "18:45–19:30").click();
  await marker.click();
  await expect(slot(mapEditor, "18:45–19:30")).toHaveAttribute("aria-pressed", "true");
});

for (const [layout, viewport] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844 }]] as const) {
  test.describe(layout, () => {
    const mobile = layout === "mobile";
    test.use({ viewport, isMobile: mobile, hasTouch: mobile });

    test("the map retains its zoom, framing and clipping through stop placement", async ({ context, page }) => {
      await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
      await page.goto(`${admin}/tester/rider-path`);

      const map = page.getByRole("region", { name: "Mappa di Busto Arsizio" });
      const reference = stopCard(page, "A");
      const target = map.getByRole("button", { name: "A", exact: true });
      const card = stopCard(page, "B");
      const placement = card.getByRole("button", { name: "Posiziona sulla mappa", exact: true });
      const activate = (control: Locator) => mobile ? control.tap() : control.click();
      await reference.getByLabel("Latitudine", { exact: true }).fill("45.61265");
      await reference.getByLabel("Longitudine", { exact: true }).fill("8.8523");
      await map.scrollIntoViewIfNeeded();
      await expect.poll(async () => (await tileLayout(map)).tiles.length).toBeGreaterThan(0);
      const defaultLayout = await tileLayout(map);
      const defaultZoom = Math.max(...defaultLayout.tiles.map(({ zoom }) => zoom));
      await activate(map.getByRole("button", { name: "Ingrandisci", exact: true }));
      await expect.poll(async () => {
        const { tiles } = await tileLayout(map);
        return [...new Set(tiles.map(({ zoom }) => zoom))];
      }).toEqual([defaultZoom + 1]);
      const original = await tileLayout(map);
      await expectMapClipping(map);

      await activate(placement);
      await expect(placement).toHaveAttribute("aria-pressed", "true");
      await expect.poll(() => tileLayout(map)).toEqual(original);
      await expectMapClipping(map);

      await activate(placement);
      await expect(placement).toHaveAttribute("aria-pressed", "false");
      await expect.poll(() => tileLayout(map)).toEqual(original);
      await expectMapClipping(map);

      await activate(placement);
      await activate(target);
      await expect(placement).toHaveAttribute("aria-pressed", "false");
      await expect(slotEditor(map, "A")).toHaveCount(0);
      await expect(slotEditor(map, "B")).toHaveCount(0);
      for (const coordinate of ["Latitudine", "Longitudine"]) {
        await expect.poll(async () => Number(await card.getByLabel(coordinate, { exact: true }).inputValue()))
          .toBeCloseTo(Number(await reference.getByLabel(coordinate, { exact: true }).inputValue()), 5);
      }
      await expect.poll(() => tileLayout(map)).toEqual(original);
      await expectMapClipping(map);
    });
  });
}

test("the route tester keeps the onboard route and logs an incompatible return", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await page.goto(`${admin}/tester/rider-path`);
  const position = page.getByRole("group", { name: "Posizione rider" });
  const pizzeria = page.getByRole("group", { name: "Pizzeria" });
  const onboard = page.getByRole("group", { name: "A", exact: true });
  await page.getByRole("group", { name: "B", exact: true }).getByRole("button", { name: "Rimuovi tappa" }).click();
  for (const [group, longitude] of [[position, "8.85"], [pizzeria, "8.86"], [onboard, "8.83"]] as const) {
    await group.getByLabel("Latitudine").fill("45.611828");
    await group.getByLabel("Longitudine").fill(longitude);
  }
  const slotDuration = page.getByLabel("Durata timeslot (min)", { exact: true });
  await slotDuration.fill("1");
  await slotDuration.press("Enter");
  await chooseWindow(page, "A", "19:15–19:16", "19:24–19:25");
  await page.getByRole("button", { name: "Aggiungi tappa" }).click();
  const pending = page.getByRole("group", { name: "C", exact: true });
  await pending.getByLabel("Latitudine").fill("45.611828");
  await pending.getByLabel("Longitudine").fill("8.861");
  await chooseWindow(page, "C", "19:15–19:16", "19:26–19:27");

  const conflict = page.getByRole("alert").filter({ hasText: "Conflitto di rientro" });
  await expect(conflict).toBeVisible();
  await expect(conflict).toContainText(/A.*giro attuale.*con rientro.*fine fascia 19:25/);
  const suggested = page.getByRole("region", { name: "Sequenza" }).getByRole("listitem").filter({ hasText: "Margine" });
  await expect(suggested).toHaveCount(1);
  await expect(suggested.first()).toContainText("A");
  await expect(page.getByRole("region", { name: "Registro eventi" })).toContainText("Conflitto di rientro");
  await page.getByText("Rientro scartato", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Giro attuale" })).toContainText("Ritiro C");
  await page.getByRole("button", { name: "Esegui prossima tappa" }).click();
  await expect(onboard.getByLabel("Stato").locator("option:checked")).toHaveText("Consegnata");
  await expect(pending.getByLabel("Stato").locator("option:checked")).toHaveText("Da ritirare");
});

test("restaurant registration fits mobile and desktop and keeps the selected plan", async ({ context, page }) => {
  await context.addCookies([{ name: "host-test-role", value: "customer", url: admin }]);
  const view: RestaurantRegistrationView = {
    registration: null,
    plan: { name: "Grow", amountCents: 9900, currency: "eur", interval: "month" },
    offer: { revision: 1, months: 2, plans: [
      { id: "essential", name: "Essential", cents: 4900 }, { id: "grow", name: "Grow", cents: 9900 }
    ] }
  };
  await context.route(`${admin}${onboardingApi}/registration`, route => route.fulfill({ json: view }));
  await page.goto(`${admin}/registrazione`);
  const essential = page.getByRole("radio", { name: /Essential.*49,00/ });
  const grow = page.getByRole("radio", { name: /Grow.*99,00/ });
  await expect(essential).toBeChecked();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 860, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(essential).toBeChecked();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const first = await page.getByLabel("Nome", { exact: true }).boundingBox();
    const last = await page.getByLabel("Cognome").boundingBox();
    if (!first || !last) throw new Error("Missing registration fields");
    expect(width <= 540 ? first.y + first.height < last.y : first.x + first.width < last.x).toBe(true);
  }
  await essential.press("ArrowRight");
  await expect(grow).toBeChecked();
  await page.getByText("Essential", { exact: true }).click();
  await expect(essential).toBeChecked();
  await page.getByRole("button", { name: "Inizia la prova gratuita" }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toBeFocused();
});
