import { expect, test } from "@playwright/test";
import type { IndividualCart, IndividualCheckoutResult, IndividualQuote, IndividualStore } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3761";
const base = `${origin}/api/pilot/v1/pilot`;

test("modifica dal carrello: snapshot bloccati, annulla ripristina e conferma solo le aggiunte", async ({ page, context }, testInfo) => {
  test.setTimeout(180_000);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin, httpOnly: true, sameSite: "Lax" }]);
  const catalog = await page.request.get(`${base}/stores/roma`);
  expect(catalog.ok()).toBe(true);
  const store = await catalog.json() as IndividualStore;
  const cart: IndividualCart = { storeId: store.id, mode: "pickup", slotId: store.slots[0].id, notes: "Ordine originale",
    lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Nota già inviata" }] };
  const quoted = await page.request.post(`${base}/quote`, { headers: { origin }, data: { cart } });
  expect(quoted.ok(), await quoted.text()).toBe(true);
  const quote = await quoted.json() as IndividualQuote;
  const sent = await page.request.post(`${base}/checkouts`, { headers: { origin }, data: { cart, fingerprint: quote.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: crypto.randomUUID() } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const { order } = await sent.json() as IndividualCheckoutResult;
  const accepted = await page.request.post("http://127.0.0.1:3764/v1/pilot/orders/" + order.id + "/actions", {
    headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-origin": origin, origin, cookie: "pizzaos-e2e-actor=operator" },
    data: { action: "accept" }
  });
  expect(accepted.ok(), await accepted.text()).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina/ordini#ordine-${order.id}`);
  const legacyStandard = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), cart: { ...cart, slotId: null,
    notes: "Carrello da conservare", lines: [{ productId: "pizza", quantity: 3, optionIds: [], notes: "Nota carrello standard" }] } });
  await page.evaluate(raw => localStorage.setItem("pizzaos.individual-cart.v1", raw), legacyStandard);
  await page.goto(`${origin}/ordina/carrello`);
  await page.getByRole("button", { name: "Conferma gli aggiornamenti", exact: true }).click();
  await expect(page.getByRole("link", { name: /Vai al checkout/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null")?.cart.priceToken)).toEqual(expect.any(String));
  const standard = await page.evaluate(() => localStorage.getItem("pizzaos.individual-cart.v1"));
  expect(standard).not.toBeNull();
  await page.goto(`${origin}/ordina/ordini#ordine-${order.id}`);
  await page.getByRole("button", { name: "Aggiungi prodotti", exact: true }).click();
  await expect(page).toHaveURL(`${origin}/ordina/carrello`);
  await expect(page.getByRole("heading", { name: "Modifica ordine", exact: true })).toBeVisible();
  const purchased = page.getByRole("region", { name: "Prodotti già inviati" });
  await expect(purchased.getByRole("heading", { name: "1 × Pizza" })).toBeVisible();
  await expect(purchased.getByRole("button")).toHaveCount(0);
  await expect(purchased.getByText("Nota già inviata", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Aumenta quantità Pizza" })).toHaveCount(0);
  await page.getByRole("link", { name: /Sfoglia il menu/ }).click();
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
  await page.getByLabel("Note per Pizza", { exact: true }).fill("Nuova aggiunta");
  await page.reload();
  await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Nuova aggiunta");
  for (const width of [375, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole("button", { name: "Annulla modifica ordine", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`modifica-carrello-${width}.png`), fullPage: true });
  }
  await page.getByRole("button", { name: "Annulla modifica ordine", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Carrello", exact: true })).toBeVisible();
  await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Nota carrello standard");
  expect(await page.evaluate(() => localStorage.getItem("pizzaos.individual-cart.v1"))).toBe(standard);

  await page.goto(`${origin}/ordina/ordini#ordine-${order.id}`);
  await page.getByRole("button", { name: "Aggiungi prodotti", exact: true }).click();
  await page.getByRole("link", { name: /Sfoglia il menu/ }).click();
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await page.getByRole("link", { name: /Vai al checkout/ }).click();
  await expect(page.getByRole("button", { name: "Verifica totale aggiunta", exact: true })).toHaveCount(0);
  const summary = page.getByRole("region", { name: "Riepilogo da confermare" });
  await expect(summary.getByRole("heading", { name: "1 × Pizza", exact: true })).toBeVisible();
  await expect(page.getByText("Nuovo totale ordine", { exact: true })).toBeVisible();
  await expect(summary.getByText("Nota già inviata", { exact: true })).toHaveCount(0);
  for (const width of [375, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const confirm = page.getByRole("button", { name: /Conferma aggiunta .* in contanti/ });
    await expect(confirm).toBeVisible();
    await expect(confirm).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`modifica-checkout-${width}.png`), fullPage: true });
  }
  const applied = page.waitForResponse(response => response.url().endsWith(`/orders/${order.id}/additions`) && response.request().method() === "POST");
  await page.getByRole("button", { name: /Conferma aggiunta .* in contanti/ }).click();
  const response = await applied;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON().lines).toEqual([{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }]);
  await expect(page).toHaveURL(`${origin}/ordina/ordini#ordine-${order.id}`);
  expect(await page.evaluate(() => localStorage.getItem("pizzaos.individual-cart.v1"))).toBe(standard);
  const orders = await page.request.get(`${base}/orders`);
  const current = await orders.json() as IndividualCheckoutResult["order"][];
  expect(current).toHaveLength(1);
  expect(current[0].additions?.filter(addition => addition.applied)).toHaveLength(1);
  expect(current[0].quote.totalCents).toBe(1600);

  await page.getByRole("button", { name: "Aggiungi prodotti", exact: true }).click();
  await page.getByRole("link", { name: /Sfoglia il menu/ }).click();
  await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeVisible();
  const preparing = await page.request.post("http://127.0.0.1:3764/v1/pilot/orders/" + order.id + "/actions", {
    headers: { "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters", "x-pizzaos-origin": origin, origin, cookie: "pizzaos-e2e-actor=operator" },
    data: { action: "prepare" }
  });
  expect(preparing.ok(), await preparing.text()).toBe(true);
  // The isolated fixture has no external realtime transport: reload requests the authoritative state.
  await page.reload();
  const ended = page.getByRole("dialog", { name: "Ordine non più modificabile" });
  await expect(ended).toBeVisible();
  await expect(ended.getByRole("button", { name: "Torna al carrello" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toHaveCount(0);
  for (const width of [375, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`modifica-accettata-${width}.png`), fullPage: true });
  }
  await ended.getByRole("button", { name: "Torna al carrello" }).click();
  await expect(page).toHaveURL(`${origin}/ordina/carrello`);
  await expect(page.getByRole("heading", { name: "Carrello", exact: true })).toBeVisible();
  await expect(page.getByLabel("Note per Pizza", { exact: true })).toHaveValue("Nota carrello standard");
  expect(await page.evaluate(() => localStorage.getItem("pizzaos.order-modification.v1"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("pizzaos.individual-cart.v1"))).toBe(standard);
});
