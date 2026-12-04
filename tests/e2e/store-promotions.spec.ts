import { expect, test } from "../menu-ordering/fixture";
import { writeFile } from "node:fs/promises";
import type { IndividualCart, IndividualQuote, PublicStorePromotion, StorePromotion, StorePromotionCollection } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:4061";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:4062";
const offersPath = "/api/pilot/v1/pilot/stores/roma/offers";

test("l’operatore pubblica una promozione, il cliente la configura e conserva l’offerta dopo sospensione", async ({ browser }, testInfo) => {
  const operator = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const customer = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await customer.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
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
    await expect(admin.getByRole("row").filter({ hasText: "Il bosco conviene" }).getByRole("button", { name: /^Modifica/ })).toBeVisible();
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
    await client.getByRole("dialog").getByRole("button", { name: "Aggiungi", exact: true }).click();
    await client.goto(`${clientOrigin}/ordina/carrello`);
    await expect(client.getByText("Il bosco conviene", { exact: true })).toBeVisible();
    await client.screenshot({ path: testInfo.outputPath("client-promotion-cart-mobile.png"), fullPage: true });
    const selected = await client.evaluate(() => JSON.parse(localStorage.getItem("pizzaos.individual-cart.v1") ?? "null") as { cart: IndividualCart } | null);
    expect(selected?.cart.lines[0].promotionActivationId).toBeTruthy();
    const suspension = await operator.request.post(`${adminOrigin}${offersPath}/${promotion.id}/suspend`, { headers: { origin: adminOrigin }, data: { revision: promotion.revision } });
    expect(suspension.ok(), await suspension.text()).toBe(true);
    const quote = await customer.request.post(`${clientOrigin}/api/pilot/v1/pilot/quote`, { headers: { origin: clientOrigin }, data: { cart: { ...selected!.cart, slotId: "evening" } } });
    expect(quote.ok(), await quote.text()).toBe(true); expect((await quote.json() as IndividualQuote).subtotalCents).toBe(600);
    await client.reload(); await expect(client.getByText("Il bosco conviene", { exact: true })).toBeVisible();
  } catch (error) {
    await admin.screenshot({ path: testInfo.outputPath("admin-failure.png"), fullPage: true }).catch(() => {});
    await client.screenshot({ path: testInfo.outputPath("client-failure.png"), fullPage: true }).catch(() => {});
    await testInfo.attach("admin-visible-state", { body: await admin.locator("body").ariaSnapshot().catch(() => "Page unavailable"), contentType: "text/plain" });
    throw error;
  } finally {
    const runtimeEvidence = testInfo.outputPath("runtime-browser-evidence.txt");
    await writeFile(runtimeEvidence, runtime.join("\n") || "Nessun errore runtime o richiesta fallita osservato.");
    await testInfo.attach("runtime-browser-evidence", { path: runtimeEvidence, contentType: "text/plain" });
    await Promise.allSettled([operator.close(), customer.close()]);
  }
});
