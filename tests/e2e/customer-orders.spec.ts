import { expect, test } from "@playwright/test";
import type { IndividualCart, IndividualCheckoutResult, IndividualQuote, IndividualStore } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3761";
const serviceOrigin = "http://127.0.0.1:3764";

test("l'icona secondary nello Storico aggiorna gli ordini e completa la rotazione", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina/ordini`);
  const history = page.getByRole("region", { name: "Storico", exact: true });
  const refresh = history.getByRole("button", { name: "Aggiorna ordini", exact: true });
  const icon = refresh.locator("svg");
  await expect(refresh).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByText("Aggiorna ordini", { exact: true })).toHaveCount(0);
  const title = await history.getByRole("heading", { name: "Storico", exact: true }).boundingBox();
  const bounds = await icon.boundingBox();
  expect(title).not.toBeNull();
  expect(bounds).not.toBeNull();
  expect(Math.abs(bounds!.y + bounds!.height / 2 - title!.y - title!.height / 2)).toBeLessThan(2);
  expect(bounds!.x).toBeGreaterThan(title!.x + title!.width);
  expect(await icon.evaluate(element => {
    const style = getComputedStyle(element);
    const probe = document.createElement("span");
    probe.style.color = "var(--pizzaos-color-secondary)";
    element.parentElement!.append(probe);
    const matches = style.color === getComputedStyle(probe).color
      && Math.abs(parseFloat(style.width) - parseFloat(getComputedStyle(element.parentElement!).fontSize)) < 0.1;
    probe.remove();
    return matches;
  })).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("orders-refresh-mobile.png"), fullPage: true });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/pilot/v1/pilot/orders*", async route => { await pending; await route.continue(); });
  const request = page.waitForRequest(request => request.url().includes("/api/pilot/v1/pilot/orders"));
  await refresh.click();
  await request;
  await expect(refresh).toBeDisabled();
  await expect(refresh).toHaveAttribute("aria-busy", "true");
  await expect(icon).toHaveCSS("animation-duration", "0.6s");
  await expect.poll(() => icon.evaluate(element => getComputedStyle(element).transform)).not.toBe("none");
  release();
  await expect(refresh).toBeEnabled();
  await expect(refresh).toHaveAttribute("aria-busy", "false");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await refresh.click();
  await expect(icon).toHaveCSS("transform", "none");
  await expect(refresh).toBeEnabled();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(refresh).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("orders-refresh-desktop.png"), fullPage: true });
});

test("la persona in copertina apre il login ospite e il profilo autenticato", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina`);
  const access = page.getByRole("link", { name: "Accedi", exact: true });
  await expect(access).toBeVisible({ timeout: 45_000 });
  await expect(access).toHaveAttribute("href", "/accesso");
  await expect(access.locator("svg")).toHaveCount(1);
  await expect(page.getByText("Accedi", { exact: true })).toHaveCount(0);
  await access.click();
  await expect(page).toHaveURL(`${clientOrigin}/accesso`);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${clientOrigin}/ordina`);
  const profile = page.getByRole("link", { name: "Apri profilo", exact: true });
  await expect(profile).toHaveAttribute("href", "/ordina/profilo");
  await expect(profile.locator("svg")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Accedi", exact: true })).toHaveCount(0);
  await profile.click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/profilo`);
});

test("Ordini ospite è una pagina dedicata, con accesso e navigazione persistente", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina/ordini`);
  await expect(page.getByRole("heading", { name: "Ordini passati", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Accedi", exact: true })).toHaveAttribute("href", "/accesso?ritorno=%2Fordina%2Fordini");
  await expect(page.getByRole("heading", { name: "Il menu", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Conferma e invia ordine", exact: true })).toHaveCount(0);
  await page.goto(`${clientOrigin}/orders`);
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini`);
  await page.goto(`${clientOrigin}/ordina#i-tuoi-ordini`);
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini`);
  await page.getByRole("button", { name: "Ordina", exact: true }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina`);
  await page.getByRole("button", { name: "Ordini", exact: true }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Ordini passati", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`${clientOrigin}/ordina`);
  await page.goForward();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini`);
});

test("checkout reale, avanzamento, storico e riordino mantengono un solo ordine", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina`);
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await page.getByRole("link", { name: /Vai al checkout/ }).click();
  await expect(page.getByText(/3331234567/)).toBeVisible();
  const cash = page.getByRole("radio", { name: "Contanti al ritiro o alla consegna", exact: true });
  if (await cash.count()) await cash.check();
  else await page.getByLabel("Come paghi?", { exact: true }).selectOption("cash");
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  const sent = page.waitForResponse(response => response.url().endsWith("/v1/pilot/checkouts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  const response = await sent;
  expect(response.ok()).toBe(true);
  const { order } = await response.json() as IndividualCheckoutResult;
  await page.getByRole("link", { name: "Segui l'ordine", exact: true }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/ordini#ordine-${order.id}`);
  await expect(page.getByRole("heading", { name: "In attesa del ristorante", exact: true })).toBeVisible();
  await expect(page.getByRole("list", { name: "Avanzamento ordine" })).toBeVisible();
  await expect(page.getByText(/Stima:|Rider in avvicinamento|Com’è andato/)).toHaveCount(0);
  await page.getByLabel(`Note ordine ${order.id}`, { exact: true }).fill("Citofono aggiornato");
  const updatedNotes = page.waitForResponse(result => result.url().endsWith(`/orders/${order.id}/notes`) && result.request().method() === "PATCH");
  await page.getByRole("button", { name: "Aggiorna note", exact: true }).click();
  expect((await updatedNotes).ok()).toBe(true);
  await expect(page.getByLabel(`Note ordine ${order.id}`, { exact: true })).toHaveValue("Citofono aggiornato");
  for (const width of [375, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`ordine-in-corso-${width}.png`), fullPage: true });
  }
  const before = await page.request.get(clientOrigin + "/api/pilot/v1/pilot/stores/roma/customer-communications");
  expect(await before.json()).toMatchObject({ eligible: false, answered: false });
  await expect(page.getByRole("form", { name: /Offerte e promozioni/ })).toHaveCount(0);
  for (const action of ["accept", "prepare", "ready", "complete"]) {
    const changed = await page.request.post(`${serviceOrigin}/v1/pilot/orders/${order.id}/actions`, {
      headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-origin": clientOrigin, origin: clientOrigin, cookie: "pizzaos-e2e-actor=operator" }, data: { action }
    });
    expect(changed.ok(), await changed.text()).toBe(true);
  }
  const history = page.getByRole("region", { name: "Storico", exact: true });
  await expect(history.getByRole("button", { name: "Riordina", exact: true })).toBeVisible();
  await page.reload();
  await expect(history.getByText("Completato", { exact: true })).toBeVisible();
  const invitation = page.getByRole("form", { name: /Offerte e promozioni/ });
  await expect(invitation).toHaveCount(1);
  await expect(invitation.getByRole("checkbox")).toHaveCount(4);
  await expect(invitation.locator("input:checked")).toHaveCount(0);
  await invitation.getByRole("button", { name: "No, grazie" }).click();
  await expect(invitation).toHaveCount(0);
  const reread = page.waitForResponse(response => response.request().method() === "GET" && response.url().endsWith("/customer-communications"));
  await page.reload();
  expect(await (await reread).json()).toMatchObject({ answered: true, email: false, push: false, profiling: false, birthday: null });
  await expect(history.getByText("Completato", { exact: true })).toBeVisible();
  await expect(invitation).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${clientOrigin}/ordina/ordini`);
  const card = history.getByRole("article", { name: `Ordine ${order.id}`, exact: true });
  const code = card.getByText(order.id, { exact: false, selector: "p" });
  await expect(code).toBeHidden();
  await expect(card.getByText(/\d{1,2} \p{L}+ \d{4} - \d{2}:\d{2}/u)).toHaveCount(1);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const reorder = card.getByRole("button", { name: "Riordina", exact: true });
    const summary = card.locator("summary");
    const status = card.getByText("Completato", { exact: true });
    const total = card.locator("p").filter({ hasText: /^\d+,\d{2}\s*€/ });
    const actionBounds = await reorder.boundingBox();
    const summaryBounds = await summary.boundingBox();
    const statusBounds = await status.boundingBox();
    const totalBounds = await total.boundingBox();
    expect(Math.abs(actionBounds!.y - summaryBounds!.y)).toBeLessThan(2);
    expect(statusBounds!.y).toBeGreaterThan(totalBounds!.y + totalBounds!.height);
    expect(statusBounds!.x + statusBounds!.width).toBeCloseTo(totalBounds!.x + totalBounds!.width, 0);
    await expect(reorder).toHaveCSS("border-top-width", "0px");
    expect(await reorder.evaluate(element => {
      const probe = document.createElement("span");
      probe.style.color = "var(--pizzaos-color-secondary)";
      element.append(probe);
      const matches = getComputedStyle(element).color === getComputedStyle(probe).color;
      probe.remove();
      return matches;
    })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByText("Vedi dettagli", { exact: true }).click();
  await expect(code).toBeVisible();
  await expect(code).toHaveText(`Codice Ordine:${order.id}`);
  await page.screenshot({ path: testInfo.outputPath("storico-mobile.png"), fullPage: true });
  await history.getByRole("button", { name: "Riordina", exact: true }).click();
  await expect(page.getByRole("link", { name: "Vai al carrello", exact: true })).toBeVisible();
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null") as { cart: { slotId: string | null; notes: string; lines: { quantity: number }[] } } | null);
  expect(draft?.cart.slotId).toBeNull();
  expect(draft?.cart.notes).toBe("Citofono aggiornato");
  expect(draft?.cart.lines).toHaveLength(1);
  await page.getByRole("link", { name: "Vai al carrello", exact: true }).click();
  await expect(page).toHaveURL(`${clientOrigin}/ordina/carrello`);
  const orders = await page.request.get(`${clientOrigin}/api/pilot/v1/pilot/orders`);
  expect(await orders.json()).toHaveLength(1);
});


test("azioni ordine affiancate e annullamento a larghezza piena con bordo rosso", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const base = `${clientOrigin}/api/pilot/v1/pilot`;
  const catalog = await page.request.get(`${base}/stores/roma`);
  expect(catalog.ok()).toBe(true);
  const store = await catalog.json() as IndividualStore;
  const cart: IndividualCart = { storeId: store.id, mode: "pickup", slotId: store.slots[0].id, notes: "",
    lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] };
  const quoted = await page.request.post(`${base}/quote`, { headers: { origin: clientOrigin }, data: { cart } });
  expect(quoted.ok()).toBe(true);
  const quote = await quoted.json() as IndividualQuote;
  const sent = await page.request.post(`${base}/checkouts`, { headers: { origin: clientOrigin },
    data: { cart, fingerprint: quote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: crypto.randomUUID() } });
  expect(sent.ok()).toBe(true);
  const { order } = await sent.json() as IndividualCheckoutResult;
  await page.goto(`${clientOrigin}/ordina/ordini#ordine-${order.id}`);
  await expect(page.getByRole("button", { name: "Aggiungi prodotti", exact: true })).toBeVisible();
  for (const width of [375, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const notesButton = page.getByRole("button", { name: "Aggiorna note", exact: true });
    const additionsButton = page.getByRole("button", { name: "Aggiungi prodotti", exact: true });
    const cancelButton = page.getByRole("button", { name: "Annulla ordine", exact: true });
    const noteBounds = (await notesButton.boundingBox())!;
    const additionBounds = (await additionsButton.boundingBox())!;
    const cancelBounds = (await cancelButton.boundingBox())!;
    const textareaBounds = (await page.getByLabel(`Note ordine ${order.id}`, { exact: true }).boundingBox())!;
    expect(Math.abs(noteBounds.y - additionBounds.y)).toBeLessThan(2);
    expect(noteBounds.width).toBeCloseTo(additionBounds.width, 0);
    expect(cancelBounds.x).toBeCloseTo(textareaBounds.x, 0);
    expect(cancelBounds.width).toBeCloseTo(textareaBounds.width, 0);
    expect(additionBounds.x + additionBounds.width).toBeCloseTo(cancelBounds.x + cancelBounds.width, 0);
    expect(cancelBounds.y).toBeGreaterThan(noteBounds.y + noteBounds.height);
    expect(await cancelButton.evaluate(element => {
      const probe = document.createElement("span");
      probe.style.color = "var(--pizzaos-color-critical)";
      element.append(probe);
      const matches = getComputedStyle(element).borderTopColor === getComputedStyle(probe).color;
      probe.remove();
      return matches;
    })).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`azioni-ordine-${width}.png`), fullPage: true });
  }
});

test("la mancia compare dopo la consegna e recupera lo stesso tentativo nello storico", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  const api = "/api/pilot/v1/pilot";
  const cart: IndividualCart = { storeId: "roma", mode: "delivery", slotId: null, notes: "",
    address: { text: "Via del Pilota 21, Roma", latitude: 41.9, longitude: 12.5 },
    lines: [{ productId: "pizza", quantity: 1, notes: "", optionIds: [] }] };
  const quoted = await context.request.post(`${clientOrigin}${api}/quote`, { headers: { origin: clientOrigin }, data: { cart } });
  expect(quoted.ok(), await quoted.text()).toBe(true);
  const quote = await quoted.json() as IndividualQuote;
  const checkout = await context.request.post(`${clientOrigin}${api}/checkouts`, { headers: { origin: clientOrigin },
    data: { cart, fingerprint: quote.fingerprint, phone: "+39 3331234567", method: "cash", idempotencyKey: "delivery-tip-browser" } });
  expect(checkout.ok(), await checkout.text()).toBe(true);
  const { order } = await checkout.json() as IndividualCheckoutResult;
  let tipPhase: "processing" | "paid" | null = null;
  let starts = 0;
  let reads = 0;
  await page.route(`**${api}/orders/${order.id}/tip**`, async route => {
    const request = route.request();
    if (request.method() === "GET") reads++;
    else if (request.url().endsWith("/reconcile")) tipPhase = "paid";
    else {
      starts++;
      expect(request.postDataJSON()).toEqual({ amountCents: 301, recipient: "both" });
      tipPhase = "processing";
    }
    const view = { recipients: ["rider", "store", "both"], tip: tipPhase ? {
      id: "tip-browser", recipient: "both", amountCents: 301, riderCents: 151, storeCents: 150,
      status: tipPhase, adjustment: null, paidAt: tipPhase === "paid" ? "2026-12-07T12:00:00Z" : null
    } : null };
    await route.fulfill({ json: request.method() === "GET" ? view : { view } });
  });

  await page.goto(`${clientOrigin}/ordina/ordini`);
  await expect(page.getByRole("article", { name: `Ordine in corso ${order.id}` })).toBeVisible();
  expect(reads).toBe(0);
  await expect(page.getByRole("button", { name: "Lascia una mancia" })).toHaveCount(0);

  for (const action of ["accept", "prepare", "ready", "dispatch", "complete"]) {
    const response = await context.request.post(`${serviceOrigin}/v1/pilot/orders/${order.id}/actions`, {
      headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-origin": clientOrigin, origin: clientOrigin, cookie: "pizzaos-e2e-actor=operator" },
      data: action === "dispatch" ? { action, riderId: null, expectedAssignment: null } : { action }
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.reload();
  const delivered = page.getByRole("article", { name: `Ordine ${order.id}`, exact: true });
  await expect(delivered).toBeVisible();
  expect(reads).toBe(0);
  await delivered.locator("summary").click();
  await delivered.getByRole("button", { name: "Lascia una mancia" }).click();
  await delivered.getByLabel("Importo personalizzato (1–20 €)").fill("3,01");
  await delivered.getByRole("radio", { name: "Entrambi (50/50)" }).check();
  await expect(delivered.getByText(/^1,51\s+€$/)).toBeVisible();
  await expect(delivered.getByText(/^1,50\s+€$/)).toBeVisible();
  await delivered.getByRole("button", { name: "Continua al pagamento" }).click();
  await expect(delivered.getByText("Pagamento in verifica.")).toBeVisible();
  await page.reload();
  await delivered.locator("summary").click();
  await delivered.getByRole("button", { name: "Verifica pagamento" }).click();
  await expect(delivered.getByText(/Mancia inviata.*3,01/)).toBeVisible();
  await expect(delivered.getByRole("button", { name: "Lascia una mancia" })).toHaveCount(0);
  expect(starts).toBe(1);
});
