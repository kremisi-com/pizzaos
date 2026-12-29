import { expect, test as base } from "@playwright/test";
import { fork } from "node:child_process";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import type { CustomerOfMonthConfiguration, CustomerOfMonthOffer, IndividualCart, IndividualQuote, PublicStorePromotion, StorePromotion, StorePromotionCollection } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:4061";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:4062";
const serviceOrigin = process.env.PIZZAOS_E2E_SERVICE_URL ?? "http://127.0.0.1:4064";
const offersPath = "/api/pilot/v1/pilot/stores/roma/offers";
const monthlyPath = "/api/pilot/v1/pilot/stores/roma/marketing-automations/customer-of-month";

// Keep the normal request budget and campaign history independent for each scenario.
const test = base.extend<{ promotionService: void }>({
  promotionService: [async ({ request }, use) => {
    const url = new URL(serviceOrigin);
    if (url.hostname !== "127.0.0.1" || !url.port) throw new Error("Le promozioni richiedono il servizio locale isolato.");
    const service = fork("../../tests/fixtures/individual-service.ts", {
      cwd: "services/checkout-api", execArgv: ["--import", "tsx"],
      env: { ...process.env, TSX_TSCONFIG_PATH: "../../tests/fixtures/tsconfig.json",
        PIZZAOS_E2E_SERVICE_PORT: url.port, PIZZAOS_E2E_PROMOTION_BANNERS: "1", PIZZAOS_E2E_PRIOR_COMPLETION: "alice" },
    });
    const exited = once(service, "exit");
    try {
      const [status] = await Promise.race([once(service, "message"), exited]);
      expect(status).toBe("ready");
      expect((await request.get(`${serviceOrigin}/health`)).ok()).toBe(true);
      await use();
    } finally {
      if (service.connected) service.disconnect();
      expect(await exited).toEqual([0, null]);
    }
  }, { auto: true }],
});

test("l’operatore pubblica una promozione, il cliente la configura e conserva l’offerta dopo sospensione", async ({ browser }, testInfo) => {
  const operator = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const customer = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const other = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await customer.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  await other.addCookies([{ name: "pizzaos-e2e-actor", value: "bob", url: clientOrigin }]);
  const admin = await operator.newPage(); const client = await customer.newPage();
  const runtime: string[] = [];
  for (const [label, page] of [["admin", admin], ["client", client]] as const) {
    page.on("pageerror", error => runtime.push(`${label} pageerror: ${error.message}`));
    page.on("console", message => { if (message.type() === "error") runtime.push(`${label} console: ${message.text()}`); });
    page.on("requestfailed", request => runtime.push(`${label} request: ${request.method()} ${request.url()} ${request.failure()?.errorText}`));
    page.on("response", response => { if (response.status() >= 400) runtime.push(`${label} http ${response.status()}: ${response.url()}`); });
  }
  try {
    await admin.goto(`${adminOrigin}/operazioni`);
    await admin.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Marketing", exact: true }).click();
    await admin.getByRole("button", { name: /Nuova promozione/ }).click();
    await admin.getByLabel("Titolo", { exact: true }).fill("Il bosco conviene");
    await admin.getByLabel("Didascalia breve", { exact: true }).fill("Pizza in offerta per la tua serata");
    await admin.getByLabel("Descrizione", { exact: true }).fill("Una pizza da configurare con le tue scelte.");
    await admin.getByRole("button", { name: "Offerta", exact: true }).click();
    await admin.screenshot({ path: testInfo.outputPath("admin-offer-fields.png"), fullPage: true });
    await admin.getByLabel("Prodotto o Menu/Box").selectOption("pizza");
    await admin.getByLabel("Formula", { exact: true }).selectOption("price");
    await admin.getByLabel("Prezzo promozionale (€)", { exact: true }).fill("6");
    await admin.getByRole("button", { name: "Visibilità", exact: true }).click();
    await admin.getByLabel("Mostra nella home", { exact: true }).check();
    await admin.getByRole("button", { name: "Contenuto", exact: true }).click();
    await admin.getByLabel("Carica immagine della promozione", { exact: true }).setInputFiles("apps/client/public/images/pizza/rossa-classica.png");
    await expect.poll(async () => {
      const collection = await (await operator.request.get(`${adminOrigin}${offersPath}/admin`)).json() as StorePromotionCollection;
      return collection.items.find(item => item.draft.title === "Il bosco conviene")?.draft.imageId;
    }).toBeTruthy();
    await expect(admin.getByRole("button", { name: "Pubblica", exact: true })).toBeEnabled();
    await admin.screenshot({ path: testInfo.outputPath("admin-editor-desktop.png"), fullPage: true });
    await admin.getByRole("button", { name: "Pubblica", exact: true }).click();
    await expect.poll(async () => {
      const response = await operator.request.get(`${adminOrigin}${offersPath}`); const items = await response.json() as { title: string }[];
      return items.some(item => item.title === "Il bosco conviene");
    }).toBe(true);
    const collection = await (await operator.request.get(`${adminOrigin}${offersPath}/admin`)).json() as StorePromotionCollection;
    const promotion = collection.items.find(item => item.draft.title === "Il bosco conviene")!;
    const appliedImageId = promotion.draft.imageId;
    expect(appliedImageId).toBeTruthy(); expect(promotion.published?.imageId).toBe(appliedImageId);
    const publicOffers = await (await customer.request.get(`${clientOrigin}${offersPath}`)).json() as PublicStorePromotion[];
    expect(publicOffers.find(item => item.id === promotion.id)?.imageId).toBe(appliedImageId);
    const publicImage = await customer.request.get(`${clientOrigin}/api/pilot/v1/pilot/stores/roma/offer-images/${appliedImageId}`);
    expect(publicImage.ok(), `Public image HTTP ${publicImage.status()}`).toBe(true); expect(publicImage.headers()["content-type"]).toMatch(/^image\//);
    // Two additional public offers exercise the actual carousel, not seeded production content.
    for (const [requestId, title] of [["second-e2e", "La coppia perfetta"], ["third-e2e", "Serata in compagnia"]]) {
      const created = await operator.request.post(`${adminOrigin}${offersPath}/admin`, { headers: { origin: adminOrigin }, data: { requestId, duplicateId: promotion.id } });
      expect(created.ok(), await created.text()).toBe(true); const duplicate = await created.json() as StorePromotion;
      const saved = await operator.request.patch(`${adminOrigin}${offersPath}/${duplicate.id}/admin`, { headers: { origin: adminOrigin }, data: { changes: {
        title: { expected: duplicate.draft.title, value: title }, inHome: { expected: duplicate.draft.inHome, value: true },
      } } });
      expect(saved.ok(), await saved.text()).toBe(true); const value = await saved.json() as StorePromotion;
      const published = await operator.request.post(`${adminOrigin}${offersPath}/${duplicate.id}/publish`, { headers: { origin: adminOrigin }, data: { revision: value.revision } });
      expect(published.ok(), await published.text()).toBe(true);
    }
    await admin.getByRole("button", { name: "Torna alle promozioni", exact: true }).click();
    await admin.getByRole("button", { name: "Aggiorna promozioni", exact: true }).click();
    const publishedPromotion = admin.getByRole("row").filter({ hasText: "Il bosco conviene" })
      .filter({ has: admin.getByRole("button", { name: "Sospendi Il bosco conviene", exact: true }) });
    await expect(publishedPromotion.getByRole("button", { name: "Modifica Il bosco conviene", exact: true })).toBeVisible();
    await admin.screenshot({ path: testInfo.outputPath("admin-list-desktop.png"), fullPage: true });

    await client.goto(`${clientOrigin}/ordina`);
    const carousel = client.getByRole("region", { name: "Promozioni", exact: true });
    await expect(carousel.getByRole("button")).toHaveCount(3);
    const all = carousel.getByRole("link", { name: /Visualizza promozioni/ });
    const dots = carousel.getByRole("button"); const left = await dots.first().boundingBox(); const right = await all.boundingBox();
    expect(left).not.toBeNull(); expect(right).not.toBeNull();
    expect(Math.abs(left!.y + left!.height / 2 - right!.y - right!.height / 2)).toBeLessThan(3);
    expect(left!.x).toBeLessThan(right!.x);
    await carousel.scrollIntoViewIfNeeded();
    const bannerImage = carousel.locator("img").first(); await expect(bannerImage).toBeVisible();
    await expect(bannerImage).toHaveAttribute("src", new RegExp(appliedImageId!));
    await expect.poll(() => bannerImage.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(carousel.getByText("Il bosco conviene", { exact: true })).toHaveCSS("color", "rgb(10, 56, 79)");
    for (const dot of await dots.all()) {
      await expect(dot).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const marker = await dot.evaluate(button => ["::before", "::after"].map(pseudo => {
        const style = getComputedStyle(button, pseudo); return { width: style.width, height: style.height };
      }));
      expect(marker).toContainEqual({ width: "7px", height: "7px" });
    }
    await client.screenshot({ path: testInfo.outputPath("client-carousel-mobile.png"), fullPage: true });
    await all.click(); await expect(client).toHaveURL(/promozioni/);
    await client.getByRole("link", { name: /Il bosco conviene/ }).click();
    await expect(client.getByRole("heading", { name: "Il bosco conviene", exact: true })).toBeVisible();
    await client.screenshot({ path: testInfo.outputPath("client-promotion-detail-mobile.png"), fullPage: true });
    await client.getByRole("button", { name: "Attiva promozione", exact: true }).click();
    const [prices] = await Promise.all([
      client.waitForResponse(response => response.url() === `${clientOrigin}/api/pilot/v1/pilot/stores/roma/cart-prices`
        && response.request().method() === "POST" && response.request().postDataJSON().action === "start"),
      client.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click(),
    ]);
    expect(prices.ok(), await prices.text()).toBe(true);
    expect(await prices.json()).toMatchObject({ reviewRequired: false });
    const confirmation = client.getByRole("status").filter({ hasText: "Promozione aggiunta al carrello." });
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole("link", { name: /Vai al carrello/ }).click();
    await expect(client).toHaveURL(`${clientOrigin}/ordina/carrello`);
    await expect(client.getByText("Il bosco conviene", { exact: true })).toBeVisible();
    await client.screenshot({ path: testInfo.outputPath("client-promotion-cart-mobile.png"), fullPage: true });
    const selected = await client.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null") as { cart: IndividualCart } | null);
    expect(selected?.cart.lines[0].promotionActivationId).toBeTruthy();
    const suspension = await operator.request.post(`${adminOrigin}${offersPath}/${promotion.id}/suspend`, { headers: { origin: adminOrigin }, data: { revision: promotion.revision } });
    expect(suspension.ok(), await suspension.text()).toBe(true);
    const remaining = await other.request.get(`${clientOrigin}${offersPath}`);
    expect(remaining.ok(), await remaining.text()).toBe(true);
    const offers = await remaining.json() as PublicStorePromotion[];
    expect(offers).toHaveLength(2);
    expect(offers.map(item => item.id)).not.toContain(promotion.id);
    expect((await other.request.get(`${clientOrigin}${offersPath}/${promotion.id}/context`)).status()).toBe(404);
    const quote = await customer.request.post(`${clientOrigin}/api/pilot/v1/pilot/quote`, { headers: { origin: clientOrigin }, data: { cart: { ...selected!.cart, slotId: "evening" } } });
    expect(quote.ok(), await quote.text()).toBe(true); expect((await quote.json() as IndividualQuote).subtotalCents).toBe(600);
    await client.reload();
    const line = client.getByRole("article").filter({ hasText: "Il bosco conviene" });
    await expect(line.getByText("Il bosco conviene", { exact: true })).toBeVisible();
    await expect(line.getByText("6,00 €", { exact: true })).toBeVisible();
    const summary = client.getByRole("region", { name: "Riepilogo ordine", exact: true });
    await expect(summary.getByText("Subtotale", { exact: true })).toBeVisible();
    await expect(summary.getByText("6,00 €", { exact: true })).toBeVisible();
    await client.getByRole("link", { name: /Vai al checkout/ }).click();
    await expect(client).toHaveURL(`${clientOrigin}/ordina/checkout`);
    const checkout = client.getByRole("region", { name: "Riepilogo da confermare", exact: true });
    await expect(checkout.getByRole("listitem").getByText("6,00 €", { exact: true })).toBeVisible();
    await expect(checkout.getByText("Totale", { exact: true }).locator("+ dd")).toHaveText("6,00 €");
  } catch (error) {
    await admin.screenshot({ path: testInfo.outputPath("admin-failure.png"), fullPage: true }).catch(() => {});
    await client.screenshot({ path: testInfo.outputPath("client-failure.png"), fullPage: true }).catch(() => {});
    await testInfo.attach("admin-visible-state", { body: await admin.locator("body").ariaSnapshot().catch(() => "Page unavailable"), contentType: "text/plain" });
    throw error;
  } finally {
    const runtimeEvidence = testInfo.outputPath("runtime-browser-evidence.txt");
    await writeFile(runtimeEvidence, runtime.join("\n") || "Nessun errore runtime o richiesta fallita osservato.");
    await testInfo.attach("runtime-browser-evidence", { path: runtimeEvidence, contentType: "text/plain" });
    await Promise.allSettled([operator.close(), customer.close(), other.close()]);
  }
});

test("il banner apre la categoria e resta raggiungibile da una campagna email quando è fuori dal menu", async ({ browser, request }) => {
  const operator = await browser.newContext();
  const customer = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
    await customer.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
    const consent = await customer.request.patch(`${clientOrigin}/api/pilot/v1/pilot/stores/roma/customer-communications`, {
      headers: { origin: clientOrigin }, data: { version: 1, revision: 0, customerId: "alice", storeId: "roma", email: { expected: false, value: true } }
    });
    expect(consent.ok(), await consent.text()).toBe(true);
    const admin = await operator.newPage();
    const client = await customer.newPage();
    await admin.goto(`${adminOrigin}/operazioni`);
    await admin.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Marketing", exact: true }).click();
    await admin.getByRole("button", { name: "Nuovo banner" }).click();
    await admin.getByLabel("Titolo", { exact: true }).fill("Scopri le pizze invernali");
    await admin.getByLabel("Didascalia breve").fill("Apri la categoria del menu");
    await admin.getByRole("button", { name: "Categoria", exact: true }).click();
    await admin.getByLabel("Categoria del menu").selectOption("invernali");
    await admin.getByRole("button", { name: "Visibilità", exact: true }).click();
    const visibility = admin.getByLabel("Mostra il banner nel menu");
    await visibility.check();
    await admin.getByRole("button", { name: "Pubblica", exact: true }).click();
    await expect.poll(async () => {
      const result = await operator.request.get(`${adminOrigin}${offersPath}`);
      return (await result.json() as PublicStorePromotion[]).some(item => item.kind === "category" && item.categoryId === "invernali");
    }).toBe(true);

    await client.goto(`${clientOrigin}/ordina`);
    await client.getByRole("link", { name: /Scopri le pizze invernali/ }).click();
    await expect(client).toHaveURL(/\/ordina\?categoria=invernali$/);
    await expect(client.locator("#categoria-invernali")).toBeFocused();
    await expect(client.locator("#categoria-invernali").getByText("Pizza invernale", { exact: true })).toBeVisible();

    await visibility.uncheck();
    await admin.getByRole("button", { name: "Pubblica", exact: true }).click();
    await expect.poll(async () => {
      const result = await operator.request.get(`${adminOrigin}${offersPath}/admin`);
      return (await result.json() as StorePromotionCollection).items.find(item => item.draft.title === "Scopri le pizze invernali")?.published?.inHome;
    }).toBe(false);
    await admin.getByRole("button", { name: "Torna alle promozioni" }).click();
    const row = admin.getByRole("row").filter({ hasText: "Scopri le pizze invernali" });
    await row.getByRole("button", { name: "Prepara campagna" }).click();
    const editor = admin.getByRole("region", { name: "Editor campagna" });
    await expect(editor.getByLabel("Titolo campagna")).toHaveValue("Scopri le pizze invernali");
    await expect(editor.getByLabel("Messaggio")).toHaveValue("Apri la categoria del menu");
    await editor.getByLabel("Email", { exact: true }).check();
    await expect(editor.getByLabel("Push", { exact: true })).not.toBeChecked();
    await editor.getByRole("button", { name: "Anteprima destinatari" }).click();
    await expect(editor.getByRole("cell", { name: "Email", exact: true })).toBeVisible();
    admin.once("dialog", dialog => { void dialog.accept(); });
    await editor.getByRole("button", { name: "Conferma invio", exact: true }).click();

    const receivedEmail = async () => {
      const result = await request.get(`${serviceOrigin}/_test/promotion-links`, { headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-fixture-reset": "menu-ordering-reset" } });
      expect(result.ok(), await result.text()).toBe(true);
      return (await result.json() as { channel: string; url: string }[]).find(item => item.channel === "email");
    };
    await expect.poll(async () => (await receivedEmail())?.url).toContain("campagna=1");
    const email = await receivedEmail();
    await client.goto(email!.url);
    await expect(client).toHaveURL(/\/ordina\?categoria=invernali$/);
    await expect(client.getByRole("link", { name: /Scopri le pizze invernali/ })).toHaveCount(0);

    await row.getByRole("button", { name: /Sospendi/ }).click();
    await expect(row.getByText("Sospesa", { exact: true })).toBeVisible();
    await client.goto(email!.url);
    await expect(client).toHaveURL(/\/ordina$/);
    await expect(client.getByRole("heading", { name: "Il menu", exact: true })).toBeVisible();
  } finally {
    await Promise.all([operator.close(), customer.close()]);
  }
});

test("Cliente del mese: il gestore configura il modello riservato e solo il vincitore può usare il premio", async ({ browser, request }) => {
  const operator = await browser.newContext();
  const winner = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const other = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await winner.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  await other.addCookies([{ name: "pizzaos-e2e-actor", value: "bob", url: clientOrigin }]);
  try {
    const admin = await operator.newPage();
    await admin.goto(`${adminOrigin}/operazioni/marketing`);
    await admin.getByRole("button", { name: "Nuova promozione", exact: true }).click();
    await admin.getByLabel("Titolo", { exact: true }).fill("Pizza del cliente del mese");
    await admin.getByRole("button", { name: "Offerta", exact: true }).click();
    await admin.getByLabel("Prodotto o Menu/Box").selectOption("pizza");
    await admin.getByLabel("Prezzo promozionale (€)", { exact: true }).fill("6");
    await admin.getByRole("button", { name: "Visibilità", exact: true }).click();
    await admin.getByLabel("Destinazione", { exact: true }).selectOption("monthly-award");
    await admin.getByRole("button", { name: "Pubblica", exact: true }).click();
    const adminOffers = () => operator.request.get(`${adminOrigin}${offersPath}/admin`).then(response => response.json() as Promise<StorePromotionCollection>);
    await expect.poll(async () => (await adminOffers()).items[0]?.published?.audience).toBe("monthly-award");
    const template = (await adminOffers()).items[0];
    expect(await (await other.request.get(`${clientOrigin}${offersPath}`)).json()).toEqual([]);
    expect((await other.request.get(`${clientOrigin}${offersPath}/${template.id}/context`)).status()).toBe(404);
    await admin.getByRole("button", { name: "Torna alle promozioni", exact: true }).click();
    const setup = admin.getByRole("region", { name: "Cliente del mese", exact: true });
    await setup.getByLabel("Premio cliente del mese", { exact: true }).selectOption(`offer:${template.id}`);
    await setup.getByLabel("Titolo notifica cliente del mese", { exact: true }).fill("Il tuo premio di questo mese");
    await setup.getByLabel("Messaggio cliente del mese", { exact: true }).fill("Apri Fedeltà e vantaggi per utilizzare la promozione.");
    await setup.getByLabel("Cliente del mese attivo", { exact: true }).check();
    await expect.poll(() => operator.request.get(`${adminOrigin}${monthlyPath}`).then(response => response.json() as Promise<CustomerOfMonthConfiguration>))
      .toMatchObject({ enabled: true, reward: { kind: "offer", templateId: template.id }, validityDays: 14, sendTime: "10:00" });

    const issued = await request.post(`${serviceOrigin}/_test/customer-of-month-offer`, {
      headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-fixture-reset": "menu-ordering-reset",
        "x-pizzaos-origin": adminOrigin, origin: adminOrigin },
      data: { templateId: template.id }
    });
    expect(issued.ok(), await issued.text()).toBe(true);
    const award = await issued.json() as CustomerOfMonthOffer;
    expect(await (await other.request.get(`${clientOrigin}${offersPath}/awards`)).json()).toEqual([]);
    expect((await other.request.get(`${clientOrigin}${offersPath}/${award.id}/context`)).status()).toBe(404);

    const client = await winner.newPage();
    await client.goto(`${clientOrigin}/ordina/profilo?sede=roma`);
    await client.getByRole("region", { name: "Premi cliente del mese" }).getByRole("link", { name: "Apri promozione" }).click();
    await client.getByRole("button", { name: "Attiva promozione", exact: true }).click();
    await client.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
    await expect(client.getByText("Promozione aggiunta al carrello.", { exact: true })).toBeVisible();
    await expect(client.getByRole("button", { name: "Aggiungi un’altra promozione", exact: true })).toHaveCount(0);
    const selected = await client.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null") as { cart: IndividualCart } | null);
    expect(selected?.cart.lines[0].promotionActivationId).toBeTruthy();
    const cart = { ...selected!.cart, slotId: "evening" };
    const quote = await winner.request.post(`${clientOrigin}/api/pilot/v1/pilot/quote`, { headers: { origin: clientOrigin }, data: { cart } });
    expect(quote.ok(), await quote.text()).toBe(true);
    const priced = await quote.json() as IndividualQuote;
    expect(priced.subtotalCents).toBe(600);
    const checkout = await winner.request.post(`${clientOrigin}/api/pilot/v1/pilot/checkouts`, { headers: { origin: clientOrigin }, data: {
      cart, fingerprint: priced.fingerprint, method: "cash", phone: "3331234567", idempotencyKey: "customer-of-month-offer-browser"
    } });
    expect(checkout.ok(), await checkout.text()).toBe(true);
    const duplicate = await winner.request.post(`${clientOrigin}/api/pilot/v1/pilot/quote`, { headers: { origin: clientOrigin }, data: { cart } });
    expect(duplicate.ok()).toBe(false);
  } finally { await Promise.allSettled([operator.close(), winner.close(), other.close()]); }
});
