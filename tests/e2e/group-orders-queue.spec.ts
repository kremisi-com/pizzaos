import { expect, test, type APIRequestContext } from "@playwright/test";
import type { GroupSnapshot, IndividualCheckoutResult } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3852";
const base = `${origin}/api/pilot/v1/pilot`;
const lines = [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Ben cotta" }];
const fulfillment = { mode: "pickup", slotId: "evening", notes: "" };
async function post(api: APIRequestContext, path: string, data: unknown) {
  const response = await api.post(`${base}/${path}`, { headers: { origin }, data });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

test("tabella mista e dettaglio laterale mantengono il gruppo selezionato dopo la conferma", async ({ browser }, testInfo) => {
  const alice = await browser.newContext();
  const bob = await browser.newContext();
  const operator = await browser.newContext({ viewport: { width: 1580, height: 980 } });
  try {
    for (const [context, identity] of [[alice, "alice"], [bob, "bob"], [operator, "operator"]] as const) {
      await context.addCookies([{ name: "pizzaos-e2e-actor", value: identity, url: origin }]);
    }
    const cart = { storeId: "roma", ...fulfillment, lines };
    const quoted = await post(bob.request, "quote", { cart });
    const individual = await post(bob.request, "checkouts", { cart, fingerprint: quoted.fingerprint, phone: "3331234567", method: "cash", idempotencyKey: "queue-single" }) as IndividualCheckoutResult;
    await alice.request.get(`${base}/groups/context?storeId=roma`);
    const group = await post(alice.request, "groups", { storeId: "roma", lines, idempotencyKey: "queue-group" }) as GroupSnapshot;
    await bob.request.get(`${base}/groups/context?storeId=roma`);
    await post(bob.request, `groups/${group.id}/join`, { inviteToken: group.inviteToken, lines, idempotencyKey: "queue-join" });
    const current = await (await alice.request.get(`${base}/groups/${group.id}`)).json() as GroupSnapshot;
    await post(alice.request, `groups/${group.id}/pay-share`, { revision: current.revision, idempotencyKey: "queue-share" });
    const page = await operator.newPage();
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(`${origin}/operazioni`);
    const openGroups = page.getByRole("group", { name: "Gruppi aperti", exact: true });
    await expect(openGroups.getByText("1", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Ordine di gruppo", exact: true })).toHaveCount(0);
    const liveCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Ordini Live", exact: true }) });
    const attentionCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Richiede attenzione", exact: true }) });
    const quickCard = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Azioni rapide", exact: true }) });
    await expect.poll(() => page.getByRole("main").locator("img").evaluateAll(images => images.every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0))).toBe(true);
    await expect(page.getByText("Caricamento statistiche…", { exact: true })).toHaveCount(0);
    const firstRow = await Promise.all([liveCard.boundingBox(), attentionCard.boundingBox(), quickCard.boundingBox()]);
    expect(firstRow.every(box => box && Math.abs(box.height - firstRow[2]!.height) < 1 && Math.abs(box.y - firstRow[2]!.y) < 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("dashboard-desktop.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await openGroups.scrollIntoViewIfNeeded();
    await expect(openGroups).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("dashboard-mobile.png"), fullPage: true });
    await page.setViewportSize({ width: 1580, height: 980 });
    await page.getByRole("button", { name: "Apri coda ordini", exact: true }).click();
    const table = page.getByRole("table");
    const groupButton = table.getByRole("button", { name: `Apri ordine di gruppo ${group.id} di Alice`, exact: true });
    const individualButton = table.getByRole("button", { name: `Apri ordine ${individual.order.id} di Bob`, exact: true });
    await expect(groupButton).toBeVisible();
    await expect(individualButton).toBeVisible();
    await expect(table.getByRole("row")).toHaveCount(3);
    await expect(page.getByRole("region", { name: "Ordini di gruppo ancora in corso" })).toHaveCount(0);
    await individualButton.click();
    await expect(page.getByRole("region", { name: "Dashboard ordini", exact: true }).getByRole("complementary").getByRole("button", { name: "Accetta ordine", exact: true })).toBeVisible();
    await groupButton.focus();
    await page.keyboard.press("Enter");
    const detail = page.getByRole("region", { name: "Dashboard ordini", exact: true }).getByRole("complementary");
    await expect(groupButton).toHaveAttribute("aria-pressed", "true");
    await expect(detail.getByRole("heading", { name: "Ordine di gruppo", exact: true })).toBeVisible();
    await expect(detail.getByRole("button", { name: /Accetta ordine|Inizia preparazione/ })).toHaveCount(0);
    await detail.locator("summary").filter({ hasText: "Alice" }).click();
    await expect(detail.locator("details").filter({ hasText: "Alice" }).getByText("Ben cotta", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("group-queue-desktop.png"), fullPage: true });
    const tableBox = await table.boundingBox();
    const detailBox = await detail.boundingBox();
    expect(tableBox && detailBox && detailBox.x > tableBox.x + tableBox.width).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await detail.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath("group-queue-mobile.png"), fullPage: true });
    const mobileTable = await table.boundingBox();
    const mobileDetail = await detail.boundingBox();
    expect(mobileTable && mobileDetail && mobileDetail.y > mobileTable.y).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.setViewportSize({ width: 1580, height: 980 });
    const latest = await (await alice.request.get(`${base}/groups/${group.id}`)).json() as GroupSnapshot;
    const finalQuote = await post(alice.request, `groups/${group.id}/quote`, { revision: latest.revision, fulfillment });
    const submitted = await post(alice.request, `groups/${group.id}/checkout`, { revision: finalQuote.revision, fingerprint: finalQuote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "queue-submit" }) as IndividualCheckoutResult;
    await page.getByRole("button", { name: "Aggiorna ordini", exact: true }).click();
    const canonicalButton = table.getByRole("button", { name: `Apri ordine ${submitted.order.id} di Alice`, exact: true });
    await expect(canonicalButton).toBeVisible();
    await expect(canonicalButton).toHaveAttribute("aria-pressed", "true");
    await expect(groupButton).toHaveCount(0);
    await expect(table.getByRole("row")).toHaveCount(3);
    await expect(detail.getByRole("button", { name: "Accetta ordine", exact: true })).toBeVisible();
    await expect(detail.getByRole("region", { name: "Pagamenti e rimborsi del gruppo" })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await Promise.all([alice.close(), bob.close(), operator.close()]); }
});
