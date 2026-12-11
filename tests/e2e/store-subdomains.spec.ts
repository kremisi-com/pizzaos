import { expect, test } from "@playwright/test";
import type { GroupOrderingApi, IndividualCheckoutResult, IndividualQuote, IndividualStore } from "@pizzaos/domain";

const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3901";
const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3902";
const assigned = "https://lapizzaspeciale.pizzaos.app";
const unassigned = "https://sede-non-configurata.pizzaos.app";
const legacy = "https://bella-napoli.pizzaos.app";
const service = process.env.PIZZAOS_E2E_SERVICE_URL ?? "http://127.0.0.1:3904";

test.beforeEach(async ({ context }) => {
  // The browser uses the actual public URL shape. Route the fixture hosts only
  // to the isolated local app, with the Host it would receive from Vercel.
  await context.route(url => [assigned, unassigned, legacy].includes(url.origin), async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/pilot/v1/pilot/stream") {
      await route.abort();
      return;
    }
    const response = await route.fetch({
      url: `${client}${url.pathname}${url.search}`,
      headers: { ...await request.allHeaders(), host: url.host },
      maxRedirects: 0
    });
    await route.fulfill({ response });
  });
});

test.afterEach(async ({ context }) => {
  // Let the last group/catalog reads finish before disposing the host proxy.
  for (const page of context.pages()) await page.waitForLoadState("networkidle");
  await context.unrouteAll({ behavior: "wait" });
});

test("il superadmin pubblica Roma e il link apre menu e gruppo della stessa sede", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo?sede=roma`);
  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).fill("lapizzaspeciale");
  await page.getByRole("button", { name: "Salva e conferma", exact: true }).click();

  const link = page.getByRole("link", { name: "lapizzaspeciale.pizzaos.app" });
  await expect(link).toHaveAttribute("href", assigned);
  await link.click();
  await expect(page).toHaveURL(`${assigned}/`);
  await expect(page.getByText("Roma · Ordini aperti")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Il menu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Marinara" })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Scegli la sede" })).toHaveCount(0);
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(page.getByRole("link", { name: "Carrello · 1 articolo", exact: true })).toBeVisible();
  await page.getByRole("link", { name: /^Carrello/ }).click();
  await expect(page).toHaveURL(`${assigned}/ordina/carrello`);
  await expect(page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true })).toBeVisible();
  await expect(page.getByRole("article").filter({ has: page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }) }).getByText("1", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: /Menu$/ }).click();

  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: assigned, httpOnly: true, secure: true }]);
  const creation = page.waitForResponse(response => response.url() === `${assigned}/api/pilot/v1/pilot/groups` && response.request().method() === "POST");
  await page.getByRole("navigation", { name: "Inizia a ordinare" }).getByRole("link", { name: "Ordine di gruppo" }).click();
  await expect(page.getByRole("heading", { name: "Ordine di gruppo" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Sede", exact: true })).toHaveCount(0);
  const created = await creation;
  expect(created.ok()).toBe(true);
  const submitted: Parameters<GroupOrderingApi["create"]>[0] = created.request().postDataJSON();
  expect(submitted.storeId).toBe("roma");
  await expect(page.getByRole("textbox", { name: "Link invito" })).toHaveValue(new RegExp(`^${assigned}/ordina/gruppo/`));
  // Release this customer's active group before the independent history scenario.
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Annulla il gruppo", exact: true }).click();
  await expect(page.getByText("Gruppo annullato. I rimborsi restano consultabili in questa pagina.", { exact: true })).toBeVisible();
});

test("il dominio non associato mostra il messaggio e il pilota conserva la selezione sede", async ({ page }) => {
  await page.goto(`${unassigned}/`);
  await expect(page.getByRole("heading", { name: "Sito ordini non configurato" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Il menu" })).toHaveCount(0);
  await page.goto(`${client}/ordina`);
  const selector = page.getByRole("combobox", { name: "Scegli la sede" });
  await expect(selector.getByRole("option", { name: "Roma" })).toBeAttached();
  await expect(selector.getByRole("option", { name: "Napoli" })).toBeAttached();
});

test("riprende un carrello assistito sul dominio della sede per ritiro e consegna", async ({ context, page, request }) => {
  const headers = { origin: admin, "x-pizzaos-origin": admin,
    "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", cookie: "pizzaos-e2e-actor=superadmin" };
  const route = `${service}/v1/pilot/stores/roma`;
  const current = await request.get(route, { headers });
  expect(current.ok()).toBe(true);
  const store = await current.json() as IndividualStore;
  if (!store.orderingSubdomain) {
    const saved = await request.put(route, { headers, data: { ...store, orderingSubdomain: "lapizzaspeciale" } });
    expect(saved.ok()).toBe(true);
  }
  await context.route(url => /(^|\.)(googletagmanager|google-analytics|clarity)\.com$/.test(url.hostname), route => route.abort());
  await page.setViewportSize({ width: 390, height: 844 });
  const base = `${assigned}/ordina/carrello/assistito/2679d6cb-4531-487d-bd1f-6193f34d093`;
  await page.goto(base + "0");
  await expect(page.getByRole("link", { name: "Accedi", exact: true }).last()).toHaveAttribute("href", /ritorno=/);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "bob", url: assigned, httpOnly: true, secure: true }]);
  await page.reload();
  await expect(page.getByText("Il carrello è scaduto o non è disponibile per questo account.")).toBeVisible();
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: assigned, httpOnly: true, secure: true }]);
  let submissions = 0;
  page.on("request", item => { if (item.method() === "POST" && item.url().endsWith("/checkouts")) submissions++; });
  for (const [suffix, mode] of [["0", "pickup"], ["1", "delivery"]]) {
    await page.goto(base + suffix);
    await expect(page.getByRole("heading", { name: "Carrello preparato con ChatGPT" })).toBeVisible();
    await expect(page.getByText("2 × Pizza", { exact: true })).toBeVisible();
    const confirm = page.getByRole("button", { name: mode === "pickup" ? "Usa questo carrello" : "Sostituisci carrello" });
    await confirm.click();
    await expect(page).toHaveURL(`${assigned}/ordina/carrello`);
    const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "{}").cart);
    expect(draft).toMatchObject({ storeId: "roma", mode, lines: [{ productId: "pizza", quantity: 2 }] });
  }
  expect(submissions).toBe(0);
});

test("Bella Napoli conserva il pilota fino all’assegnazione e poi apre solo la sede Napoli", async ({ page, context }) => {
  await page.goto(`${legacy}/`);
  await expect(page).toHaveURL(`${legacy}/`);
  const selector = page.getByRole("combobox", { name: "Scegli la sede" });
  await expect(selector.getByRole("option", { name: "Roma" })).toBeAttached();
  await expect(selector.getByRole("option", { name: "Napoli" })).toBeAttached();
  await selector.selectOption({ label: "Roma" });
  await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeVisible();

  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true }]);
  await page.goto(`${admin}/operazioni/profilo?sede=napoli`);
  await page.getByRole("textbox", { name: /^Sottodominio ordini/ }).fill("bella-napoli");
  await page.getByRole("button", { name: "Salva e conferma", exact: true }).click();
  const link = page.getByRole("link", { name: "bella-napoli.pizzaos.app" });
  await expect(link).toHaveAttribute("href", legacy);
  await link.click();

  await expect(page).toHaveURL(`${legacy}/`);
  await expect(page.getByText("Napoli · Ordini aperti")).toBeVisible();
  await expect(page.getByRole("button", { name: "Aggiungi Marinara", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toHaveCount(0);
  await expect(selector).toHaveCount(0);
});

test("l’oscuramento chiude il menu e conserva lo storico privato sullo stesso sottodominio", async ({ context, page, request }) => {
  test.setTimeout(240_000);
  await context.route(url => /(^|\.)(googletagmanager|google-analytics|clarity)\.com$/.test(url.hostname), route => route.abort());
  const headers = { origin: assigned, "x-pizzaos-origin": assigned,
    "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", cookie: "pizzaos-e2e-actor=alice" };
  const adminHeaders = { ...headers, origin: admin, "x-pizzaos-origin": admin, cookie: "pizzaos-e2e-actor=superadmin" };
  let revision = "0";
  const changeVisibility = async (hidden: boolean) => {
    const response = await request.patch(`${service}/v1/pilot/restaurant-onboarding/stores/roma/site-visibility`, {
      headers: adminHeaders, data: { expectedRevision: revision, hidden }
    });
    expect(response.ok()).toBe(true);
    revision = (await response.json() as { revision: string }).revision;
  };
  const profile = await request.get(`${service}/v1/pilot/stores/roma`, { headers: adminHeaders });
  expect(profile.ok()).toBe(true);
  const current = await profile.json() as IndividualStore;
  if (!current.orderingSubdomain) {
    const saved = await request.put(`${service}/v1/pilot/stores/roma`, {
      headers: adminHeaders, data: { ...current, orderingSubdomain: "lapizzaspeciale" }
    });
    expect(saved.ok()).toBe(true);
  }
  const catalog = await request.get(`${service}/v1/pilot/stores/roma`, { headers });
  expect(catalog.ok()).toBe(true);
  const store = await catalog.json() as IndividualStore;
  const cachedImageUrl = new URL("/_next/image", client);
  cachedImageUrl.search = new URLSearchParams({ url: "/api/pilot/v1/pilot/stores/roma/offer-images/banner", w: "640", q: "75" }).toString();
  const optimizedImage = await request.get(cachedImageUrl.toString());
  expect(optimizedImage.status()).toBe(400);
  expect(await optimizedImage.text()).toContain('"url" parameter is not allowed');
  const cart = { storeId: store.id, mode: "pickup", slotId: store.slots[0]?.id, notes: "",
    lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] };
  const quote = await request.post(`${service}/v1/pilot/quote`, { headers, data: { cart } });
  expect(quote.ok()).toBe(true);
  const checkout = await request.post(`${service}/v1/pilot/checkouts`, { headers, data: {
    cart, fingerprint: (await quote.json() as IndividualQuote).fingerprint, phone: "+393331234567",
    method: "cash", idempotencyKey: "hidden-site-existing-order"
  } });
  expect(checkout.ok()).toBe(true);
  const { order } = await checkout.json() as IndividualCheckoutResult;
  const setCustomer = (value: string) => context.addCookies([
    { name: "pizzaos-e2e-actor", value, url: assigned, httpOnly: true, secure: true }
  ]);
  await setCustomer("alice");
  await changeVisibility(true);
  try {
    await page.goto(`${assigned}/ordina`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Sito ordini temporaneamente non disponibile" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Il menu" })).toHaveCount(0);
    await page.goto(`${assigned}/ordina/ordini`, { waitUntil: "domcontentloaded" });
    const privateOrder = page.getByRole("article", { name: `Ordine in corso ${order.id}`, exact: true });
    await expect(privateOrder).toBeVisible({ timeout: 60_000 });
    await setCustomer("bob");
    const history = page.waitForResponse(response => response.url() === `${assigned}/api/pilot/v1/pilot/orders`);
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await (await history).json()).toEqual([]);
    await expect(privateOrder).toHaveCount(0);
  } finally {
    await changeVisibility(false);
  }
});
