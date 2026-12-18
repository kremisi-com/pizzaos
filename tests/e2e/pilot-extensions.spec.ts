import { expect, test } from "@playwright/test";
import type { AdminDeliveryItem, DeliveryRider, IndividualCart, IndividualCheckoutResult, IndividualOrder, IndividualQuote, IndividualStore, PilotAnalyticsReport, RiderDelivery } from "@pizzaos/domain";

// Only the isolated harness authenticates these cookies; no production login bypass.
const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3101";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3102";
const clientApi = `${clientOrigin}/api/pilot/v1/pilot`;
const adminApi = `${adminOrigin}/api/pilot/v1/pilot`;

test("operator enables a rider, resolves a delivery issue and completes one canonical cash sale", { tag: "@pilot-delivery" }, async ({ browser, context, page }) => {
  test.setTimeout(120_000);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const operationsContext = await browser.newContext(); const riderContext = await browser.newContext();
  try {
    await operationsContext.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
    await riderContext.addCookies([{ name: "pizzaos-e2e-actor", value: "rider", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
    const initialCatalogResponse = await operationsContext.request.get(`${adminApi}/stores/roma`);
    expect(initialCatalogResponse.ok()).toBe(true);
    const initialCatalog = await initialCatalogResponse.json() as IndividualStore;
    const initialStock = initialCatalog.ingredients.find(ingredient => ingredient.id === "dough")?.stock;
    expect(initialStock).toEqual(expect.any(Number));
    const initialAnalyticsResponse = await operationsContext.request.get(`${adminApi}/stores/roma/analytics?period=today`);
    expect(initialAnalyticsResponse.ok()).toBe(true);
    const initialAnalytics = await initialAnalyticsResponse.json() as PilotAnalyticsReport;

    const address = { text: "Via del Pilota 7, Roma", latitude: 41.9, longitude: 12.5 };
    await page.route("**/v1/pilot/stores/roma/delivery-address-search", route =>
      route.fulfill({ json: [{ kind: "address", ...address }] }));
    await page.goto(`${clientOrigin}/ordina`);
    await page.getByLabel("Scegli la sede").selectOption("roma");
    await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    await page.getByRole("radio", { name: "Consegna a domicilio", exact: true }).check();
    await page.getByLabel("Indirizzo completo", { exact: true }).fill("Via del Pilota 7");
    await page.getByRole("option", { name: address.text, exact: true }).click();
    await page.getByLabel("Note per l’ordine").or(page.getByLabel("Note per l'ordine")).fill("CANARY-cucina");
    await page.getByLabel("Istruzioni per la consegna").fill("CANARY-citofono");
    await page.getByRole("radio", { name: "Contanti al ritiro o alla consegna", exact: true }).check();
    const submitted = page.waitForResponse(response => response.url().endsWith("/v1/pilot/checkouts") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Conferma e invia ordine" }).click();
    const checkout = await submitted;
    expect(checkout.ok()).toBe(true);
    const { order } = await checkout.json() as IndividualCheckoutResult;
    expect(order.quote.totalCents).toBe(1000);
    await page.getByRole("link", { name: "Segui l'ordine", exact: true }).click();

    const operations = await operationsContext.newPage();
    await operations.goto(`${adminOrigin}/operazioni`);
    await expect(operations.getByLabel("Negozio Attivo", { exact: true })).toHaveValue("roma");
    const navigation = operations.getByRole("navigation", { name: "Navigazione admin" });
    await navigation.getByRole("link", { name: "Ordini", exact: true }).click();
    await operations.getByRole("button", { name: `Apri ordine ${order.id} di Alice`, exact: true }).click();
    const detail = operations.getByRole("article").filter({ hasText: order.id });
    for (const name of ["Accetta ordine", "Inizia preparazione", "Segna pronto"]) {
      await detail.getByRole("button", { name, exact: true }).click();
    }
    await navigation.getByRole("link", { name: "Consegne", exact: true }).click();
    await operations.getByLabel("Email rider").fill("rider@example.test");
    await operations.getByLabel("Nome rider").fill("Rider Pilota");
    await operations.getByRole("button", { name: "Abilita rider", exact: true }).click();
    await expect(operations.getByRole("button", { name: "Disattiva Rider Pilota", exact: true })).toBeVisible();
    const ridersResponse = await operationsContext.request.get(`${adminApi}/stores/roma/riders`);
    expect(ridersResponse.ok()).toBe(true);
    const enabled = (await ridersResponse.json() as DeliveryRider[]).find(candidate => candidate.email === "rider@example.test");
    expect(enabled?.active).toBe(true);
    if (!enabled) throw new Error("Il rider abilitato non è presente nel port pubblico");
    await operations.getByLabel(`Rider per ordine ${order.id}`, { exact: true }).selectOption(enabled.id);
    await operations.getByRole("button", { name: `Assegna per ordine ${order.id}`, exact: true }).click();
    await expect.poll(async () => {
      const response = await operationsContext.request.get(`${adminApi}/stores/roma/deliveries`);
      return (await response.json() as AdminDeliveryItem[]).find(item => item.orderId === order.id)?.riderId;
    }).toBe(enabled.id);

    // The rider port provides just the operational delivery DTO, with no generic operator grants.
    const riderList = await riderContext.request.get(`${adminApi}/rider/deliveries`);
    expect(riderList.ok()).toBe(true);
    const dto = (await riderList.json() as RiderDelivery[]).find(item => item.orderId === order.id);
    expect(dto).toMatchObject({ cashDueCents: 1000, notes: "CANARY-citofono", address: { text: address.text } });
    expect(await riderList.text()).not.toMatch(/CANARY-cucina|customerId|providerIntentId|refundId|alice@example.test|fingerprint|"stock"/);
    const rawAction = await riderContext.request.post(`${adminApi}/orders/${order.id}/actions`, { headers: { origin: adminOrigin }, data: { action: "dispatch" } });
    expect(rawAction.status()).toBe(403);
    expect((await riderContext.request.get(`${adminApi}/stores/roma/analytics?period=today`)).status()).toBe(403);

    const riderPage = await riderContext.newPage();
    await riderPage.goto(`${adminOrigin}/rider`);
    await expect(riderPage.getByText("Via del Pilota 7, Roma", { exact: true })).toBeVisible();
    await riderPage.getByRole("button", { name: /avvia/i }).click();
    await expect(riderPage.getByRole("button", { name: /completa/i })).toBeVisible();
    const report = riderPage.getByRole("button", { name: /segnala.*problema/i });
    if (await riderPage.getByRole("textbox").count() === 0) await report.click();
    await riderPage.getByRole("textbox").fill("Cliente assente al primo tentativo");
    const submit = riderPage.getByRole("button", { name: /invia|conferma/i });
    if (await submit.count() > 0) await submit.click(); else await report.click();
    await expect(riderPage.getByText("Cliente assente al primo tentativo", { exact: true })).toBeVisible();
    await expect(riderPage.getByRole("button", { name: /completa/i })).toHaveCount(0);

    await operations.reload();
    await navigation.getByRole("link", { name: "Consegne", exact: true }).click();
    await expect(operations.getByText("Consegna da risolvere", { exact: true })).toBeVisible();
    await expect(operations.getByText("Cliente assente al primo tentativo", { exact: true })).toBeVisible();
    await operations.getByLabel(`Rider per ordine ${order.id}`, { exact: true }).selectOption(enabled.id);
    await operations.getByRole("button", { name: `Assegna per ordine ${order.id}`, exact: true }).click();
    await expect(operations.getByText("Consegna da risolvere", { exact: true })).toHaveCount(0);
    // Authenticated polling must discover the same-rider retry without a forced rider reload.
    await expect(riderPage.getByRole("button", { name: /completa/i })).toBeVisible();
    await riderPage.getByRole("button", { name: /completa/i }).click();
    await expect(riderPage.getByText("Via del Pilota 7, Roma", { exact: true })).toHaveCount(0);
    const returned = riderPage.getByRole("button", { name: "Conferma rientro" });
    await returned.click();
    await expect(returned).toHaveCount(0);
    await expect(page.getByRole("article", { name: `Ordine ${order.id}`, exact: true }).getByText("Completato", { exact: true })).toBeVisible();

    const customerOrders = await context.request.get(`${clientApi}/orders`);
    expect(customerOrders.ok()).toBe(true);
    expect((await customerOrders.json() as IndividualOrder[]).find(candidate => candidate.id === order.id)).toMatchObject({ status: "completed", payment: "cash_paid" });
    // Canonical completion retries must preserve both inventory and the analytics journal.
    for (let retry = 0; retry < 2; retry += 1) {
      const response = await operationsContext.request.post(`${adminApi}/orders/${order.id}/actions`, { headers: { origin: adminOrigin }, data: { action: "complete" } });
      expect(response.ok()).toBe(true);
    }
    const finalCatalogResponse = await operationsContext.request.get(`${adminApi}/stores/roma`);
    const finalCatalog = await finalCatalogResponse.json() as IndividualStore;
    expect(finalCatalog.ingredients.find(ingredient => ingredient.id === "dough")?.stock).toBe((initialStock ?? 0) - 1);
    const finalAnalyticsResponse = await operationsContext.request.get(`${adminApi}/stores/roma/analytics?period=today`);
    expect(finalAnalyticsResponse.ok()).toBe(true);
    const finalAnalytics = await finalAnalyticsResponse.json() as PilotAnalyticsReport;
    expect(finalAnalytics.completedOrders).toBe(initialAnalytics.completedOrders + 1);
    expect(finalAnalytics.salesCents).toBe(initialAnalytics.salesCents + 1000);
    expect(finalAnalytics.topProducts.find(product => product.productId === "pizza")).toMatchObject({ name: "Pizza", quantity: 1 });
    await operations.reload();
    await navigation.getByRole("link", { name: "Analytics & AI", exact: true }).click();
    await expect(operations.getByRole("heading", { name: "Vendite e ordini", exact: true })).toBeVisible();
    await expect(operations.getByText("10,00 €", { exact: true }).first()).toBeVisible();
  } finally {
    await operationsContext.close(); await riderContext.close();
  }
});

test("an assignment reorders the active rider route from the device position without a reload", async ({ browser, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin, httpOnly: true, sameSite: "Lax" }]);
  const operations = await browser.newContext();
  const rider = await browser.newContext({ permissions: ["geolocation"], geolocation: { latitude: 41.9, longitude: 12.496 } });
  try {
    await operations.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
    await rider.addCookies([{ name: "pizzaos-e2e-actor", value: "rider", url: adminOrigin, httpOnly: true, sameSite: "Lax" }]);
    const operatorHeaders = { origin: adminOrigin };
    const customerHeaders = { origin: clientOrigin };
    const enable = await operations.request.post(`${adminApi}/stores/roma/riders`, {
      headers: operatorHeaders, data: { email: "rider@example.test", name: "Rider Pilota" }
    });
    expect(enable.ok()).toBe(true);
    const membership = await enable.json() as DeliveryRider;

    const names = ["Via del Giro 1, Roma", "Via del Giro 2, Roma", "Via del Giro 3, Roma"] as const;
    const prepare = async (text: string, longitude: number) => {
      const cart: IndividualCart = { storeId: "roma", mode: "delivery", slotId: null, notes: "",
        address: { text, latitude: 41.9, longitude }, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] };
      const quoted = await context.request.post(`${clientApi}/quote`, { headers: customerHeaders, data: { cart } });
      expect(quoted.ok()).toBe(true);
      const quote = await quoted.json() as IndividualQuote;
      const checkout = await context.request.post(`${clientApi}/checkouts`, { headers: customerHeaders,
        data: { cart, fingerprint: quote.fingerprint, phone: "+39 3331234567", method: "cash", idempotencyKey: `route-${text}-${Date.now()}` } });
      expect(checkout.ok()).toBe(true);
      const { order } = await checkout.json() as IndividualCheckoutResult;
      for (const action of ["accept", "prepare", "ready"]) {
        const response = await operations.request.post(`${adminApi}/orders/${order.id}/actions`, { headers: operatorHeaders, data: { action } });
        expect(response.ok(), action).toBe(true);
      }
      return order.id;
    };
    const assign = async (orderId: string, riderId: string) => {
      const orders = await operations.request.get(`${adminApi}/orders?storeId=roma`);
      const current = (await orders.json() as { id: string; revision: number }[]).find(item => item.id === orderId);
      const response = await operations.request.put(`${adminApi}/orders/${orderId}/assignment`, {
        headers: operatorHeaders, data: { riderId, expectedRevision: current?.revision }
      });
      expect(response.status()).toBe(204);
    };
    const a = await prepare(names[0], 12.495);
    const b = await prepare(names[1], 12.499);
    const c = await prepare(names[2], 12.486);
    await assign(a, membership.id);
    await assign(b, membership.id);

    const page = await rider.newPage();
    const waypoints = page.getByText(/^Via del Giro [123], Roma$/);
    await page.goto(`${adminOrigin}/rider`);
    await expect(waypoints).toHaveText([names[0], names[1]]);

    await assign(c, membership.id);
    await expect(waypoints).toHaveText([names[1], names[0], names[2]]);

    const enableReplacement = await operations.request.post(`${adminApi}/stores/roma/riders`, {
      headers: operatorHeaders, data: { email: "replacement@example.test", name: "Altro rider" }
    });
    expect(enableReplacement.ok()).toBe(true);
    const replacement = await enableReplacement.json() as DeliveryRider;
    await assign(c, replacement.id);
    await expect(waypoints).toHaveText([names[0], names[1]]);

    const load = await rider.request.get(`${adminApi}/rider/stores/roma/load`);
    const dispatch = await rider.request.post(`${adminApi}/rider/stores/roma/depart`, { headers: operatorHeaders,
      data: { orderIds: [a, b], expectedVersion: (await load.json()).version, requestId: "rider-trip" } });
    expect(dispatch.status()).toBe(204);
    await page.getByRole("article").filter({ hasText: names[0] }).getByRole("button", { name: /completa/i }).click();
    await expect(waypoints).toHaveText([names[1]]);

    const cancel = await operations.request.post(`${adminApi}/orders/${b}/actions`, { headers: operatorHeaders, data: { action: "cancel" } });
    expect(cancel.status()).toBe(200);
    await expect(waypoints).toHaveCount(0);
  } finally {
    await operations.close();
    await rider.close();
  }
});
