import { expect, test } from "@playwright/test";
import type { IndividualCart, IndividualCheckoutResult, IndividualDraft, IndividualStore } from "@pizzaos/domain";

// Runs against two real Next applications and a seeded, isolated service.
// The harness alone authenticates pizzaos-e2e-actor cookies (never production auth).
// Seed contract: an accepting store 'Roma', available product 'Pizza', future slots,
// customer actor 'alice' and an operator of Roma named 'operator'.
const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3001";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3002";

test("guest draft survives reload and sign-in, cash pickup reaches completed in operations", { tag: "@pilot-pickup" }, async ({ browser, page, context }) => {
  await page.goto(`${clientOrigin}/ordina`);
  await expect(page.getByRole("heading", { name: "La tua prossima pizza." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Consegna e pagamento", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Scegli la sede")).toBeVisible();
  await page.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Consegna e pagamento", exact: true })).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => {
    const raw = window.localStorage.getItem("pizzaos.individual-cart.v1");
    if (!raw) return 0;
    const draft: { cart: { lines: { quantity: number }[] } } = JSON.parse(raw);
    return draft.cart.lines.reduce((sum, line) => sum + line.quantity, 0);
  })).toBe(1);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Consegna e pagamento", exact: true })).toHaveCount(0);
  await page.goto(`${clientOrigin}/ordina/checkout`);
  await expect(page.getByRole("region", { name: "Consegna e pagamento", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verifica disponibilità e totale" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Accedi per completare l'ordine" })).toBeVisible();

  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.reload();
  await page.goto(`${clientOrigin}/ordina/checkout`);
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await page.getByRole("radio", { name: "Contanti al ritiro o alla consegna", exact: true }).check();

  const operationsContext = await browser.newContext();
  try {
    await operationsContext.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
    const operations = await operationsContext.newPage();
    await operations.goto(`${adminOrigin}/operazioni`);
    await expect(operations.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await operations.getByLabel("Negozio Attivo", { exact: true }).selectOption({ label: "Roma" });
    const awaiting = operations.getByRole("group", { name: "Da accettare", exact: true });
    await expect(awaiting.getByText("0", { exact: true })).toBeVisible();

    const checkoutResponse = page.waitForResponse(response => response.url().endsWith("/v1/pilot/checkouts") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Conferma e invia ordine" }).click();
    const checkout = await checkoutResponse;
    expect(checkout.ok()).toBe(true);
    const { order } = await checkout.json() as IndividualCheckoutResult;
    await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Segui l'ordine", exact: true }).click();
    await expect(page.getByRole("heading", { name: "In attesa del ristorante", exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "In attesa del ristorante", exact: true })).toBeVisible();
    await expect(awaiting.getByText("1", { exact: true })).toBeVisible();

    const navigation = operations.getByRole("navigation", { name: "Navigazione admin" });
    await navigation.getByRole("link", { name: "Ordini", exact: true }).click();
    const orderButton = operations.getByRole("button", { name: `Apri ordine ${order.id} di Alice`, exact: true });
    const orderRow = operations.getByRole("row").filter({ has: orderButton });
    await expect(orderRow.getByText("Alice", { exact: true })).toBeVisible();
    await expect(orderRow.getByText("Da accettare", { exact: true })).toBeVisible();
    await orderButton.click();
    const detail = operations.getByRole("article").filter({ hasText: order.id });
    await expect(detail).toContainText("Pizza");
    await expect(detail).toContainText(/contanti|da incassare/i);
    await detail.getByRole("button", { name: "Accetta ordine", exact: true }).click();
    await expect(detail.getByText("Accettato", { exact: true })).toBeVisible();
    for (const label of ["Inizia preparazione", "Segna pronto", "Completa ordine"]) {
      await detail.getByRole("button", { name: label, exact: true }).click();
    }
    await expect(detail.getByText("Completato", { exact: true })).toBeVisible();
    await navigation.getByRole("link", { name: "Dashboard", exact: true }).click();
    await expect(awaiting.getByText("0", { exact: true })).toBeVisible();
    await expect(page.getByRole("article", { name: `Ordine ${order.id}`, exact: true }).getByText("Completato", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Annulla ordine/i })).toHaveCount(0);
  } finally {
    await operationsContext.close();
  }
});

test("delivery requires a selected street number and sends its point to the quote after access", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const chosenAddress = { text: "Via Verdi 10, Roma", latitude: 41.91, longitude: 12.51 };
  await page.route("**/v1/pilot/stores/roma/delivery-address-search", async route => {
    expect(route.request().method()).toBe("POST");
    const { query } = route.request().postDataJSON() as { query: string };
    if (query === "Via Ricerca Interrotta") {
      await route.fulfill({ status: 503, json: { code: "unavailable", message: "Ricerca indirizzi non disponibile." } });
      return;
    }
    const results = query === "Via Ver"
      ? [{ kind: "street", text: "Via Verdi, Roma" }]
      : query === "Via Verdi 10"
        ? [{ kind: "address", ...chosenAddress }]
        : [];
    await route.fulfill({ json: results });
  });

  await page.goto(`${clientOrigin}/ordina`);
  await page.getByLabel("Scegli la sede").selectOption("roma");
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.goto(`${clientOrigin}/ordina/checkout`);
  await page.getByRole("radio", { name: "Consegna a domicilio", exact: true }).check();
  const address = page.getByLabel("Indirizzo completo", { exact: true });
  const confirm = page.getByRole("button", { name: "Conferma e invia ordine" });
  await expect(address).toHaveCount(1);
  await expect(page.getByLabel(/^(Latitudine|Longitudine)$/i)).toHaveCount(0);
  await expect(confirm).toBeDisabled();

  await address.fill("Via Ver");
  await expect(page.getByRole("option", { name: /^Via Verdi, Roma\b/ })).toBeVisible();
  await address.press("ArrowDown");
  await address.press("Enter");
  await expect(address).toHaveValue(/^Via Verdi/);
  await expect(page.getByText(/(?:aggiungi|inserisci|indica).*civico/i).first()).toBeVisible();
  await expect(confirm).toBeDisabled();

  await address.fill("Via Verdi 10");
  const option = page.getByRole("option", { name: chosenAddress.text, exact: true });
  await expect(option).toBeVisible();
  await expect(confirm).toBeDisabled();
  const pendingQuote = page.waitForResponse(response => response.url().endsWith("/v1/pilot/quote") && response.request().method() === "POST");
  await option.click();
  await expect(address).toHaveValue(chosenAddress.text);
  await expect(confirm).toBeEnabled();
  const quote = await pendingQuote;
  const { cart } = quote.request().postDataJSON() as { cart: IndividualCart };
  expect(cart.mode).toBe("delivery");
  expect(cart.address).toEqual(chosenAddress);
  expect(quote.ok()).toBe(true);
  expect(await quote.json()).toMatchObject({ deliveryCents: 200, totalCents: 1000 });
  const summary = page.getByRole("heading", { name: "Riepilogo da confermare" });
  await expect(summary).toBeVisible();

  await address.fill("Via Inventata 99");
  await expect(confirm).toBeDisabled();
  await expect(summary).toHaveCount(0);
  await expect(page.getByText(/via.*civico.*comune/i).first()).toBeVisible();

  const unavailable = page.waitForResponse(response => response.url().endsWith("/roma/delivery-address-search") && response.status() === 503);
  await address.fill("Via Ricerca Interrotta");
  await unavailable;
  await expect(address).toBeEditable();
  await expect(confirm).toBeDisabled();
  await address.fill("Via Verdi 10");
  await expect(option).toBeVisible();
  await page.getByRole("radio", { name: "Ritiro in pizzeria", exact: true }).check();
  await expect(address).toHaveCount(0);
  await expect(confirm).toBeEnabled();
});

test("delivery reuses an older cart and recovers the original checkout request", async ({ context, page }) => {
  const savedAddress = { text: "Via Verdi 10, Roma", latitude: 41.91, longitude: 12.51, coordinatesAt: Date.now() - 86400000 };
  const draft: IndividualDraft = {
    version: 1,
    updatedAt: new Date().toISOString(),
    cart: {
      storeId: "roma", mode: "delivery", slotId: null, notes: "",
      lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }],
      address: savedAddress,
    },
  };
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.addInitScript(savedCart => {
    const key = "pizzaos.individual-cart.v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(savedCart));
  }, draft);
  const checkout = "**/v1/pilot/checkouts";
  await page.route(checkout, route => route.fulfill({
    status: 503, json: { code: "unavailable", message: "Invio temporaneamente non disponibile." },
  }));

  await page.goto(`${clientOrigin}/ordina`);
  await page.goto(`${clientOrigin}/ordina/checkout`);
  await expect(page.getByRole("region", { name: "Verifica del carrello", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Conferma gli aggiornamenti", exact: true }).click();
  const address = page.getByLabel("Indirizzo completo", { exact: true });
  await expect(address).toHaveValue(savedAddress.text);
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Riepilogo da confermare" })).toBeVisible();
  await expect(page.getByText(/3331234567/)).toBeVisible();
  const original = page.waitForRequest(checkout);
  await page.getByRole("button", { name: "Conferma e invia ordine" }).click();
  const originalBody = (await original).postDataJSON() as { cart: IndividualCart };
  expect(originalBody.cart.address).toEqual(savedAddress);

  const recover = page.getByRole("button", { name: "Recupera tentativo ordine" });
  await expect(recover).toBeEnabled();
  // The approved checkout gives recovery precedence over editing delivery details.
  await expect(address).toHaveCount(0);
  await page.goto(`${clientOrigin}/ordina/carrello`);
  await page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
  await page.reload();
  await page.goto(`${clientOrigin}/ordina/checkout`);
  await expect(address).toHaveCount(0);
  const retry = page.waitForRequest(checkout);
  await recover.click();
  expect((await retry).postDataJSON()).toEqual(originalBody);
  const remaining = await page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null") as IndividualDraft | null);
  expect(remaining?.cart.lines[0].quantity).toBe(2);
  expect(remaining?.cart.address).toEqual(savedAddress);
});

test("the live admin sidebar switches tools and restricts store management to superadmin", async ({ browser, context, page }) => {
  test.setTimeout(90_000);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(adminOrigin);
  const navigation = page.getByRole("navigation", { name: "Navigazione admin" });
  const sections = ["Dashboard", "Ordini", "Menu", "Magazzino", "Clienti", "Marketing", "Analytics & AI", "Consegne", "Integrazioni", "Profilo"];
  await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link")).toHaveText(sections);

  await page.getByRole("button", { name: "Nascondi sidebar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Mostra sidebar", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mostra sidebar", exact: true }).click();
  await expect(navigation.getByRole("link")).toHaveText(sections);

  for (const section of sections.slice(2)) {
    await navigation.getByRole("link", { name: section, exact: true }).click();
    await expect(page.getByRole("heading", { name: section === "Menu" ? "Il tuo menu" : section, exact: true })).toBeVisible();
    if (section === "Menu") {
      await expect(page.getByRole("status").filter({ hasText: /^Menu pubblicato$/ })).toBeVisible();
      await expect(page.getByRole("region", { name: "Anteprima menu", exact: true }).getByText("Pizza", { exact: true })).toBeVisible();
    }
    if (section === "Magazzino") await expect(page.getByLabel("Nome ingrediente 1", { exact: true })).toHaveValue("Impasto");
  }
  await expect(page.getByLabel("Nome sede", { exact: true })).toHaveValue("Roma");
  await expect(page.getByRole("button", { name: "Nuova sede", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Invita operatore", exact: true })).toHaveCount(0);

  const superadmin = await browser.newContext();
  try {
    await superadmin.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
    const romaResponse = await superadmin.request.get(`${adminOrigin}/api/pilot/v1/pilot/stores/roma`);
    expect(romaResponse.ok()).toBe(true);
    const roma = await romaResponse.json() as IndividualStore;
    const runId = Date.now();
    const store: IndividualStore = { ...roma, id: `torino-${runId}`, name: `Torino ${runId}`, acceptingOrders: false };
    const storeEndpoint = `${adminOrigin}/api/pilot/v1/pilot/stores/${store.id}`;
    const headers = { origin: adminOrigin };
    expect((await superadmin.request.put(storeEndpoint, { headers, data: store })).ok()).toBe(true);

    const management = await superadmin.newPage();
    await management.goto(`${adminOrigin}/operazioni`);
    await expect(management.getByRole("link", { name: "Nuova sede", exact: true })).toBeVisible();
    await management.getByRole("link", { name: "Roma", exact: true }).click();
    await management.getByRole("link", { name: "Entra nella pizzeria", exact: true }).click();
    await expect(management.getByLabel("Contesto super admin")).toContainText("Pizzeria: Roma");
    await management.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Profilo", exact: true }).click();
    await expect(management.getByRole("button", { name: "Invita operatore", exact: true })).toBeVisible();

    await page.reload();
    const storePicker = page.getByLabel("Negozio Attivo", { exact: true });
    await expect(storePicker).toHaveValue("roma");
    await expect(storePicker.getByRole("option", { name: store.name, exact: true, includeHidden: true })).toHaveCount(0);
    expect((await superadmin.request.post(`${storeEndpoint}/invitations`, { headers, data: { email: "operator@example.test" } })).ok()).toBe(true);

    await page.reload();
    await storePicker.selectOption({ label: store.name });
    const profile = navigation.getByRole("link", { name: "Profilo", exact: true });
    const storeName = page.getByLabel("Nome sede", { exact: true });
    await profile.click();
    await expect(storeName).toHaveValue(store.name);
    const updatedName = `${store.name} aggiornata`;
    await storeName.fill(updatedName);
    await storeName.blur();
    await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
    await navigation.getByRole("link", { name: "Dashboard", exact: true }).click();
    await profile.click();
    await expect(storeName).toHaveValue(updatedName);
    await storePicker.selectOption({ label: "Roma" });
    await expect(storeName).toHaveValue("Roma");
  } finally {
    await superadmin.close();
  }
});

test("admin creates a store only after explicitly confirming a candidate and reloads the chosen address", async ({ context, page }) => {
  test.setTimeout(90_000);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${adminOrigin}/operazioni`);
  await page.getByRole("link", { name: "Nuova sede", exact: true }).click();
  const storeId = `torino-indirizzo-${Date.now()}`;
  await page.getByLabel("Identificativo sede", { exact: true }).fill(storeId);
  await page.getByLabel("Nome sede", { exact: true }).fill("Torino Via Verdi");
  await expect(page.getByLabel("Latitudine della sede", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Longitudine della sede", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Geoapify", exact: true })).toHaveAttribute("href", "https://www.geoapify.com/");
  await expect(page.getByRole("link", { name: "OpenStreetMap", exact: true })).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");

  const address = page.getByRole("textbox", { name: "Indirizzo della sede", exact: true });
  const search = page.getByRole("button", { name: "Cerca indirizzo", exact: true });
  const create = page.getByRole("button", { name: "Crea sede", exact: true });
  const first = page.getByRole("button", { name: "Conferma Via Verdi 10, Torino", exact: true });
  const second = page.getByRole("button", { name: "Conferma Via Verdi 20, Torino", exact: true });
  await expect(create).toBeDisabled();
  await address.fill("Via Verdi, Torino");
  await search.click();
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await expect(create).toBeDisabled();
  await first.click();
  await expect(create).toBeEnabled();

  await address.fill("Via Verdi 20, Torino");
  await expect(create).toBeDisabled();
  await search.click();
  await expect(second).toBeVisible();
  await expect(first).toHaveCount(0);
  await expect(create).toBeDisabled();
  await second.click();
  const write = page.waitForResponse(response => response.url().endsWith(`/v1/pilot/stores/${storeId}`) && response.request().method() === "PUT");
  await create.click();
  expect((await write).ok()).toBe(true);
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();

  await page.reload();
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption(storeId);
  await expect(address).toHaveValue("Via Verdi 20, Torino");
});

test("admin discards address results for an edited search and can still save a legacy profile", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${adminOrigin}/operazioni`);
  await page.getByLabel("Negozio Attivo", { exact: true }).selectOption("roma");
  await page.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Profilo", exact: true }).click();
  const address = page.getByRole("textbox", { name: "Indirizzo della sede", exact: true });
  const search = page.getByRole("button", { name: "Cerca indirizzo", exact: true });
  const save = page.getByRole("button", { name: "Salva configurazione", exact: true });
  const endpoint = "**/v1/pilot/stores/roma/address-search";
  await expect(address).toHaveValue("");
  await expect(save).toHaveCount(0);

  let releaseResponse = () => {};
  const waitForEdit = new Promise<void>(resolve => { releaseResponse = resolve; });
  await page.route(endpoint, async route => {
    const response = await route.fetch();
    await waitForEdit;
    await route.fulfill({ response });
  }, { times: 1 });
  const request = page.waitForRequest(endpoint);
  try {
    await address.fill("Via Verdi, Torino");
    await search.click();
    await request;
    await address.fill("Località inesistente");
    await expect(save).toHaveCount(0);
  } finally {
    releaseResponse();
  }

  const noMatches = page.waitForResponse(response => response.url().endsWith("/roma/address-search") && response.request().postData()?.includes("Località inesistente") === true);
  await search.click();
  expect(await (await noMatches).json()).toEqual([]);
  await expect(page.getByRole("button", { name: /^Conferma Via Verdi/ })).toHaveCount(0);
  await expect(save).toHaveCount(0);

  await address.clear();
  await expect(save).toHaveCount(0);
  const name = page.getByLabel("Nome sede", { exact: true });
  await name.fill("Roma aggiornata");
  await name.blur();
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
  const saved = await context.request.get(`${adminOrigin}/api/pilot/v1/pilot/stores/roma`);
  expect(saved.ok()).toBe(true);
  expect(await saved.json()).toMatchObject({ latitude: 41.9, longitude: 12.5 });
});


test("l'invito Stripe mantiene la sede all'accesso e non avvia il collegamento da solo", async ({ page, context }) => {
  const destination = "/operazioni/integrazioni?sede=roma";
  const writes: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && request.url().includes("/connect")) writes.push(request.url());
  });
  await page.goto(adminOrigin + destination + "&returnTo=https://example.invalid");
  for (const provider of ["google", "nodemailer"]) {
    await expect(page.locator(`form[action$="/signin/${provider}"] input[name="callbackUrl"]`)).toHaveValue(destination);
  }
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(adminOrigin + "/operazioni/integrazioni?sede=inesistente");
  await expect(page).toHaveURL(adminOrigin + "/operazioni/ordini");
  await page.goto(adminOrigin + destination + "&sede=altra");
  await expect(page).toHaveURL(adminOrigin + "/operazioni/ordini");
  // The server authorized Roma, but browser access has changed in the meantime.
  await page.route("**/api/pilot/v1/pilot/session", async route => {
    const response = await route.fetch();
    await route.fulfill({ json: { ...await response.json(), storeIds: ["altra"] } });
  });
  await page.route("**/api/pilot/v1/pilot/stores", route => route.fulfill({ json: [{ id: "altra", name: "Altra" }] }));
  await page.goto(adminOrigin + destination);
  await expect(page.getByText("Nessuna sede assegnata.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Stripe per gli ordini" })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Integrazioni avvia entrambi i percorsi Stripe per la sede del titolare", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  const store = adminOrigin + "/api/pilot/v1/pilot/restaurant-onboarding/stores/roma";
  await page.route(store, route => route.fulfill({ json: {
    storeId: "roma", name: "Roma", canManage: true, connectStatus: "not_connected", invoices: []
  } }));
  await page.route(store + "/connect", route => route.fulfill({
    json: { url: "https://connect.stripe.com/" + route.request().postDataJSON().mode }
  }));
  await page.route("https://connect.stripe.com/**", route => route.fulfill({ body: "Stripe" }));
  for (const [name, mode] of [["Apri un conto Stripe", "new"], ["Collega un conto esistente", "existing"]]) {
    await page.goto(adminOrigin + "/operazioni/integrazioni?sede=roma");
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page).toHaveURL("https://connect.stripe.com/" + mode);
  }
});

test("admin sidebar restores every section and the active store after reload", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${adminOrigin}/operazioni`);
  const selector = page.getByLabel("Negozio Attivo", { exact: true });
  await expect(selector).toHaveValue("roma");
  for (const [label, path] of [
    ["Ordini", "ordini"], ["Menu", "menu"], ["Magazzino", "magazzino"],
    ["Clienti", "clienti"], ["Marketing", "marketing"], ["Analytics & AI", "analytics"], ["Consegne", "consegne"],
    ["Integrazioni", "integrazioni"], ["Profilo", "profilo"], ["Dashboard", "dashboard"]
  ]) {
    await page.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(`${adminOrigin}/operazioni/${path}`);
    await page.reload();
    await expect(page.getByRole("heading", { name: label, exact: true }).first()).toBeVisible();
    await expect(selector).toHaveValue("roma");
  }
  await expect.poll(() => page.evaluate(() => localStorage.getItem("pizzaos:admin:active-store:v1"))).toBe("roma");
  await page.getByRole("link", { name: "Ordini", exact: true }).click();
  await page.getByRole("link", { name: "Menu", exact: true }).click();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Ordini", exact: true })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Menu", exact: true })).toBeVisible();
  const missing = await page.goto(`${adminOrigin}/operazioni/inesistente`);
  expect(missing?.status()).toBe(404);
});

test("da Sandbox il SuperAdmin torna al Pilot con la sola sessione di destinazione", async ({ context, page }) => {
  const pilot = "https://admin.pilot.pizzaos.app/piattaforma";
  await context.addCookies([
    { name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true },
    { name: "pilot-session", value: "fixture", url: pilot, httpOnly: true, sameSite: "Lax" }
  ]);
  await page.route("**/restaurant-onboarding/platform?*", route => route.fulfill({ json: {
    releaseTarget: "sandbox", restaurants: [], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0
  } }));
  await context.route("https://**.pizzaos.app/**", route => route.fulfill({ body: "Pilot" }));
  await page.goto(adminOrigin + "/piattaforma?pizzeria=roma#token=privato");
  await page.getByLabel("Ambiente: Sandbox").click();
  const menu = page.getByRole("list", { name: "Ambiente" });
  await expect(menu.getByText("Non attivo")).toHaveCount(1);
  const [request] = await Promise.all([
    page.waitForRequest(pilot),
    menu.getByRole("link", { name: /Pilot/ }).click()
  ]);
  await expect(page).toHaveURL(pilot);
  expect(request.method()).toBe("GET");
  expect(await request.headerValue("referer")).toBeNull();
  expect(await request.headerValue("cookie")).toBe("pilot-session=fixture");
  expect(await context.cookies(adminOrigin)).toContainEqual(expect.objectContaining({ name: "pizzaos-e2e-actor", value: "superadmin" }));
});

test("SuperAdmin riconosce il Pilot senza aprire destinazioni commerciali", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  const outside: string[] = [];
  await context.route("https://**.pizzaos.app/**", route => {
    outside.push(route.request().url());
    return route.abort();
  });
  let classified = true;
  await page.route("**/restaurant-onboarding/platform?*", route => route.fulfill({ json: {
    releaseTarget: classified ? "pilot" : undefined, restaurants: [], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0
  } }));
  for (const width of [1280, 390, 320, 768]) {
    await page.setViewportSize({ width, height: 640 });
    const url = adminOrigin + "/piattaforma/pizzerie?environment=production";
    await page.goto(url);
    const selector = page.getByLabel("Ambiente: Pilot");
    await expect(selector).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(selector).toBeInViewport();
    await selector.press("Enter");
    const list = page.getByRole("list", { name: "Ambiente" });
    await expect(list.getByText("Non attivo")).toHaveCount(2);
    for (const domain of ["pilot.pizzaos.app", "sandbox.pizzaos.app", "pizzaos.app"]) {
      await list.getByText(domain, { exact: true }).click();
    }
    expect(await list.evaluate(node => node.getBoundingClientRect().left >= 0 && node.getBoundingClientRect().right <= innerWidth)).toBe(true);
    await expect(list.getByRole("link")).toHaveCount(0);
    await selector.press("Escape");
    await expect(list).toBeHidden();
    await expect(page).toHaveURL(url);
  }
  await page.route("**/restaurant-onboarding/platform/proposals", route => route.fulfill({ status: 503, json: {} }));
  await page.goto(adminOrigin + "/piattaforma/proposte?pizzeria=roma");
  await expect(page.getByLabel("Ambiente: Pilot")).toBeVisible();
  classified = false;
  await page.reload();
  await expect(page.getByLabel("Ambiente: Pilot")).toHaveCount(0);
  expect(outside).toEqual([]);
  expect(context.pages()).toHaveLength(1);
});

test("il superadmin modifica il programma e annulla il preavviso del PC sul pilota", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.route("**/restaurant-onboarding/platform?*", route => route.fulfill({ json: {
    canReadAgents: true, sentryPilot: true, restaurants: [], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0
  } }));
  await page.route("**/platform/agents/run", route => route.fulfill({ json: { run: null } }));
  const tasks = [
    { id: "T004", title: "Configurazione", priority: "P0", owner: "tech", collaborators: [],
      criterion: "Verifica", dependencies: "—", status: "In corso" },
    { id: "T005", title: "Collaudo telefono", priority: "P0", owner: "tech", collaborators: [],
      criterion: "Prova del dispositivo", dependencies: "T004", status: "In corso" },
    { id: "T032", title: "Notifiche", priority: "P1", owner: "tech", collaborators: [],
      criterion: "Verifica", dependencies: "T013,T014", status: "Da avviare" },
    { id: "T041", title: "Reparti", priority: "P1", owner: "tech", collaborators: [],
      criterion: "Verifica", dependencies: "T040", status: "In corso" }
  ];
  await page.route("**/platform/agents", route => route.fulfill({ json: [{
    capturedAt: "2026-12-28T22:00:00Z", revision: "abcdef12", objectives: ["Pilota"], summary: "Rapporto",
    agents: [{ id: "tech", name: "Tecnologia", mission: "Verifica", assessment: "Attività" }], tasks
  }] }));
  const plan = { enabled: true, wake: "08:00", start: "23:00", idle: 30, interval: 15, cutoff: 60, warning: 60 };
  const now = "2026-12-28T22:00:00Z";
  const state = { plan, revision: 1, night: "2026-12-29", hold: false, now, busy: false,
    contact: { observedAt: now, reason: "warning", revision: 1 } };
  let revision = 0;
  let paused = false;
  let policy = 0;
  const grants = new Map<string, number>();
  const scope = "f".repeat(64);
  const history: object[] = [];
  await page.route("**/platform/agents/execution", route => {
    if (route.request().method() === "POST") {
      const change = route.request().postDataJSON();
      revision++;
      if (change.id) {
        expect(change).toMatchObject({ action: "authorize", scope, expected: 0 });
        expect(grants.has(change.id)).toBe(false);
        grants.set(change.id, revision);
      } else {
        expect(change).toMatchObject({ action: "pause", expected: policy });
        paused = true;
        policy = revision;
      }
      history.unshift({ revision, at: now, operation: change.operation, value: change.id
        ? { id: change.id, stage: "authorized" } : { paused } });
    }
    return route.fulfill({ json: { paused, policy, today: 0, open: false, history, planning: {
      vision:{ goals:"Prima pizzeria",priorities:"P0",constraints:"Pilota" }, visionRevision:0, limitsRevision:0,
      limits:{ total:16, reviews:4, interventions:12, proposals:3, categories:["Grafica"] },
      history:[], proposals:[], reviews:[], reviewsToday:0, interventionsToday:0, reviewOpen:false, interventionOpen:true,
      version:0,catalog:""
    }, tasks: tasks.map(task => ({
      task, revision: grants.get(task.id) ?? 0, scope, waiting: task.id === "T032" ? ["T013", "T014"] : [],
      eligible: task.id !== "T004",
      delegation: task.id === "T004" ? { kind: "human", human: "Configura i numeri" }
        : task.id === "T005" ? { kind: "mixed", human: "Ricevi i codici", criterion: "Verifica le scadenze locali" }
        : { kind: "agent", readOnly: false },
      current: grants.has(task.id) ? { stage: "authorized" } : undefined
    })) } });
  });
  await page.route("**/platform/agents/power", route => {
    if (route.request().method() === "POST") {
      const change = route.request().postDataJSON();
      if ("patch" in change) {
        expect(change.patch).toEqual({ wake: "08:30" });
        Object.assign(state.plan, change.patch);
      } else {
        expect(change).toEqual({ night: state.night, expected: false, hold: true });
        state.hold = true;
      }
      state.revision++;
    }
    return route.fulfill({ json: state });
  });
  await page.goto(adminOrigin + "/piattaforma/agenti");
  const execution = page.getByRole("region", { name: "Esecuzione autonoma" });
  await expect(execution.getByText("Avvii oggi · 0/16")).toBeVisible();
  await execution.getByText("Vision", { exact:true }).click();
  await expect(execution.getByLabel("Obiettivi")).toHaveValue("Prima pizzeria");
  await execution.getByText("Categorie automatiche · Avvii al giorno").click();
  await expect(execution.getByRole("spinbutton", { name:"Revisioni al giorno" })).toHaveValue("4");
  await execution.locator("summary").filter({ hasText: /^Autorizza$/ }).click();
  await expect(execution.getByText("Richiede intervento umano")).toBeVisible();
  await expect(execution.getByText("In attesa di T013, T014")).toBeVisible();
  await execution.getByRole("checkbox", { name: "Delegabili ora" }).check();
  await expect(execution.getByText("Richiede intervento umano")).toHaveCount(0);
  await execution.getByText("P0 · T005 · Collaudo telefono").click();
  await expect(execution.getByText("Verifica le scadenze locali")).toBeVisible();
  await execution.getByRole("button", { name: "Autorizza solo la parte dell’agente" }).click();
  await expect(execution.getByRole("button", { name: "Revoca" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Attività", exact: true }).click();
  await expect(page.getByText("In coda", { exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: "P1 · T041 Reparti" }).click();
  await page.getByRole("button", { name: "Autorizza", exact: true }).click();
  await expect(execution.getByRole("button", { name: "Revoca" })).toHaveCount(2);
  expect([...grants.keys()]).toEqual(["T005", "T041"]);
  await page.setViewportSize({ width: 1280, height: 720 });
  await execution.getByRole("button", { name: "Pausa" }).click();
  await expect(execution.getByRole("button", { name: "Riprendi" })).toBeVisible();
  const pc = page.getByRole("region", { name: "PC Andrea" });
  await expect(pc.getByText("Preavviso di ibernazione")).toBeVisible();
  await pc.getByRole("button", { name: "Mantieni acceso stanotte" }).click();
  await expect(pc.getByText("In attesa del PC")).toBeVisible();
  await pc.getByLabel("Risveglio", { exact: true }).fill("08:30");
  await pc.getByRole("button", { name: "Salva" }).click();
  await expect.poll(() => state.revision).toBe(3);
  await page.reload();
  await expect(pc.getByLabel("Risveglio", { exact: true })).toHaveValue("08:30");
  await expect(pc.getByText("Ripristina programma")).toBeVisible();
});

test("il superadmin promuove la demo e ritrova entrambe le versioni dopo la ricarica", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  let linked = false;
  await page.route("**/restaurant-onboarding/platform?*", route => route.fulfill({ json: {
    environment: "production", commercialStores: [{ environment: "sandbox", name: "Roma", id: "roma", linked }],
    restaurants: linked ? [{ storeId: "roma", registrationId: null, name: "Roma", invoices: [] }] : [],
    collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0
  } }));
  await page.route("**/restaurant-onboarding/platform/demos/roma/transfer", route => {
    const body = route.request().postDataJSON();
    if (body.mode === "preview") return route.fulfill({ json: { status: "preview", revision: "v1",
      ownerEmail: "owner@example.test", address: "Via Roma", name: "Roma", existing: null, products: 4, promotions: [] } });
    expect(body).toMatchObject({ mode: "apply", revision: "v1", ownershipVerified: true });
    expect(linked).toBe(false);
    linked = true;
    return route.fulfill({ json: { status: "created", name: "Roma", storeId: "roma" } });
  });
  await page.goto(adminOrigin + "/piattaforma/pizzerie");
  const links = page.getByRole("link", { name: "Roma", exact: true });
  await links.click();
  await expect(page).toHaveURL(/\?demo=roma$/);
  const transfer = page.getByRole("button", { name: "Trasferisci in produzione" });
  await transfer.click();
  await page.getByRole("button", { name: "Anteprima" }).click();
  await page.getByLabel("Titolare verificato").check();
  await page.getByRole("button", { name: "Conferma trasferimento" }).click();
  await expect(links).toHaveCount(2);
  await page.reload();
  await expect(links).toHaveCount(2);
  await expect(transfer).toHaveCount(0);
  const environment = page.getByRole("combobox", { name: "Ambiente" });
  await environment.selectOption("sandbox");
  await expect(links).toHaveAttribute("href", /\?demo=roma$/);
  await environment.selectOption("production");
  await links.click();
  await expect(page).toHaveURL(/\?pizzeria=roma$/);
  await expect(page.getByRole("link", { name: "Entra nella pizzeria" })).toBeVisible();
});

test("il superadmin invita il titolare dalla sede senza inviare un indirizzo dal browser", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  const writes: unknown[] = [];
  await page.route("**/restaurant-onboarding/platform?*", route => route.fulfill({ json: {
    restaurants: [{ storeId: "roma", registrationId: "reg-roma", name: "Roma", email: "owner@example.test", invoices: [],
      connectStatus: "not_connected", connectInvitation: writes.length
        ? { status: "sent", attemptId: "a1", revision: "r2" } : { status: null, attemptId: null, revision: "r1" } }],
    collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0
  } }));
  await page.route("**/restaurant-onboarding/stores/roma/connect/invite", route => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { status: "sent" } });
  });
  await page.goto(adminOrigin + "/piattaforma/pizzerie?pizzeria=reg-roma");
  await page.getByRole("button", { name: "Invita a configurare Stripe" }).click();
  await expect(page.getByText("Invito inviato", { exact: true })).toBeVisible();
  expect(writes).toEqual([{ expectedRevision: "r1" }]);
});

test("il superadmin salva la modalità telefono della sola sede selezionata", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  const integrations = ["roma", "torino"].map(id => ({
    id: "twilio_sms_" + id, store: { id, name: id }, label: "Twilio SMS", phoneProvider: "twilio_sms",
    settings: { mode: "disabled", testRecipients: ["+393331234567"], monthlyBudgetCents: 20, messageCostCents: 2, maxDailyAttempts: 2 },
    requirements: [], ready: true, credentialRequirements: { testing: [], live: [] }
  }));
  const writes: string[] = [];
  await page.route("**/v1/pilot/platform/integrations*", async route => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const id = new URL(request.url()).searchParams.get("id");
      expect(request.postDataJSON()).toEqual({ mode: { expected: "disabled", value: "testing" } });
      expect(id).toBe("twilio_sms_roma");
      writes.push(id!);
      integrations[0].settings.mode = "testing";
    }
    await route.fulfill({ json: { environment: "production", integrations } });
  });
  await page.goto(adminOrigin + "/piattaforma/integrazioni");
  const picker = page.getByRole("combobox", { name: "Pizzeria", exact: true });
  await picker.selectOption("roma");
  const mode = page.getByRole("combobox", { name: "Modalità" });
  await mode.selectOption("testing");
  await page.getByRole("button", { name: "Salva", exact: true }).click();
  await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
  await picker.selectOption("torino");
  await expect(mode).toHaveValue("disabled");
  expect(writes).toEqual(["twilio_sms_roma"]);
});

test("operator creates an accepted counter order without email or phone and reloads it", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${adminOrigin}/operazioni/ordini?sede=roma`);
  await expect(page.getByLabel("Negozio Attivo", { exact: true })).toHaveValue("roma");
  await page.getByRole("button", { name: "Nuovo ordine", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Nuovo ordine" });
  await dialog.getByRole("button", { name: "Banco", exact: true }).click();
  await dialog.getByRole("button", { name: /^Pizza\s/ }).click();
  await dialog.getByRole("combobox", { name: "Orario" }).selectOption({ index: 1 });
  const confirmation = dialog.getByRole("button", { name: "Conferma ordine", exact: true });
  await expect(confirmation).toBeEnabled();
  const creation = page.waitForResponse(response =>
    response.request().method() === "POST" && response.url().endsWith("/v1/pilot/operator/orders"));
  await confirmation.click();
  const response = await creation;
  expect(response.ok()).toBe(true);
  const order = await response.json() as IndividualCheckoutResult["order"];
  expect(order).toMatchObject({
    storeId: "roma", status: "accepted", payment: "cash_due", operator: { channel: "counter" },
    contact: { phone: "", email: "" }, cart: { mode: "pickup", lines: [{ productId: "pizza", quantity: 1 }] }
  });
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: new RegExp(`^Apri ordine ${order.id} `) }) });
  await expect(row).toHaveCount(1);
  await expect(row.getByText("Banco", { exact: true })).toBeVisible();
  await expect(row.getByText("Accettato", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: /^Apri ordine/ }).click();
  const detail = page.getByRole("article", { name: "Dettaglio ordine" });
  await expect(detail.getByRole("button", { name: "Modifica ordine", exact: true })).toBeVisible();
  await expect(detail.getByRole("link", { name: "Scrivi email" })).toHaveCount(0);
  await expect(detail.getByRole("link", { name: "Apri WhatsApp" })).toHaveCount(0);
});

test("commercial demo card stays internal on cancellation and recovery", async ({ context, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const stripeRequests: string[] = [];
  await page.route(/https:\/\/[^/]*stripe\.com\//, route => {
    stripeRequests.push(route.request().url());
    return route.abort();
  });
  let catalogsInFlight = 0;
  const demo = (store: IndividualStore) => ({ ...store, acceptingCards: false, simulatedCard: true });
  await page.route(/\/v1\/pilot\/stores(\/roma(\/cart-prices)?)?(\?.*)?$/, async route => {
    catalogsInFlight++;
    try {
      const response = await route.fetch();
      const data = await response.json();
      const json = Array.isArray(data) ? data.map(demo) : data.catalog ? { ...data, catalog: demo(data.catalog) } : demo(data);
      await route.fulfill({ response, json });
    } finally { catalogsInFlight--; }
  });
  const requests: unknown[] = [];
  await page.route("**/v1/pilot/checkouts", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { code: "unavailable", message: "Invio temporaneamente non disponibile." } });
  });
  await page.goto(clientOrigin + "/ordina");
  await page.getByLabel("Scegli la sede").selectOption("roma");
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.goto(clientOrigin + "/ordina/checkout");
  await page.getByRole("radio", { name: "Carta", exact: true }).check();
  await expect(page.getByText(/Pagamento carta simulato/)).toBeVisible();
  await page.getByRole("link", { name: "Annulla", exact: true }).click();
  await expect(page).toHaveURL(/\/ordina\/carrello/);
  expect(requests).toEqual([]);
  await page.goto(clientOrigin + "/ordina/checkout");
  await page.getByRole("radio", { name: "Carta", exact: true }).check();
  await page.getByRole("button", { name: "Simula pagamento" }).click();
  await expect(page.getByRole("button", { name: "Recupera tentativo ordine" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Recupera tentativo ordine" }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0]).toMatchObject({ method: "card", simulation: "paid" });
  expect(requests[1]).toEqual(requests[0]);
  await expect(page.getByRole("button", { name: "Recupera tentativo ordine" })).toBeEnabled();
  await expect.poll(() => catalogsInFlight).toBe(0);
  expect(stripeRequests).toEqual([]);
});
