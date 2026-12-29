import { expect, test } from "@playwright/test";
import type { CustomerMembership, CustomerPlan, IndividualQuote } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3981";
const base = `${origin}/api/pilot/v1/pilot`;

// The isolated service fixture uses an explicitly paid fake membership provider.
// This validates browser -> HTTP -> authoritative pricing, not Stripe or real card collection.
test("profilo abbonamento: recupero risposta persa, sconto canonico, disdetta e rimborso assistito", async ({ page, context, browser }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  try {
    const saved = await operator.request.put(`${base}/stores/roma/customer-plans/admin`, { headers: { origin }, data: {
      requestId: "membership-browser-draft", name: "Piano configurato nel test", priceCents: 1200, months: 1,
      recurring: true, kind: "percent", value: 2000, productIds: [], orderLimit: 2
    } });
    expect(saved.ok()).toBe(true); const plan = await saved.json() as CustomerPlan;
    const published = await operator.request.post(`${base}/stores/roma/customer-plans/${plan.id}/publish`, { headers: { origin }, data: { revision: plan.revision } });
    expect(published.ok()).toBe(true);
    const quote = async () => {
      const response = await page.request.post(`${base}/quote`, { headers: { origin }, data: { cart: {
        storeId: "roma", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }], mode: "pickup", slotId: null, notes: ""
      } } });
      expect(response.ok()).toBe(true); return response.json() as Promise<IndividualQuote>;
    };
    expect((await quote()).subtotalCents).toBe(800);
    // Keep an old read visible until the customer explicitly recovers the lost command response.
    let allowCurrentRead = false;
    await page.route("**/stores/roma/customer-membership?expectedActorId=alice", async route => {
      if (!allowCurrentRead && route.request().method() === "GET") await route.fulfill({ status: 200, contentType: "application/json", body: "null" });
      else await route.continue();
    });
    let loseResponse = true;
    await page.route("**/stores/roma/customer-membership/purchase", async route => {
      const response = await route.fetch();
      if (loseResponse) { loseResponse = false; await route.abort("connectionreset"); }
      else await route.fulfill({ response });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/ordina/profilo?sede=roma`);
    await page.locator("#abbonamento > summary").click();
    const panel = page.locator("#abbonamento");
    await panel.getByRole("button", { name: "Acquista", exact: true }).click();
    await expect(panel.getByRole("alert")).toContainText("Connessione interrotta");
    await panel.getByRole("button", { name: "Verifica acquisto precedente", exact: true }).click();
    await expect(panel.getByText("Attivo", { exact: true })).toBeVisible();
    allowCurrentRead = true;
    expect((await quote())).toMatchObject({ subtotalCents: 640, promotions: { membership: { name: "Piano configurato nel test", discountCents: 160 } } });
    const membershipResponse = await page.request.get(`${base}/stores/roma/customer-membership?expectedActorId=alice`);
    const membership = await membershipResponse.json() as CustomerMembership;
    const list = await operator.request.get(`${base}/stores/roma/customer-memberships/admin`);
    expect((await list.json() as (CustomerMembership & { customerId: string })[]).filter(item => item.customerId === "alice")).toHaveLength(1);
    await page.reload(); await page.locator("#abbonamento > summary").click();
    await expect(panel.getByText("Attivo", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Recedere dal contratto qui" }).click();
    await expect(panel.getByLabel("Nome e cognome")).toHaveValue(/.+/);
    await panel.getByRole("button", { name: "Indietro", exact: true }).click();
    const notices = `${base}/stores/roma/customer-withdrawals/admin`;
    expect(await (await operator.request.get(notices)).json()).toEqual([]);
    const endpoint = `${base}/stores/roma/customer-membership/${membership.id}/withdraw`;
    const command = { expectedActorId: "alice", name: "Alice", channel: "profile", confirm: true };
    for (const data of [{ ...command, confirm: false }, { ...command, customerId: "alice" }, { ...command, channel: null }]) {
      expect((await page.request.post(endpoint, { headers: { origin }, data })).status()).toBe(400);
    }
    await panel.getByRole("button", { name: "Recedere dal contratto qui" }).click();
    const download = page.waitForEvent("download");
    await panel.getByRole("button", { name: "Conferma recesso" }).click();
    await expect(panel.getByText("Dichiarazione di recesso ricevuta", { exact: true })).toBeVisible();
    const file = await download;
    expect(file.suggestedFilename()).toBe("ricevuta-recesso.txt");
    const receipt = await (await file.createReadStream()).toArray();
    const content = Buffer.concat(receipt).toString("utf8");
    expect(content).toContain(membership.id);
    expect(content).toContain("dichiaro di recedere");
    expect(await (await operator.request.get(notices)).json()).toEqual([expect.objectContaining({ text: content, customerId: "alice" })]);
    expect((await page.request.get(notices)).status()).toBe(403);
    await page.reload(); await page.locator("#abbonamento > summary").click();
    await expect(panel.getByRole("link", { name: "Scarica ricevuta di recesso" })).toBeVisible();
    await expect(panel.getByText("Attivo", { exact: true })).toBeVisible();
    page.once("dialog", dialog => { void dialog.accept(); });
    await panel.getByRole("button", { name: "Disdici rinnovo", exact: true }).click();
    await expect(panel.getByText("Il rinnovo è disattivato.", { exact: true })).toBeVisible();
    expect((await quote()).subtotalCents).toBe(640);
    const refunded = await operator.request.post(`${base}/stores/roma/customer-memberships/${membership.id}/refund`, { headers: { origin }, data: { requestId: "membership-browser-refund" } });
    expect(refunded.ok()).toBe(true); expect(await refunded.json()).toMatchObject({ status: "refunded" });
    await page.reload(); await page.locator("#abbonamento > summary").click();
    await expect(panel.getByText("Rimborsato", { exact: true })).toBeVisible();
    expect((await quote()).subtotalCents).toBe(800);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: "test-results/checkout-profile/membership-profile-390.png", fullPage: true });
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "bob", url: origin }]);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(panel.getByText("Account cambiato. Ricarica il profilo.")).toBeVisible();
    await expect(panel.getByText("Rimborsato", { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally { await operator.close(); }
});
