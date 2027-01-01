import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import type { IndividualCheckoutResult } from "@pizzaos/domain";

const client = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3101";
const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3102";
const fixture = `http://127.0.0.1:${Number(process.env.PIZZAOS_E2E_SERVICE_PORT ?? 3104)}/_test`;
const headers = {
  "x-pizzaos-proxy-secret": "individual-e2e-proxy-secret-32-characters",
  "x-pizzaos-fixture-reset": "menu-ordering-reset",
};

async function reset(request: APIRequestContext, manual: boolean) {
  // Keep the periodic worker from resolving the payment before the explicit recovery.
  const response = await request.post(`${fixture}/reset-menu-state`, {
    headers: { ...headers, "x-fixture-reconciliation": manual ? "manual" : "auto" },
  });
  expect(response.ok()).toBe(true);
}

test.beforeEach(async ({ request, context, page }) => {
  await reset(request, true);
  await context.route(/^https:\/\//, route => route.abort());
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: client, httpOnly: true, sameSite: "Lax" }]);
  await page.setViewportSize({ width: 390, height: 844 });
});
test.afterEach(async ({ request }) => { await reset(request, false); });

async function installCard(context: BrowserContext, holdFirstResponse: boolean) {
  let confirmations = 0;
  await context.exposeFunction("confirmFixtureCard", async (secret: string) => {
    const response = await context.request.post(`${fixture}/confirm-card`, { headers, data: { secret } });
    expect(response.ok()).toBe(true);
    confirmations++;
    return holdFirstResponse && confirmations === 1;
  });
  await context.addInitScript(() => {
    const card = { mount(node: HTMLElement) { node.textContent = "Carta di prova"; }, destroy() {}, on() {}, off() {}, update() {} };
    Object.assign(window, {
      Stripe: () => ({
        elements: () => ({ create: () => card, getElement: () => card }),
        createToken() {}, createPaymentMethod() {},
        async confirmCardPayment(secret: string) {
          if (!("confirmFixtureCard" in window) || typeof window.confirmFixtureCard !== "function") throw new Error("Missing test provider");
          if (await window.confirmFixtureCard(secret)) return new Promise(() => {});
          return { paymentIntent: { status: "succeeded" } };
        },
      }),
    });
  });
  return async () => {
    const response = await context.request.get(`${fixture}/card-charges`, { headers });
    expect(response.ok()).toBe(true);
    return response.json();
  };
}

async function addPizza(page: Page) {
  await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
}

async function orderPizza(page: Page, card: boolean) {
  await page.goto(`${client}/ordina`);
  await page.getByLabel("Scegli la sede").selectOption("roma");
  await addPizza(page);
  await page.goto(`${client}/ordina/checkout`);
  if (card) await page.getByRole("radio", { name: "Carta", exact: true }).check();
  const sent = page.waitForResponse("**/v1/pilot/checkouts");
  await page.getByRole("button", { name: card ? /Conferma e paga 8,00/ : "Conferma e invia ordine" }).click();
  const response = await sent;
  expect(response.ok()).toBe(true);
  const { order } = await response.json() as IndividualCheckoutResult;
  expect(order).toMatchObject({ storeId: "roma", cart: { mode: "pickup" }, quote: { totalCents: 800 } });
  return order.id;
}

async function onlyOrder(context: BrowserContext) {
  const response = await context.request.get(`${client}/api/pilot/v1/pilot/orders`);
  expect(response.ok()).toBe(true);
  const orders = await response.json() as IndividualCheckoutResult["order"][];
  expect(orders).toHaveLength(1);
  return orders[0];
}

test("chiusura prima della risposta carta e ripresa senza una seconda conferma", async ({ context, page }) => {
  const charges = await installCard(context, true);
  const id = await orderPizza(page, true);
  const expected = [{ orderId: id, totalCents: 800, confirmations: 1 }];
  await expect.poll(charges).toEqual(expected);
  await page.close();
  expect(await onlyOrder(context)).toMatchObject({ id, status: "pending_payment" });

  const reopened = await context.newPage();
  await reopened.goto(`${client}/ordina/checkout`);
  await reopened.getByRole("button", { name: "Riprendi pagamento esistente" }).click();
  await expect(reopened.getByRole("heading", { name: "Ordine inviato" })).toBeVisible();
  expect(await onlyOrder(context)).toMatchObject({ id, payment: "paid", status: "awaiting_acceptance" });
  expect(await charges()).toEqual(expected);
});

test("risposta aggiunta persa dopo il salvataggio, stesso tentativo e un solo addebito della differenza", async ({ context, page }) => {
  test.setTimeout(120_000);
  const charges = await installCard(context, false);
  const id = await orderPizza(page, true);
  await page.getByRole("link", { name: "Segui l'ordine" }).click();
  await page.getByRole("button", { name: "Aggiungi prodotti", exact: true }).click();
  await page.getByRole("link", { name: /Sfoglia il menu/ }).click();
  await addPizza(page);
  await page.getByRole("button", { name: "Carrello", exact: true }).click();
  await page.getByRole("button", { name: "Aumenta quantità Pizza", exact: true }).click();
  await page.getByRole("link", { name: /Vai al checkout/ }).click();

  const requests: unknown[] = [];
  await page.route(`**/orders/${id}/additions`, async route => {
    requests.push(route.request().postDataJSON());
    if (requests.length > 1) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await route.abort("connectionreset");
  });
  await page.getByRole("button", { name: /Conferma e paga aggiunta .*16,00/ }).click();
  const recover = page.getByRole("button", { name: "Recupera pagamento aggiunta" });
  await expect(recover).toBeEnabled();
  const original = { orderId: id, totalCents: 800, confirmations: 1 };
  expect(await charges()).toEqual([original, { orderId: id, totalCents: 1600, confirmations: 0 }]);
  await page.reload();
  await expect(page.getByLabel("Dati carta sicuri")).toBeVisible();
  await recover.click();
  await expect(page).toHaveURL(`${client}/ordina/ordini#ordine-${id}`);
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(await onlyOrder(context)).toMatchObject({
    id, quote: { totalCents: 2400 }, additions: [{ payment: "paid", applied: true, deltaCents: 1600 }],
  });
  expect(await charges()).toEqual([original, { orderId: id, totalCents: 1600, confirmations: 1 }]);
});

test("operatore offline durante l'invio, una sola comanda al rientro e dopo la ricarica", async ({ browser, context, page }) => {
  test.setTimeout(120_000);
  const operator = await browser.newContext();
  try {
    await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin, httpOnly: true, sameSite: "Lax" }]);
    const orders = await operator.newPage();
    await orders.goto(`${admin}/operazioni/ordini?sede=roma`);
    await expect(orders.getByText("Non ci sono ordini per questa sede.")).toBeVisible();
    await expect(orders.getByText(/Aggiornamenti in tempo reale/)).toBeVisible();
    // Interrupt an in-flight access refresh. The next online event must restore the active queue.
    const stores = "**/v1/pilot/stores";
    await orders.route(stores, async route => {
      await operator.setOffline(true);
      await route.abort("internetdisconnected");
    }, { times: 1 });
    const interrupted = orders.waitForEvent("requestfailed", req => req.url().endsWith("/v1/pilot/stores"));
    await orders.evaluate(() => window.dispatchEvent(new Event("focus")));
    await interrupted;
    await expect.poll(() => orders.evaluate(() => navigator.onLine)).toBe(false);
    const id = await orderPizza(page, false);
    await expect(page.getByRole("heading", { name: "Ordine inviato" })).toBeVisible();
    const buttons = orders.getByRole("button", { name: /^Apri ordine / });
    await expect(buttons).toHaveCount(0);
    await operator.setOffline(false);
    await expect(buttons).toHaveCount(1);
    await expect(buttons).toHaveAccessibleName(`Apri ordine ${id} di Alice`);
    await expect(orders.getByRole("row").filter({ has: buttons })).toContainText(/Da accettare.*8,00/);
    await orders.reload();
    await expect(buttons).toHaveCount(1);
    await expect(buttons).toHaveAccessibleName(`Apri ordine ${id} di Alice`);
    await orders.getByRole("link", { name: "Visualizzazione Operativa", exact: true }).click();
    await orders.getByRole("button", { name: /^Da accettare\b/i }).click();
    const ticket = orders.getByRole("region", { name: "Comande", exact: true }).getByRole("article");
    await expect(ticket).toHaveCount(1);
    const title = `Ordine #${id.slice(0, 8)}`;
    await expect(ticket).toHaveAccessibleName(title);
    await expect(ticket).toContainText("1 × Pizza");
    await ticket.getByRole("button", { name: /Ritiro/ }).click();
    await expect(orders.getByRole("dialog", { name: title })).toContainText("Alice");
    expect(await onlyOrder(context)).toMatchObject({ id, payment: "cash_due", status: "awaiting_acceptance" });
  } finally {
    await operator.close();
  }
});

test("demo commerciale, rifiuto e nuovo pagamento con rimborso simulato", async ({ context, page, request }) => {
  const response = await request.post(`${fixture}/reset-menu-state`, {
    headers: { ...headers, "x-fixture-simulated-card": "1" },
  });
  expect(response.ok()).toBe(true);
  const external: string[] = [];
  context.on("request", req => {
    if (/^https:\/\/[^/]*stripe\.(com|network)\//i.test(req.url())) external.push(req.url());
  });
  await page.goto(`${client}/ordina`);
  await page.getByLabel("Scegli la sede").selectOption("roma");
  await addPizza(page);
  await page.goto(`${client}/ordina/checkout`);
  const card = page.getByRole("radio", { name: "Carta", exact: true });
  await card.check();
  await expect(page.getByText(/Pagamento carta simulato/)).toBeVisible();
  await expect(page.getByLabel("Dati carta sicuri")).toHaveCount(0);
  const submit = async (label: string) => {
    const sent = page.waitForResponse("**/v1/pilot/checkouts");
    await page.getByRole("button", { name: label, exact: true }).click();
    const res = await sent;
    expect(res.ok()).toBe(true);
    const { order, clientSecret } = await res.json() as IndividualCheckoutResult;
    expect(clientSecret).toBeUndefined();
    expect(order).toMatchObject({ simulatedCard: true, quote: { totalCents: 800 } });
    return order;
  };
  const failed = await submit("Simula rifiuto");
  expect(failed).toMatchObject({ status: "cancelled", payment: "failed", reservationReleased: true });
  await expect(page.getByText("Il pagamento non è riuscito.", { exact: true })).toBeVisible();
  await page.reload();
  await card.check();
  const paid = await submit("Simula pagamento");
  expect(paid.id).not.toBe(failed.id);
  expect(paid).toMatchObject({ status: "awaiting_acceptance", payment: "paid", cart: failed.cart });
  await page.getByRole("link", { name: "Segui l'ordine", exact: true }).click();
  const active = page.getByRole("article", { name: `Ordine in corso ${paid.id}`, exact: true });
  await expect(active).toContainText("Pagamento simulato");
  await active.getByRole("button", { name: "Annulla ordine", exact: true }).click();
  const detail = page.getByRole("article", { name: `Ordine ${paid.id}`, exact: true });
  await expect(detail).toContainText("Rimborso simulato");
  await page.reload();
  await expect(detail).toContainText("Rimborso simulato");
  const charges = await request.get(`${fixture}/card-charges`, { headers });
  expect(await charges.json()).toEqual([]);
  expect(external).toEqual([]);
});

test("due checkout già aperti sullo stesso carrello avviano un solo ordine in contanti", async ({ context, page }) => {
  await page.goto(`${client}/ordina`);
  await page.getByLabel("Scegli la sede").selectOption("roma");
  await addPizza(page);
  const other = await context.newPage();
  const confirm = (tab: Page) => tab.getByRole("button", { name: "Conferma e invia ordine", exact: true });
  for (const tab of [page, other]) {
    await tab.goto(`${client}/ordina/checkout`);
    await expect(confirm(tab)).toBeEnabled();
  }

  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let sends = 0;
  await context.route("**/v1/pilot/checkouts", async route => {
    if (++sends === 1) await held;
    await route.continue();
  });
  try {
    await confirm(page).click();
    await expect.poll(() => sends).toBe(1);
    await confirm(other).click();
    const recover = other.getByRole("button", { name: "Recupera tentativo ordine" });
    await expect(recover).toBeVisible();
    await recover.click();
    await expect(other.getByText(/Un pagamento è ancora in verifica/).first()).toBeVisible();
    expect(sends).toBe(1);
  } finally { release(); }
  await expect(page.getByRole("heading", { name: "Ordine inviato" })).toBeVisible();
  expect(sends).toBe(1);
  expect(await onlyOrder(context)).toMatchObject({
    storeId: "roma", payment: "cash_due", status: "awaiting_acceptance", quote: { totalCents: 800 },
  });
});
