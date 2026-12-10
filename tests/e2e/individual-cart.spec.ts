import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import type { IndividualCart, IndividualCheckoutResult, IndividualStore } from "@pizzaos/domain";

// Uses the isolated individual ordering harness and its public Roma/Pizza fixture.
const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3741";

test("il carrello vuoto mostra sfondo uniforme e Powered senza scroll", async ({ page }) => {
  await page.goto(`${clientOrigin}/ordina/carrello`);
  await expect(page.getByText("Carrello vuoto", { exact: true })).toBeVisible();
  for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 740 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    const footer = page.getByRole("contentinfo");
    const navigation = page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(1);
    const footerBox = await footer.boundingBox();
    const navigationBox = await navigation.boundingBox();
    if (!footerBox || !navigationBox) throw new Error("Footer o navigazione senza dimensioni");
    const linkBox = await footer.getByRole("link", { name: "PizzaOS", exact: true }).boundingBox();
    if (!linkBox) throw new Error("Attribuzione senza dimensioni");
    expect(linkBox.y).toBeGreaterThan(0);
    expect(linkBox.y + linkBox.height).toBeLessThan(navigationBox.y);
    const background = await page.getByText("Carrello vuoto", { exact: true }).evaluate(element => getComputedStyle(element.parentElement!.parentElement!).backgroundColor);
    await expect(page.locator("body")).toHaveCSS("background-color", background);
    await expect(page.locator("body")).toHaveCSS("background-image", "none");
    await mkdir(".codex/evidence", { recursive: true });
    await page.screenshot({ path: `.codex/evidence/empty-cart-${viewport.width}x${viewport.height}.png` });
  }
});

test("il carrello attende un catalogo lento senza mostrare identificativi o false indisponibilità", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina`);
  await page.evaluate(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({
    version: 1, updatedAt: new Date().toISOString(), cart: {
      storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
        { productId: "pizza", quantity: 2, optionIds: [], notes: "Ben cotta" }
      ]
    }
  })));
  let releaseCatalog!: () => void;
  const gate = new Promise<void>(resolve => { releaseCatalog = resolve; });
  let catalogRequested!: () => void;
  const requested = new Promise<void>(resolve => { catalogRequested = resolve; });
  // Keep the fixture's initial realtime revision from ending this deliberately pending catalog phase.
  await page.route("**/api/pilot/v1/pilot/realtime/subscriptions", async route => {
    await gate;
    await route.continue();
  });
  // Hold all catalog entry points so discovery and realtime refresh cannot end this loading phase.
  await page.route(/\/api\/pilot\/v1\/pilot\/stores(?:\/roma)?(?:\?.*)?$/, async route => {
    const cartDocument = new URL(route.request().frame().url()).pathname === "/ordina/carrello";
    if (!cartDocument) {
      await route.continue();
      return;
    }
    catalogRequested();
    await gate;
    await route.continue();
  });
  try {
    await page.goto(`${clientOrigin}/ordina/carrello`);
    await requested;
    const loader = page.getByRole("status").filter({ hasText: "Caricamento del carrello…" });
    await expect(loader).toBeAttached();
    const accessibleLabel = page.getByText("Caricamento del carrello…", { exact: true });
    await expect(accessibleLabel).toHaveCSS("clip-path", "inset(50%)");
    await expect(accessibleLabel).toHaveCSS("width", "1px");
    await expect(accessibleLabel).toHaveCSS("height", "1px");
    const pizza = page.locator("[data-client-page-loader] > div");
    await expect(pizza).toBeVisible();
    await expect(pizza).toHaveAttribute("aria-hidden", "true");
    const dimensions = await pizza.boundingBox();
    const navigation = await page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) }).boundingBox();
    if (!dimensions || !navigation) throw new Error("Loader o navigazione senza dimensioni");
    expect(dimensions.width).toBe(115);
    expect(dimensions.height).toBe(115);
    expect(Math.abs(dimensions.y + dimensions.height / 2 - navigation.y / 2)).toBeLessThan(2);
    const imageLoaded = await pizza.locator("span").first().evaluate(async slice => {
      const source = getComputedStyle(slice).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
      if (!source) return false;
      const image = new Image(); image.src = source;
      await image.decode();
      return image.naturalWidth === 345;
    });
    expect(imageLoaded).toBe(true);
    await expect.poll(() => pizza.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(8);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
    await expect(pizza.locator("span").first()).toHaveCSS("animation-name", "none");
    await expect.poll(() => pizza.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
    expect(await pizza.locator("span").evaluateAll(slices => slices.every(slice =>
      getComputedStyle(slice).opacity === "1" && getComputedStyle(slice).transform === "none"
    ))).toBe(true);
    await expect(page.getByRole("button", { name: "Carrello", exact: true })).toBeEnabled();
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "PizzaOS", exact: true })).toBeVisible();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(false);
    // Flush the changed media style, then sample a rendered frame rather than the previous animation list.
    await expect(pizza.locator("span").first()).not.toHaveCSS("animation-name", "none");
    await pizza.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
    await expect(pizza).toBeVisible();
    await expect.poll(() => pizza.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(8);
    await mkdir(".codex/evidence", { recursive: true });
    await page.screenshot({ path: ".codex/evidence/pizza-loading-mobile.png" });
    // Test the live media preference before explicitly controlling the animation timeline.
    // Script-paused CSS animations can remain associated with their effects after a media change.
    const frames = await pizza.evaluate(element => {
      const animations = element.getAnimations({ subtree: true });
      const slices = Array.from(element.children);
      const snapshot = (time: number) => {
        animations.forEach(animation => { animation.pause(); animation.currentTime = time; });
        return slices.map(slice => ({ opacity: Number(getComputedStyle(slice).opacity), transform: getComputedStyle(slice).transform }));
      };
      return { count: animations.length, full: snapshot(0), detached: snapshot(1050), empty: snapshot(3100), restored: snapshot(5700) };
    });
    expect(frames.count).toBe(8);
    expect(frames.full.every(slice => slice.opacity === 1)).toBe(true);
    expect(frames.detached[0].opacity).toBe(0);
    expect(frames.detached[0].transform).not.toBe(frames.full[0].transform);
    expect(frames.empty.every(slice => slice.opacity === 0)).toBe(true);
    expect(frames.restored.every(slice => slice.opacity === 1)).toBe(true);
    await expect(page.getByText(/non più/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "pizza", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Vai al checkout/ })).toHaveCount(0);
  } finally { releaseCatalog(); }
  await expect(page.getByRole("heading", { name: "Pizza", exact: true })).toBeVisible();
  await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Ben cotta");
  await expect(page.getByText("Caricamento del carrello…", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
  await expect(page.getByRole("link", { name: /Vai al checkout/ })).toBeVisible();
  await expect(page.getByText(/non più/)).toHaveCount(0);
});

test("il testo del carrello flottante resta leggibile con gli stili pagina caricati per ultimi", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina`);
  const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
    { productId: "pizza", quantity: 2, optionIds: [], notes: "" }
  ] };
  await page.evaluate(draft => {
    localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: draft }));
  }, cart);
  await page.reload();
  const entry = page.getByRole("link", { name: "Carrello · 2 articoli", exact: true });
  await expect(entry).toBeVisible();
  // Reproduce route-dependent CSS loading order with the actual page stylesheet.
  await entry.evaluate(link => {
    const sheet = Array.from(document.styleSheets).find(candidate => Array.from(candidate.cssRules).some(rule =>
      rule instanceof CSSStyleRule && rule.style.color === "var(--pizzaos-color-primary-text)" && link.matches(rule.selectorText)
    ));
    if (!sheet?.ownerNode) throw new Error("Foglio stili della pagina non trovato");
    document.head.appendChild(sheet.ownerNode);
  });
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await entry.scrollIntoViewIfNeeded();
    await expect(entry).toHaveCSS("color", "rgb(255, 255, 255)");
    await expect(entry).toHaveCSS("background-color", "rgb(10, 56, 79)");
    const colors = await entry.evaluate(link => ({ color: getComputedStyle(link).color, background: getComputedStyle(link).backgroundColor }));
    expect(colors.color).not.toBe(colors.background);
  }
  await entry.click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
  await page.getByRole("link", { name: /Menu$/ }).click();
  await expect(entry).toBeVisible();
  await expect(entry).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(entry).toHaveCSS("background-color", "rgb(10, 56, 79)");
  await page.reload();
  await expect(entry).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(entry).toHaveCSS("background-color", "rgb(10, 56, 79)");
});

async function expectMobileCheckoutAboveNavigation(page: Page) {
  // Quantity clicks can scroll on desktop; resizing can preserve that anchor.
  // Establish the top-of-page precondition before verifying the fixed dock.
  await page.evaluate(() => window.scrollTo(0, 0));
  const checkout = page.getByRole("link", { name: /Vai al checkout/ });
  const navigation = page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) });
  await expect(checkout).toBeVisible();
  const checkoutBox = await checkout.boundingBox();
  const navigationBox = await navigation.boundingBox();
  expect(checkoutBox).not.toBeNull();
  expect(navigationBox).not.toBeNull();
  if (!checkoutBox || !navigationBox) throw new Error("CTA o navigazione prive di dimensioni visibili");
  expect(checkoutBox.y).toBeGreaterThanOrEqual(0);
  expect(checkoutBox.y + checkoutBox.height).toBeLessThanOrEqual(navigationBox.y);
  expect(checkoutBox.x).toBeGreaterThanOrEqual(0);
  expect(checkoutBox.x + checkoutBox.width).toBeLessThanOrEqual(390);
  // A filtered ancestor must not anchor the fixed dock to the summary section.
  expect(navigationBox.y - (checkoutBox.y + checkoutBox.height)).toBeLessThan(60);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await checkout.click({ trial: true });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

test("il checkout resta ancorato sopra la navigazione e il riepilogo è leggibile a fondo pagina", async ({ page }) => {
  await page.goto(`${clientOrigin}/ordina`);
  const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines:
    Array.from({ length: 8 }, () => ({ productId: "pizza", quantity: 1, optionIds: [], notes: "Ben cotta" }))
  };
  await page.evaluate(draft => {
    localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: draft }));
  }, cart);
  await page.goto(`${clientOrigin}/ordina/carrello`);
  await page.getByRole("button", { name: "Conferma i prezzi aggiornati", exact: true }).click();
  for (const viewport of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => window.scrollTo(0, 0));
    const checkout = page.getByRole("link", { name: /Vai al checkout/ });
    await expect(checkout).toBeVisible();
    const dock = checkout.locator("..");
    const navigation = page.getByRole("navigation").filter({ has: page.getByRole("button", { name: "Carrello", exact: true }) });
    await expect.poll(async () => {
      const dockBox = await dock.boundingBox();
      const navBox = await navigation.boundingBox();
      return dockBox && navBox ? navBox.y - dockBox.y - dockBox.height : -1;
    }).toBeGreaterThanOrEqual(0);
    const before = await dock.boundingBox();
    expect(before).not.toBeNull();
    if (!before) throw new Error("Checkout privo di dimensioni");
    expect(before.y).toBeGreaterThan(0);
    expect(before.x).toBeGreaterThanOrEqual(0);
    expect(before.x + before.width).toBeLessThanOrEqual(viewport.width);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(async () => (await dock.boundingBox())?.y).toBeCloseTo(before.y, 0);
    const clearBox = await page.getByRole("button", { name: "Svuota carrello", exact: true }).boundingBox();
    expect(clearBox).not.toBeNull();
    if (!clearBox) throw new Error("Svuota carrello privo di dimensioni");
    expect(clearBox.y + clearBox.height).toBeLessThanOrEqual(before.y);
    await page.screenshot({ path: `.codex/evidence/client-cart-${viewport.width}x${viewport.height}.png` });
  }
});

test("menu, carrello e checkout condividono il draft attraverso navigazione e reload", async ({ page }) => {
  await page.goto(`${clientOrigin}/ordina`);
  await page.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  const cartNavigation = page.getByRole("link", { name: /^Carrello/ });
  await expect(cartNavigation).toHaveAttribute("href", "/ordina/carrello");
  await cartNavigation.click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
  await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
  const quantity = () => page.evaluate(() => {
    const raw = localStorage.getItem("pizzaos.individual-cart.v1");
    const draft = raw ? JSON.parse(raw) as { cart: { lines: { quantity: number }[] } } : null;
    return draft?.cart.lines.reduce((total, line) => total + line.quantity, 0) ?? 0;
  });
  await expect.poll(quantity).toBe(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectMobileCheckoutAboveNavigation(page);
  await mkdir(".codex/evidence", { recursive: true });
  await page.screenshot({ path: ".codex/evidence/client-cart-mobile.png" });
  await page.reload();
  await expect(page.getByRole("button", { name: "Diminuisci quantità Pizza", exact: true })).toBeVisible();
  await expect.poll(quantity).toBe(2);
  await expectMobileCheckoutAboveNavigation(page);
  await page.getByRole("link", { name: /Vai al checkout/ }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/checkout`);
  await expect(page.getByRole("region", { name: "Consegna e pagamento", exact: true })).toBeVisible();
  await expect(page.getByLabel("Modalità", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Consegna e pagamento", exact: true })).toBeVisible();
  await expect.poll(quantity).toBe(2);
  await page.getByRole("link", { name: /Menu$/ }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina#il-menu`);
  await page.getByRole("link", { name: /^Carrello/ }).click();
  await page.getByRole("button", { name: "Svuota carrello", exact: true }).click();
  await expect.poll(quantity).toBe(0);
  await expect(page.getByRole("link", { name: /Sfoglia il menu/ })).toHaveAttribute("href", "/ordina#il-menu");
  await expect(page.getByRole("link", { name: /Vai al checkout/ })).toHaveCount(0);
});

test("i percorsi legacy aprono carrello e checkout operativi", async ({ page }) => {
  await page.goto(`${clientOrigin}/cart`);
  await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
  await expect(page.getByRole("link", { name: /Sfoglia il menu/ })).toBeVisible();
  await page.goto(`${clientOrigin}/checkout`);
  await expect(page).toHaveURL(`${clientOrigin}/ordina/checkout`);
  await expect(page.getByRole("region", { name: "Consegna e pagamento", exact: true })).toBeVisible();
});

test("Ordini resta evidenziato nella pagina dedicata, al reload e nella cronologia", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const orders = page.getByRole("button", { name: "Ordini", exact: true });
  const order = page.getByRole("button", { name: "Ordina", exact: true });
  await page.goto(`${clientOrigin}/ordina/ordini`);
  const activeColor = await order.evaluate(button => getComputedStyle(button).backgroundColor);
  await expect(orders).toHaveCSS("color", activeColor);
  await page.reload();
  await expect(orders).toHaveCSS("color", activeColor);
  await order.click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina`);
  await expect(orders).not.toHaveCSS("color", activeColor);
  await orders.click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini`);
  await expect(orders).toHaveCSS("color", activeColor);
  await page.goBack();
  await expect(page).toHaveURL(`${clientOrigin}/ordina`);
  await expect(orders).not.toHaveCSS("color", activeColor);
  await page.goForward();
  await expect(orders).toHaveCSS("color", activeColor);
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
  await orders.click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini`);
  await expect(orders).toHaveCSS("color", activeColor);
});

test("il checkout del carrello invia un ordine contanti tramite IndividualApi", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${clientOrigin}/ordina`);
  await page.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
  await page.getByRole("link", { name: /Vai al checkout/ }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/checkout`);
  const history = page.getByRole("heading", { name: "Ordini passati", exact: true });
  const refreshOrders = page.getByRole("button", { name: "Aggiorna ordini", exact: true });
  await expect(history).toHaveCount(0);
  await expect(refreshOrders).toHaveCount(0);
  await page.getByRole("radio", { name: "Ritiro in pizzeria", exact: true }).check();
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await page.getByRole("radio", { name: "Contanti al ritiro o alla consegna", exact: true }).check();
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Riepilogo da confermare" })).toBeVisible();
  const response = page.waitForResponse(result => result.url().endsWith("/v1/pilot/checkouts") && result.request().method() === "POST");
  await page.getByRole("button", { name: "Conferma e invia ordine" }).click();
  const checkout = await response;
  expect(checkout.ok()).toBe(true);
  const { order } = await checkout.json() as IndividualCheckoutResult;
  expect(order.method).toBe("cash");
  expect(order.cart.lines).toEqual([expect.objectContaining({ productId: "pizza", quantity: 1 })]);
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
  await expect(history).toHaveCount(0);
  await expect(refreshOrders).toHaveCount(0);
  await page.getByRole("link", { name: "Segui l'ordine", exact: true }).click();
  await expect(history).toBeVisible();
  await expect(refreshOrders).toBeVisible();
  await expect(page.getByRole("heading", { name: "In attesa del ristorante", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "In attesa del ristorante", exact: true })).toBeVisible();
});

test("recupera un extra rimosso dal carrello soltanto dopo conferma e conserva il risultato al reload", async ({ page, browser }) => {
  const endpoint = `${clientOrigin}/api/pilot/v1/pilot/stores/roma`;
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const read = await operator.request.get(endpoint);
  expect(read.ok()).toBe(true);
  const originalStore = await read.json() as IndividualStore;
  try {
    // Update the authoritative fixture so catalog, editor and cart-prices share the same current list.
    const configured = await operator.request.put(endpoint, { headers: { origin: clientOrigin }, data: {
      ...originalStore,
      products: originalStore.products.map(product => product.id === "pizza" ? { ...product, priceCents: 900, options: [] } : product),
    } });
    expect(configured.ok()).toBe(true);
    await page.goto(`${clientOrigin}/ordina`);
    const original: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [
      { productId: "pizza", quantity: 2, optionIds: ["extra-rimosso"], notes: "Ben cotta" }
    ] };
    await page.evaluate(cart => {
      localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart }));
    }, original);
    const persisted = () => page.evaluate(() => {
      const raw = localStorage.getItem("pizzaos.individual-cart.v1");
      return raw ? (JSON.parse(raw) as { cart: IndividualCart }).cart : null;
    });
    await page.goto(`${clientOrigin}/ordina/carrello`);
    await page.getByRole("button", { name: "Modifica Pizza", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Pizza", exact: true });
    await expect(dialog.getByText(/rimo|eliminat|esaurit|non.*disponibil/i)).toBeVisible();
    await expect(dialog.getByText(/18,00\s*€/)).toBeVisible();
    await expect.poll(persisted).toMatchObject(original);
    await dialog.getByRole("button", { name: "Chiudi personalizzazione", exact: true }).click();
    await expect.poll(persisted).toMatchObject(original);
    await page.reload();
    await expect.poll(persisted).toMatchObject(original);
    await page.getByRole("button", { name: "Modifica Pizza", exact: true }).click();
    await dialog.getByRole("button", { name: "Conferma modifica", exact: true }).click();
    const corrected = { ...original, lines: [{ ...original.lines[0], optionIds: [] }] };
    await expect.poll(persisted).toMatchObject(corrected);
    await page.reload();
    await expect.poll(persisted).toMatchObject(corrected);
    await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Ben cotta");
    await expect(page.getByText(/18,00\s*€/).first()).toBeVisible();
  } finally {
    try {
      const currentRead = await operator.request.get(endpoint);
      expect(currentRead.ok()).toBe(true);
      const current = await currentRead.json() as IndividualStore;
      const restored = await operator.request.put(endpoint, { headers: { origin: clientOrigin }, data: {
        ...current, products: originalStore.products,
      } });
      expect(restored.ok()).toBe(true);
    } finally { await operator.close(); }
  }
});

test("il fondo del menu distanzia il carrello e la navbar apre lo storico dedicato", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina`);
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  const history = page.getByRole("heading", { name: "Ordini passati", exact: true });
  await expect(history).toBeHidden();
  await expect(page.getByRole("button", { name: "Aggiorna ordini", exact: true })).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const menuBox = await page.locator("#il-menu").boundingBox();
  const cartBox = await page.getByRole("link", { name: /^Carrello/ }).boundingBox();
  if (!menuBox || !cartBox) throw new Error("Menu o pulsante Carrello privo di dimensioni");
  expect(cartBox.y - menuBox.y - menuBox.height).toBeGreaterThanOrEqual(24);
  await mkdir(".codex/evidence", { recursive: true });
  await page.screenshot({ path: ".codex/evidence/menu-cart-spacing.png" });
  await page.getByRole("button", { name: "Ordini", exact: true }).click();
  await expect(history).toBeVisible();
  await page.reload();
  await expect(history).toBeVisible();
  await page.getByRole("button", { name: "Ordina", exact: true }).click();
  await expect(history).toBeHidden();
  await page.goBack();
  await expect(history).toBeVisible();
  await page.goForward();
  await expect(history).toBeHidden();
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await page.getByRole("button", { name: "Ordini", exact: true }).click();
  await expect(history).toBeVisible();
});
