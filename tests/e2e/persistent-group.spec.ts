import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import type { GroupContext, GroupFulfillment, GroupPaymentResult, GroupSnapshot, IndividualCart, IndividualCheckoutResult, IndividualStore } from "@pizzaos/domain";
import jsQR from "jsqr";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3501";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3502";

test.beforeEach(async ({ request }) => {
  const serviceOrigin = process.env.PIZZAOS_E2E_SERVICE_URL;
  if (!serviceOrigin || new URL(serviceOrigin).hostname !== "127.0.0.1") throw new Error("Il gruppo richiede il servizio locale isolato.");
  // Each scenario owns its fixture state, including the real creation budget.
  const reset = await request.post(`${serviceOrigin}/_test/reset-menu-state`, { headers: {
    "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-fixture-reset": "menu-ordering-reset",
    "x-pizzaos-origin": clientOrigin, origin: clientOrigin,
  }, data: {} });
  expect(reset.ok(), await reset.text()).toBe(true);
});

test("garanzia prezzi individuale: il prezzo live cambia e il carrello chiede conferma alla scadenza", async ({ browser, request }) => {
  const alice = await account(browser, "alice");
  const operator = await account(browser, "operator", adminOrigin);
  try {
    await alice.page.setViewportSize({ width: 390, height: 844 });
    await alice.page.clock.install();
    await addPriceProtectedProduct(alice.page);
    await expect(alice.page.getByText(/Prezzi garantiti ancora per/)).toHaveCount(0);
    await alice.page.goto(`${clientOrigin}/ordina/carrello`);
    const timer = alice.page.getByRole("timer");
    await expect(timer).toBeVisible();
    await expect(alice.page.getByText(/Prezzi garantiti ancora per/)).toHaveCount(0);
    const timerStyle = await timer.evaluate(element => {
      const sample = document.createElement("span");
      sample.style.color = getComputedStyle(element).getPropertyValue("--pizzaos-color-primary-soft");
      element.append(sample);
      const color = getComputedStyle(sample).color;
      sample.remove();
      return {
        color,
        position: element.getBoundingClientRect().left,
        headingRight: document.querySelector("h1")!.getBoundingClientRect().right,
      };
    });
    expect(timerStyle.position).toBeGreaterThan(timerStyle.headingRight);
    await expect(timer.locator("..")).toHaveCSS("background-color", timerStyle.color);
    const expiry = await timer.getAttribute("datetime");
    expect(expiry).toBeTruthy();
    const note = alice.page.getByLabel("Note per Pizza", { exact: true });
    await note.fill("Ben cotta");
    await note.press("Tab");

    await operator.page.goto(`${adminOrigin}/operazioni/menu`);
    await operator.page.getByRole("button", { name: "Torna alla modifica", exact: true }).click();
    await operator.page.getByRole("button", { name: "Modifica Pizza", exact: true }).click();
    const price = operator.page.getByLabel(/Prezzo.*euro/i);
    await price.fill("10");
    const saved = operator.page.waitForResponse(response => response.request().method() === "PATCH" && response.url().endsWith("/menu-admin/published"));
    await price.press("Tab");
    expect((await saved).ok()).toBe(true);

    await alice.page.reload();
    await expect(timer).toHaveAttribute("datetime", expiry!);
    await expect(alice.page.getByRole("heading", { name: "Pizza", exact: true })).toBeVisible();
    await expect(note).toHaveValue("Ben cotta");
    await expect(alice.page.getByText(/^8,00\s*€$/).first()).toBeVisible();

    const deadline = Date.parse(expiry!);
    await alice.page.clock.pauseAt(new Date(deadline - 181_000));
    const offer = alice.page.getByRole("dialog", { name: "Proroga garanzia prezzi" });
    await expect(offer).toHaveCount(0);
    await alice.page.clock.runFor(1000);
    await expect(offer).toBeVisible();
    await offer.getByRole("button", { name: "Chiudi", exact: true }).click();
    await expect(timer).toBeVisible();
    await alice.page.clock.runFor(1000);
    await expect(offer).toHaveCount(0);
    await expect(timer).toHaveText("02:59");

    const clock = await request.post(`${process.env.PIZZAOS_E2E_SERVICE_URL}/_test/advance-clock`, {
      headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters",
        "x-pizzaos-fixture-reset": "menu-ordering-reset", "x-pizzaos-origin": clientOrigin, origin: clientOrigin },
      data: { milliseconds: 15 * 60_000 + 1000 },
    });
    expect(clock.ok(), await clock.text()).toBe(true);
    let finishRead = () => {};
    const heldRead = new Promise<void>(resolve => { finishRead = resolve; });
    await alice.page.route("**/cart-prices", async route => { await heldRead; await route.continue(); });
    await alice.page.clock.fastForward(179_250);
    const guarantee = alice.page.getByRole("dialog", { name: "Garanzia scaduta" });
    await expect(guarantee.getByText("Garanzia scaduta. Stiamo verificando i prezzi correnti.")).toBeVisible();
    finishRead();
    await alice.page.clock.runFor(250);
    await expect(guarantee).toContainText(/Prima 8,00\s*€.*Ora 10,00\s*€/);
    await expect(alice.page.getByRole("link", { name: /Vai al checkout/ })).toHaveCount(0);
    await guarantee.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
    await expect(timer).toBeVisible();
    await expect(timer).not.toHaveAttribute("datetime", expiry!);
    await alice.page.clock.resume();
    await expect(note).toHaveValue("Ben cotta");
    await expect(alice.page.getByText(/^10,00\s*€$/).first()).toBeVisible();
    await alice.page.getByRole("link", { name: /Vai al checkout/ }).click();
    await alice.page.getByRole("radio", { name: "Contanti al ritiro o alla consegna", exact: true }).check();
    const submitted = alice.page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/v1/pilot/checkouts"));
    await alice.page.getByRole("button", { name: "Conferma e invia ordine" }).click();
    const response = await submitted;
    expect(response.ok(), await response.text()).toBe(true);
    const { order } = await response.json() as IndividualCheckoutResult;
    expect(order.quote).toMatchObject({ totalCents: 1000, lines: [expect.objectContaining({ notes: "Ben cotta" })] });
  } finally { await Promise.all([alice.context.close(), operator.context.close()]); }
});

for (const loseResponse of [false, true]) {
  test(`garanzia prezzi individuale: la proroga si conferma ${loseResponse ? "dopo una risposta interrotta" : "con la scadenza del servizio"}`, async ({ browser }) => {
    const { page, context } = await account(browser, "alice");
    try {
      await page.clock.install();
      await addPriceProtectedProduct(page);
      await page.goto(`${clientOrigin}/ordina/carrello`);
      const timer = page.getByRole("timer");
      await expect(timer).toBeVisible();
      const expiry = (await timer.getAttribute("datetime"))!;
      await expect(page.getByRole("button", { name: "Proroga di 5 minuti" })).toHaveCount(0);
      await page.clock.pauseAt(new Date(Date.parse(expiry) - 180_000));
      const offer = page.getByRole("dialog", { name: "Proroga garanzia prezzi" });
      await expect(offer).toBeVisible();
      // Drop the browser response only after the same authenticated request commits.
      if (loseResponse) await page.route("**/cart-prices", async route => {
        const request = route.request();
        if (request.postDataJSON().action !== "extend") return route.continue();
        const response = await fetch(request.url(), { method: request.method(), headers: await request.allHeaders(), body: request.postData() });
        expect(response.ok, await response.text()).toBe(true);
        await route.abort("failed");
      });
      await offer.getByRole("button", { name: "Proroga di 5 minuti" }).click();
      await page.clock.resume();
      const extended = new Date(Date.parse(expiry) + 300_000).toISOString();
      await expect(timer).toHaveAttribute("datetime", extended);
      await expect(offer).toHaveCount(0);
      await page.reload();
      await expect(timer).toHaveAttribute("datetime", extended);
      await page.clock.pauseAt(new Date(Date.parse(extended) - 180_000));
      await expect(offer).toHaveCount(0);
    } finally { await context.close(); }
  });
}

test("garanzia prezzi di gruppo: il partecipante proroga la scadenza condivisa", async ({ browser }) => {
  const alice = await account(browser, "alice");
  const bob = await account(browser, "bob");
  try {
    await addPriceProtectedProduct(alice.page);
    await alice.page.goto(`${clientOrigin}/ordina/carrello`);
    const timer = alice.page.getByRole("timer");
    await expect(timer).toBeVisible();
    const individualExpiry = await timer.getAttribute("datetime");
    expect(individualExpiry).toBeTruthy();
    await alice.page.goto(`${clientOrigin}/ordina/gruppo`);
    const { link, id } = await invitation(alice.page);
    await bob.page.goto(link);
    await expect(bob.page.getByRole("heading", { name: "Ordine di gruppo", exact: true })).toBeVisible();
    await addProduct(bob.page);
    await expect.poll(async () => {
      const current = await snapshot(bob.page, id);
      return current.participants.find(person => person.id === current.participantId)?.lines.length;
    }).toBe(1);
    await bob.page.goto(`${clientOrigin}/ordina/carrello`);
    await expect(bob.page.getByRole("timer")).toHaveAttribute("datetime", individualExpiry!);
    await bob.page.getByRole("button", { name: "Proroga di 5 minuti", exact: true }).click();
    const sharedExpiry = new Date(Date.parse(individualExpiry!) + 5 * 60_000).toISOString();
    await expect(bob.page.getByRole("timer")).toHaveAttribute("datetime", sharedExpiry);
    await expect(bob.page.getByRole("button", { name: "Proroga di 5 minuti", exact: true })).toHaveCount(0);
    await alice.page.goto(`${clientOrigin}/ordina/carrello`);
    await expect(timer).toHaveAttribute("datetime", sharedExpiry);
    expect((await snapshot(alice.page, id)).prices).toMatchObject({ expiresAt: sharedExpiry, canExtend: false });
  } finally { await Promise.all([alice.context.close(), bob.context.close()]); }
});

test("la home del gruppo recupera una richiesta interrotta senza lasciare avvisi di errore", async ({ browser }) => {
  const { context, page } = await account(browser);
  try {
    await page.goto(`${clientOrigin}/ordina`);
    await resetActive(page);
    await addProduct(page);
    await page.goto(`${clientOrigin}/ordina/gruppo`);
    const { id } = await invitation(page);
    let interrupted = true;
    await page.route(`**/api/pilot/v1/pilot/groups/${id}`, route => interrupted ? route.abort("failed") : route.continue());
    await page.goto(`${clientOrigin}/ordina`);
    const status = page.getByRole("status").filter({ hasText: "Aggiornamenti interrotti. Riprovo automaticamente." });
    await expect(status).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Failed to fetch", { exact: true })).toHaveCount(0);
    interrupted = false;
    // Restoring this route stub alone emits no browser reconnect event.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(status).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Il menu", exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    const group = await snapshot(page, id);
    expect(group.participants.find(person => person.host)?.lines).toHaveLength(1);
  } finally { await context.close(); }
});


test("il carrello gruppo blocca una scelta obsoleta prima del checkout e indica la riga", async ({ browser }, testInfo) => {
  const { context, page } = await account(browser, "alice");
  const operator = await account(browser, "operator");
  const endpoint = `${clientOrigin}/api/pilot/v1/pilot/stores/roma`;
  const catalogRead = await operator.page.request.get(endpoint);
  expect(catalogRead.ok()).toBe(true);
  const originalCatalog = await catalogRead.json() as IndividualStore;
  try {
    const configured = await operator.page.request.put(endpoint, { headers: { origin: clientOrigin }, data: {
      ...originalCatalog,
      ingredients: [...originalCatalog.ingredients, { id: "old-tomato", name: "Datterini gialli", stock: 0,
        extra: { enabled: false, priceCents: 300, dose: 1 } }],
      products: originalCatalog.products.map(product => product.id === "pizza" ? { ...product, options: [...product.options, {
        id: "old-tomato", name: "Extra Datterini gialli", priceCents: 300, ingredients: { "old-tomato": 1 },
      }] } : product),
    } });
    expect(configured.ok()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`${clientOrigin}/ordina`);
    await resetActive(page);
    await addProduct(page);
    await page.goto(`${clientOrigin}/ordina/gruppo`);
    const { id } = await invitation(page);
    const original = await snapshot(page, id);
    const host = original.participants.find(person => person.host)!;
    const invalid = { ...host.lines[0], selections: [{ optionId: "old-tomato", quantity: 1 }] };
    const response = await page.request.put(`${clientOrigin}/api/pilot/v1/pilot/groups/${id}/lines`, {
      headers: { origin: clientOrigin }, data: { participantId: host.id, revision: original.revision, lines: [invalid] }
    });
    expect(response.ok(), await response.text()).toBe(true);
    let quotes = 0;
    let submissions = 0;
    page.on("request", request => {
      if (request.method() !== "POST") return;
      if (request.url().endsWith(`/groups/${id}/quote`)) quotes++;
      if (request.url().endsWith(`/groups/${id}/checkout`)) submissions++;
    });
    await page.goto(`${clientOrigin}/ordina/carrello`);
    const checkoutLink = page.getByRole("link", { name: "Vai al checkout →", exact: true });
    await expect(checkoutLink).toBeEnabled();
    await checkoutLink.click();
    await expect(page).toHaveURL(/\/ordina\/carrello$/);
    const issue = page.getByRole("alert").filter({ hasText: "Extra Datterini gialli non più disponibile" });
    await expect(issue).toBeVisible();
    await expect(issue).toContainText("Pizza");
    await expect(issue).toContainText(host.name);
    await page.getByRole("button", { name: "Correggi il carrello", exact: true }).click();
    await expect(issue).toBeFocused();
    expect((await snapshot(page, id)).participants.find(person => person.host)?.lines).toEqual([invalid]);
    await page.screenshot({ path: testInfo.outputPath("group-cart-blocker-mobile.png"), fullPage: true });
    await page.goto(`${clientOrigin}/ordina/checkout`);
    await expect(page.getByRole("heading", { name: "Carrello condiviso", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Consegna e pagamento", exact: true })).toHaveCount(0);
    await expect(issue).toBeVisible();
    expect(quotes).toBe(0);
    expect(submissions).toBe(0);
  } finally {
    try {
      const currentRead = await operator.page.request.get(endpoint);
      expect(currentRead.ok()).toBe(true);
      const current = await currentRead.json() as IndividualStore;
      const restored = await operator.page.request.put(endpoint, { headers: { origin: clientOrigin }, data: {
        ...current, ingredients: originalCatalog.ingredients, products: originalCatalog.products,
      } });
      expect(restored.ok()).toBe(true);
    } finally { await Promise.all([context.close(), operator.context.close()]); }
  }
});

test("il checkout gruppo distingue conflitti da correggere e retry tecnici", async ({ browser }, testInfo) => {
  const { context, page } = await account(browser, "alice");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    await resetActive(page);
    await addProduct(page);
    await page.goto(`${clientOrigin}/ordina/gruppo`);
    const { id } = await invitation(page);
    const before = await snapshot(page, id);
    let failure = "customization_changed";
    await page.route(`**/api/pilot/v1/pilot/groups/${id}/quote`, route => failure
      ? route.fulfill({ status: failure === "service_unavailable" ? 503 : 409, json: { code: failure, message: "Verifica non riuscita" } })
      : route.continue());
    await checkout(page);
    const correction = page.getByRole("link", { name: "Correggi il carrello", exact: true });
    await expect(correction).toBeVisible();
    await expect(page.getByRole("button", { name: "Riprova caricamento" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Conferma e invia ordine" })).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath("group-customization-conflict-mobile.png"), fullPage: true });
    await correction.click();
    await expect(page).toHaveURL(/\/ordina\/carrello$/);
    expect((await snapshot(page, id)).participants).toEqual(before.participants);
    failure = "service_unavailable";
    await checkout(page);
    const retry = page.getByRole("button", { name: "Riprova caricamento", exact: true });
    await expect(retry).toBeVisible();
    await expect(correction).toHaveCount(0);
    failure = "";
    await retry.click();
    await expect(page.getByLabel("Riepilogo da confermare")).toBeVisible();
    await expect(retry).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Conferma e invia ordine" })).toBeEnabled();
    expect((await snapshot(page, id)).status).toBe("open");
  } finally { await context.close(); }
});

async function account(browser: Browser, identity?: "alice" | "bob" | "operator", origin = clientOrigin) {
  const context = await browser.newContext();
  if (identity) await context.addCookies([{ name: "pizzaos-e2e-actor", value: identity, url: origin }]);
  return { context, page: await context.newPage() };
}
async function snapshot(page: Page, groupId: string): Promise<GroupSnapshot> {
  const response = await page.request.get(`${clientOrigin}/api/pilot/v1/pilot/groups/${groupId}`);
  expect(response.ok()).toBeTruthy();
  return response.json() as Promise<GroupSnapshot>;
}
async function addProduct(page: Page) {
  await page.goto(`${clientOrigin}/ordina#il-menu`);
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
}
async function addPriceProtectedProduct(page: Page) {
  const confirmed = page.waitForResponse(response => response.url().endsWith("/cart-prices")
    && response.request().method() === "POST" && response.request().postDataJSON().action === "start");
  await addProduct(page);
  expect((await confirmed).ok()).toBe(true);
}
async function invitation(page: Page) {
  await expect(page.getByLabel("Link invito", { exact: true })).toHaveValue(/#invito=/);
  const link = await page.getByLabel("Link invito", { exact: true }).inputValue();
  return { link, id: new URL(link).pathname.split("/").at(-1)! };
}
async function resetActive(page: Page) {
  const response = await page.request.get(`${clientOrigin}/api/pilot/v1/pilot/groups/context?storeId=roma`);
  expect(response.ok()).toBe(true);
  const current = await response.json() as GroupContext;
  for (const entry of [...current.groups, ...(current.conflicts ?? [])]) {
    const group = await snapshot(page, entry.id);
    const endpoint = group.role === "host" ? "cancel" : "leave";
    const result = await page.request.post(`${clientOrigin}/api/pilot/v1/pilot/groups/${group.id}/${endpoint}`, { headers: { origin: clientOrigin }, data: { revision: group.revision, idempotencyKey: `reset-${group.id}-${group.revision}` } });
    expect(result.ok()).toBe(true);
  }
}
async function rename(page: Page, name: string) {
  await page.goto(`${clientOrigin}/ordina/carrello`);
  await page.getByRole("button", { name: "Modifica nome", exact: true }).click();
  await page.getByLabel("Nome", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Salva nome", exact: true }).click();
  await expect(page.getByRole("button", { name: "Salva nome", exact: true })).toHaveCount(0);
}
async function checkout(page: Page) {
  await page.goto(`${clientOrigin}/ordina/checkout`);
  await expect(page.getByRole("link", { name: /Telefono per l[’']ordine/ })).toHaveAttribute("href", "/ordina/profilo");
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Telefono per l[’']ordine/ })).toHaveCount(0);
}

async function expectFixedAction(page: Page, finalContent?: Locator) {
  const dock = page.getByRole("complementary");
  const navigation = page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) });
  await expect(dock).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => window.scrollTo(0, 0));
  const before = await dock.boundingBox();
  const navbar = await navigation.boundingBox();
  const viewport = page.viewportSize();
  if (!before || !navbar || !viewport) throw new Error("Azione fissa o navigazione senza dimensioni");
  expect(before.x).toBeGreaterThanOrEqual(0);
  expect(before.x + before.width).toBeLessThanOrEqual(viewport.width);
  expect(before.y).toBeGreaterThan(0);
  expect(before.y + before.height).toBeLessThanOrEqual(navbar.y);
  expect(navbar.y - before.y - before.height).toBeLessThan(60);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(async () => (await dock.boundingBox())?.y).toBeCloseTo(before.y, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (finalContent) {
    const finalBox = await finalContent.boundingBox();
    if (!finalBox) throw new Error("Contenuto finale senza dimensioni");
    expect(finalBox.y + finalBox.height).toBeLessThanOrEqual(before.y);
    // A long summary may exceed the viewport: both ends must be readable separately.
    await finalContent.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().top - 16));
    const start = await finalContent.boundingBox();
    if (!start) throw new Error("Inizio contenuto finale senza dimensioni");
    expect(start.y).toBeGreaterThanOrEqual(0);
    expect(start.y).toBeLessThan(before.y);
  }
}

test("il carrello corrente diventa condiviso e il QR ammette un altro browser senza form", async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const resources: BrowserContext[] = [];
  try {
    const alice = await account(browser, "alice");
    const marco = await account(browser);
    const operator = await account(browser, "operator", adminOrigin);
    resources.push(alice.context, marco.context, operator.context);
    await resetActive(alice.page);
    await addProduct(alice.page);
    await alice.page.getByRole("link", { name: "Ordine di gruppo", exact: true }).click();
    const { link, id } = await invitation(alice.page);
    await expect(alice.page.getByRole("heading", { level: 1, name: "Ordine di gruppo", exact: true })).toBeVisible();
    await expect(alice.page.getByText("Pensa solo a cosa vuoi mangiare, mentre i tuoi amici scelgono.", { exact: true })).toBeVisible();
    await expect(alice.page.getByLabel("Nome", { exact: true })).toHaveCount(0);
    await expect(alice.page.getByText(/raccolta/i)).toHaveCount(0);
    await expect(alice.page.getByRole("button", { name: "Mostra QR" })).toHaveCount(0);
    const qr = alice.page.getByRole("img", { name: "QR code per entrare nel gruppo", exact: true });
    const pixels = await qr.evaluate(async element => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(element))}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 256; canvas.height = 256;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas non disponibile");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return { data: Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data), width: canvas.width, height: canvas.height };
    });
    const decoded = jsQR(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
    expect(decoded?.data).toBe(link);
    expect((await snapshot(alice.page, id)).participants[0].lines).toHaveLength(1);
    expect(await alice.page.evaluate(() => localStorage.getItem("pizzaos.individual-cart.v1"))).toBeNull();
    await alice.page.setViewportSize({ width: 375, height: 812 });
    await expect(qr).toBeVisible();
    expect(await alice.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const imagePath = testInfo.outputPath("shared-cart-mobile.png");
    await alice.page.screenshot({ path: imagePath, fullPage: true });
    await testInfo.attach("shared-cart-mobile", { path: imagePath, contentType: "image/png" });

    await marco.page.goto(decoded!.data);
    await expect(marco.page.getByRole("heading", { level: 1, name: "Ordine di gruppo" })).toBeVisible();
    await rename(marco.page, "Marco");
    await addProduct(marco.page);
    await expect.poll(async () => (await snapshot(alice.page, id)).participants.filter(person => person.lines.length).length).toBe(2);
    await alice.page.goto(`${clientOrigin}/ordina/carrello`);
    await alice.page.locator("details").filter({ hasText: "Marco" }).locator("summary").click();
    const marcoChoices = alice.page.getByRole("region", { name: "Marco", exact: true });
    await marcoChoices.getByLabel("Note per Pizza di Marco", { exact: true }).fill("Senza sale");
    await marcoChoices.getByLabel("Note per Pizza di Marco", { exact: true }).blur();
    await expect.poll(async () => (await snapshot(alice.page, id)).participants.find(person => person.name === "Marco")?.lines[0]?.notes).toBe("Senza sale");
    await marco.page.goto(`${clientOrigin}/ordina/carrello`);
    await marco.page.locator("details").filter({ hasText: "Alice" }).locator("summary").click();
    await expect(marco.page.getByRole("region", { name: "Alice", exact: true }).getByRole("textbox")).toHaveCount(0);
    const privateCookies = (await marco.context.cookies(clientOrigin)).filter(cookie => cookie.name.startsWith("pizzaos-group"));
    expect(privateCookies.length).toBeGreaterThan(0);
    expect(privateCookies.every(cookie => cookie.httpOnly && cookie.sameSite === "Lax")).toBe(true);
    expect(await marco.page.evaluate(() => document.cookie)).not.toContain("pizzaos-group");

    await checkout(alice.page);
    await expect(alice.page.getByText(/3331234567/)).toBeVisible();
    await expect(alice.page.getByLabel("Riepilogo da confermare", { exact: true })).toBeVisible();
    await alice.page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
    await expect.poll(async () => (await snapshot(alice.page, id)).status).toBe("submitted");
    await operator.page.goto(`${adminOrigin}/operazioni`);
    const response = await operator.page.request.get(`${adminOrigin}/api/pilot/v1/pilot/orders?storeId=roma`);
    const orders = await response.json() as { id: string; cart: { lines: { notes: string }[] } }[];
    const matching = orders.filter(order => order.cart.lines.some(line => line.notes.startsWith("Per Alice")) && order.cart.lines.some(line => line.notes.startsWith("Per Marco")));
    expect(matching).toHaveLength(1);
    expect(matching[0].cart.lines.some(line => line.notes.includes("Senza sale"))).toBe(true);
  } finally { await Promise.all(resources.map(context => context.close())); }
});

test("il creatore verifica la consegna nel checkout separato usando il civico selezionato", async ({ browser }) => {
  const { context, page } = await account(browser, "alice");
  try {
    await resetActive(page);
    const chosenAddress = { text: "Via Verdi 10, Roma", latitude: 41.91, longitude: 12.51 };
    await page.route("**/v1/pilot/stores/roma/delivery-address-search", async route => {
      expect(route.request().postDataJSON()).toEqual({ query: "Via Verdi 10" });
      await route.fulfill({ json: [{ kind: "address", ...chosenAddress }] });
    });
    await page.goto(`${clientOrigin}/ordina/gruppo`);
    await invitation(page);
    await addProduct(page);
    await checkout(page);
    await page.getByRole("radio", { name: "Consegna a domicilio", exact: true }).check();
    const address = page.getByLabel("Indirizzo completo", { exact: true });
    const confirm = page.getByRole("button", { name: "Conferma e invia ordine", exact: true });
    await expect(confirm).toBeDisabled();
    await address.fill("Via Verdi 10");
    const pending = page.waitForResponse(response => /\/v1\/pilot\/groups\/[^/]+\/quote$/.test(response.url())
      && response.request().postDataJSON().fulfillment?.address?.latitude === chosenAddress.latitude);
    await page.getByRole("option", { name: chosenAddress.text, exact: true }).click();
    await expect(confirm).toBeEnabled();
    const response = await pending;
    expect((response.request().postDataJSON() as { fulfillment: GroupFulfillment }).fulfillment.address).toEqual(chosenAddress);
    expect(response.ok()).toBe(true);
    expect(await response.json()).toMatchObject({ quote: { deliveryCents: 200, totalCents: 1000 }, remainingCents: 1000 });
    await context.grantPermissions(["geolocation"], { origin: clientOrigin });
    await context.setGeolocation({ latitude: 41.901, longitude: 12.501, accuracy: 10 });
    const gpsQuote = page.waitForResponse(response => /\/v1\/pilot\/groups\/[^/]+\/quote$/.test(response.url())
      && response.request().postDataJSON().fulfillment?.address?.latitude === 41.902);
    await page.getByRole("button", { name: "Usa La Mia Posizione", exact: true }).click();
    expect(await (await gpsQuote).json()).toMatchObject({ quote: { deliveryCents: 200 } });
    await expect(address).toHaveValue("Via Verdi 10, Roma");
    await expect(confirm).toBeEnabled();
    await resetActive(page);
  } finally { await context.close(); }
});

test("il menu mostra il gruppo corrente e torna individuale solo dopo annullamento esplicito", async ({ browser }, testInfo) => {
  const { context, page } = await account(browser);
  try {
    await page.goto(`${clientOrigin}/ordina`);
    await expect(page.getByRole("link", { name: "Sfoglia il menu", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Ordine di gruppo", exact: true }).click();
    const { id } = await invitation(page);
    const original = await snapshot(page, id);
    await page.goto(`${clientOrigin}/ordina`);
    const group = page.getByRole("region", { name: "Ordine di gruppo", exact: true });
    await expect(group.getByRole("heading", { name: "Stai ordinando in gruppo" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Inizia a ordinare" })).toHaveCount(0);
    await expect(group.getByText(original.name, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeVisible();
    for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport);
      await expect(group.getByRole("link", { name: "Apri il gruppo", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`active-group-menu-${viewport.width}.png`), fullPage: true });
    }
    await group.getByRole("link", { name: "Apri il gruppo", exact: true }).click();
    await expect(page).toHaveURL(`${clientOrigin}/ordina/gruppo/${id}`);
    await expect(page.getByLabel("Link invito", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Passa all’ordine individuale", exact: true })).toHaveCount(0);
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Annulla il gruppo", exact: true }).click();
    await expect(page.getByText("Gruppo annullato. I rimborsi restano consultabili in questa pagina.")).toBeVisible();
    expect((await snapshot(page, id)).status).toBe("cancelled");
    await page.goto(`${clientOrigin}/ordina`);
    await expect(page.getByRole("link", { name: "Sfoglia il menu", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Carrello condiviso ·/ })).toHaveCount(0);
  } finally { await context.close(); }
});

test("menu, carrello e checkout del creatore mantengono le azioni fisse su mobile e desktop", async ({ browser }, testInfo) => {
  test.setTimeout(150_000);
  const { context, page } = await account(browser, "alice");
  try {
    await resetActive(page);
    await page.goto(`${clientOrigin}/ordina`);
    const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines:
      Array.from({ length: 8 }, (_, index) => ({ productId: "pizza", quantity: 1, optionIds: [], notes: `Ben cotta ${index + 1}` }))
    };
    await page.evaluate(draft => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: draft })), cart);
    await page.goto(`${clientOrigin}/ordina/carrello`);
    await page.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
    await page.goto(`${clientOrigin}/ordina/gruppo`);
    await invitation(page);
    await page.goto(`${clientOrigin}/ordina#il-menu`);
    const menuCart = page.getByRole("link", { name: /^Carrello/ });
    await expect(menuCart).toContainText("8");
    for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport);
      for (const position of ["start", "end"] as const) {
        await page.evaluate(edge => window.scrollTo(0, edge === "start" ? 0 : document.documentElement.scrollHeight), position);
        await expect(menuCart).toBeInViewport();
        const cartBox = await menuCart.boundingBox();
        const navBox = await page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) }).boundingBox();
        if (!cartBox || !navBox) throw new Error("Carrello menu o navbar senza dimensioni");
        expect(cartBox.y).toBeGreaterThanOrEqual(0);
        expect(cartBox.y + cartBox.height).toBeLessThanOrEqual(navBox.y);
        expect(cartBox.x).toBeGreaterThanOrEqual(0);
        expect(cartBox.x + cartBox.width).toBeLessThanOrEqual(viewport.width);
      }
    }
    await menuCart.click();
    await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
    const dock = page.getByRole("complementary");
    await expect(dock.getByRole("link", { name: "Vai al checkout →", exact: true })).toBeVisible();
    await expect(dock).toContainText(/64,00\s*€/);
    for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport);
      await expectFixedAction(page, page.getByRole("region", { name: "Le mie scelte", exact: true }).getByRole("textbox").last());
      await page.screenshot({ path: testInfo.outputPath(`group-cart-${viewport.width}.png`), fullPage: true });
    }
    await dock.getByRole("link", { name: "Vai al checkout →", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Ritiro in pizzeria", exact: true })).toBeChecked();
    await expect(page.getByRole("radio", { name: "Contanti al ritiro o alla consegna", exact: true })).toBeVisible();
    const summary = page.getByRole("region", { name: "Riepilogo da confermare", exact: true });
    await expect(summary).toBeVisible();
    await expect(page.getByRole("button", { name: "Verifica totale gruppo", exact: true })).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: /Telefono per l[’']ordine/ })).toHaveCount(0);
    await expect(dock).not.toContainText(/Completa il telefono/);
    await expect(page.getByText(/3331234567/)).toBeVisible();
    await expect(dock.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toBeEnabled();
    for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      await page.setViewportSize(viewport);
      await expectFixedAction(page, summary);
      await page.screenshot({ path: testInfo.outputPath(`group-checkout-${viewport.width}.png`), fullPage: true });
    }
  } finally { await context.close(); }
});

test("il carrello breve non duplica lo spazio sotto le scelte e il footer resta sopra il riepilogo", async ({ browser }, testInfo) => {
  const { context, page } = await account(browser, "alice");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await resetActive(page);
    await page.goto(`${clientOrigin}/ordina`);
    const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
      { productId: "pizza", quantity: 1, optionIds: [], notes: "" }
    ] };
    await page.evaluate(draft => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: draft })), cart);
    await page.goto(`${clientOrigin}/ordina/carrello`);
    await page.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
    await page.goto(`${clientOrigin}/ordina/gruppo`);
    await invitation(page);
    await page.goto(`${clientOrigin}/ordina/carrello`);
    const choices = page.getByRole("region", { name: "Le mie scelte", exact: true });
    const payShare = choices.getByRole("button", { name: "Paga la mia quota", exact: true });
    await expect(payShare).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const footer = page.getByRole("contentinfo");
    const gap = await footer.evaluate(element => {
      const choices = document.querySelector('[aria-label="Le mie scelte"]');
      if (!choices) throw new Error("Scelte personali non trovate");
      return element.getBoundingClientRect().top - choices.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(64);
    await expectFixedAction(page, payShare);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const brand = footer.getByRole("link", { name: "PizzaOS", exact: true });
    const brandBox = await brand.boundingBox();
    const dockBox = await page.getByRole("complementary").boundingBox();
    if (!brandBox || !dockBox) throw new Error("Footer o riepilogo senza dimensioni");
    expect(brandBox.y).toBeGreaterThanOrEqual(0);
    expect(brandBox.y + brandBox.height).toBeLessThanOrEqual(dockBox.y);
    await page.screenshot({ path: testInfo.outputPath("short-group-cart-mobile.png") });
  } finally { await context.close(); }
});

test("il dock dell’invitato distingue accesso e anticipo facoltativo senza conferma finale", async ({ browser }) => {
  test.setTimeout(150_000);
  const alice = await account(browser);
  const guest = await account(browser);
  const bob = await account(browser, "bob");
  try {
    await resetActive(alice.page);
    await alice.page.goto(`${clientOrigin}/ordina/gruppo`);
    const { link } = await invitation(alice.page);
    for (const person of [guest, bob]) {
      await person.page.goto(link);
      await expect(person.page.getByRole("heading", { name: "Ordine di gruppo", exact: true })).toBeVisible();
      await addProduct(person.page);
      await person.page.goto(`${clientOrigin}/ordina/carrello`);
      const dock = person.page.getByRole("complementary");
      await expect(dock).toContainText(/8,00\s*€/);
      if (person === guest) await expect(dock.getByRole("link", { name: "Accedi per pagare la tua quota", exact: true })).toBeVisible();
      else await expect(dock.getByRole("button", { name: "Paga la mia quota", exact: true })).toBeVisible();
      await expect(person.page.getByRole("link", { name: "Vai al checkout →", exact: true })).toHaveCount(0);
      await expect(person.page.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toHaveCount(0);
      for (const viewport of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
        await person.page.setViewportSize(viewport);
        await expectFixedAction(person.page);
      }
    }
  } finally { await Promise.all([alice.context.close(), guest.context.close(), bob.context.close()]); }
});

test("il rimborso della quota richiede conferma e si può annullare", async ({ browser }) => {
  const alice = await account(browser, "alice");
  const bob = await account(browser, "bob");
  try {
    await resetActive(alice.page); await resetActive(bob.page);
    await alice.page.goto(`${clientOrigin}/ordina/gruppo`);
    const { link, id } = await invitation(alice.page);
    await bob.page.goto(link);
    await expect.poll(async () => (await bob.page.request.get(`${clientOrigin}/api/pilot/v1/pilot/groups/${id}`)).status()).toBe(200);
    await addProduct(bob.page);
    const before = await snapshot(bob.page, id);
    const response = await bob.page.request.post(`${clientOrigin}/api/pilot/v1/pilot/groups/${id}/pay-share`, {
      headers: { origin: clientOrigin }, data: { revision: before.revision, idempotencyKey: `e2e-modal-quota-${id}` }
    });
    expect(response.ok()).toBe(true);
    const paid = await response.json() as GroupPaymentResult;
    await bob.page.goto(`${clientOrigin}/ordina/carrello`);
    const trigger = bob.page.getByRole("button", { name: "Rimborsa la mia quota", exact: true });
    const modal = bob.page.getByRole("dialog", { name: "Conferma rimborso" });
    await trigger.click();
    await expect(modal).toBeVisible();
    await expect(modal.getByRole("button", { name: "Annulla", exact: true })).toBeFocused();
    await bob.page.keyboard.press("Escape");
    await expect(modal).not.toBeVisible();
    await expect(trigger).toBeFocused();
    expect((await snapshot(bob.page, id)).payments?.find(payment => payment.id === paid.payment.id)?.status).toBe("paid");
    await trigger.click();
    await modal.getByRole("button", { name: "Annulla", exact: true }).click();
    expect((await snapshot(bob.page, id)).payments?.find(payment => payment.id === paid.payment.id)?.status).toBe("paid");
    await trigger.click();
    await modal.getByRole("button", { name: "Conferma rimborso", exact: true }).click();
    await expect.poll(async () => (await snapshot(bob.page, id)).payments?.find(payment => payment.id === paid.payment.id)?.status).toBe("refunded");
  } finally { await Promise.all([alice.context.close(), bob.context.close()]); }
});

test("una quota pagata arriva alla pizzeria e il suo rimborso richiede un nuovo ingresso", async ({ browser }) => {
  const alice = await account(browser, "alice");
  const bob = await account(browser, "bob");
  const operator = await account(browser, "operator", adminOrigin);
  try {
    await resetActive(alice.page);
    await resetActive(bob.page);
    await alice.page.goto(`${clientOrigin}/ordina/gruppo`);
    const { link, id } = await invitation(alice.page);
    await bob.page.goto(link);
    await expect(bob.page.getByRole("heading", { level: 1, name: "Ordine di gruppo" })).toBeVisible();
    await expect.poll(async () => (await bob.page.request.get(`${clientOrigin}/api/pilot/v1/pilot/groups/${id}`)).status()).toBe(200);
    await addProduct(bob.page);
    await expect.poll(async () => {
      const current = await snapshot(bob.page, id);
      return current.participants.find(person => person.id === current.participantId)?.lines.length;
    }).toBeGreaterThan(0);
    const before = await snapshot(bob.page, id);
    const paidResponse = await bob.page.request.post(`${clientOrigin}/api/pilot/v1/pilot/groups/${id}/pay-share`, {
      headers: { origin: clientOrigin }, data: { revision: before.revision, idempotencyKey: `e2e-quota-${id}` }
    });
    expect(paidResponse.ok()).toBe(true);
    const paid = await paidResponse.json() as GroupPaymentResult;
    expect(paid.payment.status).toBe("paid");
    await operator.page.goto(`${adminOrigin}/operazioni`);
    await operator.page.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Ordini", exact: true }).click();
    await expect(operator.page.getByRole("button", { name: new RegExp(`Apri ordine di gruppo ${id} di `) })).toBeVisible();

    const forbidden = await alice.page.request.post(`${clientOrigin}/api/pilot/v1/pilot/groups/${id}/refund-share`, {
      headers: { origin: clientOrigin }, data: { paymentId: paid.payment.id, idempotencyKey: `forbidden-${id}` }
    });
    expect(forbidden.status()).toBe(403);
    await bob.page.goto(`${clientOrigin}/ordina/carrello`);
    await expect(bob.page.getByRole("button", { name: "Aumenta quantità Pizza di Bob", exact: true })).toHaveCount(0);
    await bob.page.getByRole("button", { name: "Rimborsa la mia quota", exact: true }).click();
    const refundConfirmation = bob.page.getByRole("dialog", { name: "Conferma rimborso" });
    await expect(refundConfirmation).toBeVisible();
    await refundConfirmation.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(refundConfirmation).not.toBeVisible();
    await bob.page.getByRole("button", { name: "Rimborsa la mia quota", exact: true }).click();
    await refundConfirmation.getByRole("button", { name: "Conferma rimborso", exact: true }).click();
    await expect.poll(async () => (await snapshot(bob.page, id)).payments?.find(payment => payment.id === paid.payment.id)?.status).toBe("refunded");
    const after = await snapshot(bob.page, id);
    expect(after.participantId).toBeNull();
    expect(after.participants.find(person => person.id === before.participantId)).toBeUndefined();
    expect(after.status).toBe("open");
    await bob.page.goto(link);
    await expect(bob.page.getByRole("heading", { name: "Ordine di gruppo", exact: true })).toBeVisible();
    const rejoined = await snapshot(bob.page, id);
    expect(rejoined.participantId).not.toBe(before.participantId);
    expect(rejoined.participants.find(person => person.id === rejoined.participantId)?.lines).toEqual([]);
  } finally { await Promise.all([alice.context.close(), bob.context.close(), operator.context.close()]); }
});


test("l'invito con prodotti richiede conferma e l'uscita elimina le proprie scelte", async ({ browser }) => {
  const alice = await account(browser);
  const bob = await account(browser, "bob");
  try {
    await resetActive(alice.page); await resetActive(bob.page);
    await alice.page.goto(`${clientOrigin}/ordina/gruppo`);
    const { link, id } = await invitation(alice.page);
    await addProduct(bob.page);
    await bob.page.goto(link);
    await expect(bob.page.getByRole("button", { name: "Entra nel gruppo", exact: true })).toBeVisible();
    expect((await snapshot(alice.page, id)).participants).toHaveLength(1);
    expect(await bob.page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null").cart.lines.length)).toBe(1);
    await bob.page.getByRole("link", { name: "Resta nel carrello", exact: true }).click();
    expect((await snapshot(alice.page, id)).participants).toHaveLength(1);
    await bob.page.goto(link);
    await bob.page.getByRole("button", { name: "Entra nel gruppo", exact: true }).click();
    await expect(bob.page.getByLabel("Link invito", { exact: true })).toBeVisible();
    const joined = await snapshot(bob.page, id);
    expect(joined.participants.find(person => person.id === joined.participantId)?.lines).toHaveLength(1);
    expect(await bob.page.evaluate(() => localStorage.getItem("pizzaos.individual-cart.v1"))).toBeNull();
    bob.page.once("dialog", dialog => dialog.accept());
    await bob.page.getByRole("button", { name: "Lascia il gruppo", exact: true }).click();
    await expect(bob.page.getByRole("heading", { name: "Hai lasciato il gruppo" })).toBeVisible();
    expect((await snapshot(alice.page, id)).participants).toHaveLength(1);
    await bob.page.goto(`${clientOrigin}/ordina/carrello`);
    await expect(bob.page.getByText("Carrello vuoto", { exact: true })).toBeVisible();
  } finally { await Promise.all([alice.context.close(), bob.context.close()]); }
});


test("una scheda superata non ripristina prodotti dopo creazione e annullamento del gruppo", async ({ browser }) => {
  const { context, page } = await account(browser);
  const other = await context.newPage();
  let release: (() => void) | undefined;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  try {
    await addProduct(page);
    await page.route("**/api/pilot/v1/pilot/groups/context?*", async route => { await blocked; await route.continue().catch(() => {}); });
    await other.goto(`${clientOrigin}/ordina/gruppo`);
    await invitation(other);
    other.once("dialog", dialog => dialog.accept());
    await other.getByRole("button", { name: "Annulla il gruppo", exact: true }).click();
    await expect(other.getByText("Gruppo annullato. I rimborsi restano consultabili in questa pagina.")).toBeVisible();
    // The pending cart-mode gate blocks the stale edit before a dialog can open.
    await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeDisabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null").cart.lines)).toEqual([]);
    release?.();
    await page.goto(`${clientOrigin}/ordina/carrello`);
    await expect(page.getByText("Carrello vuoto", { exact: true })).toBeVisible();
  } finally { release?.(); await context.close(); }
});
