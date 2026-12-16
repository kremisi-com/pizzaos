import { expect, test, type Page } from "@playwright/test";
import type { IndividualStore } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3101";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3102";
const storeApi = "/api/pilot/v1/pilot/stores/roma";
test.use({ actionTimeout: 15_000 });

async function scheduledSlot(page: Page, store: IndividualStore, slot: IndividualStore["slots"][number]) {
  const timeZone = slot.timeZone ?? store.timeZone ?? "Europe/Rome";
  const day = new Intl.DateTimeFormat("it-IT", { timeZone, day: "numeric", month: "long" }).format(new Date(slot.startsAt));
  const time = new Intl.DateTimeFormat("it-IT", { timeZone, hour: "2-digit", minute: "2-digit" });
  const window = `${time.format(new Date(slot.startsAt))}${slot.endsAt ? `–${time.format(new Date(slot.endsAt))}` : ""}`;
  await page.getByRole("combobox", { name: "Quando?", exact: true }).selectOption({ label: "Scegli orario" });
  await page.getByRole("button", { name: "Cambia data", exact: true }).click();
  const calendar = page.getByRole("dialog", { name: "Cambia data", exact: true });
  await calendar.getByRole("button", { name: new RegExp(`(?:^|\\s)${day}$`) }).click();
  await expect(calendar).toHaveCount(0);
  return page.getByRole("radiogroup", { name: "Fasce orarie", exact: true })
    .getByRole("radio", { name: new RegExp(`^${window}(?:\\s*Al completo)?$`) });
}

test("la settimana tipo del Profilo governa entrambi i checkout", async ({ browser, page, context }, testInfo) => {
  const admin = await browser.newContext({ viewport: { width: 1536, height: 1000 } });
  try {
    await admin.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
    const operations = await admin.newPage();
    await operations.goto(`${adminOrigin}/operazioni`);
    await operations.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Profilo", exact: true }).click();
    const calendar = operations.getByRole("group", { name: "Orari di servizio" });
    await expect(calendar.locator('input[type="time"]')).toHaveCount(0);
    await calendar.getByLabel("Durata fascia manuale").fill("15");
    await calendar.getByLabel("Tempo massimo dalla sfornata").fill("30");
    await calendar.getByRole("button", { name: /Aggiungi forno/ }).click();
    await calendar.getByLabel("Pizze per infornata").fill("1");
    await calendar.getByLabel("Durata infornata").fill("15");
    for (const [service, start] of [["Cucina","10:00"],["Ritiro","11:00"],["Consegna","12:00"]] as const) {
      await calendar.getByLabel(`Aggiungi orario ${service} Lunedì`).click();
      await calendar.getByLabel(`Lunedì ${service} 1 dalle`).fill(start);
      await calendar.getByLabel(`Lunedì ${service} 1 alle`).fill("14:00");
    }
    const saved = operations.waitForResponse(response => {
      if (!response.url().endsWith(`${storeApi}/profile`) || response.request().method() !== "PUT") return false;
      const submitted = response.request().postDataJSON() as IndividualStore;
      return submitted.orderSchedule?.services?.week.every(day => day.delivery[0]?.from === 720) === true;
    });
    await calendar.getByRole("button", { name: "Applica a tutta la settimana" }).first().click();
    await expect(calendar.getByLabel("Domenica Ritiro 1 dalle")).toHaveValue("11:00");
    expect((await saved).ok()).toBe(true);
    const screenshot = testInfo.outputPath("settimana-tipo.png");
    await calendar.screenshot({ path: screenshot });
    await testInfo.attach("Settimana tipo", { path: screenshot, contentType: "image/png" });

    const catalog = await page.request.get(`${clientOrigin}${storeApi}`);
    expect(catalog.ok()).toBe(true);
    const store = await catalog.json() as IndividualStore;
    const exclusive = store.slots.find(slot => slot.service === "pickup" && Date.parse(slot.startsAt) > Date.now() + 3_600_000);
    const other = store.slots.find(slot => slot.service === "pickup" && Date.parse(slot.startsAt) > Date.parse(exclusive?.startsAt ?? ""));
    expect(exclusive).toBeDefined();
    expect(other).toBeDefined();

    await page.goto(`${clientOrigin}/ordina`);
    await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
    await page.getByRole("button", { name: /Aggiungi al carrello$/ }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    await (await scheduledSlot(page, store, exclusive!)).check();
    await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
    await expect(page.getByText(/^Orario:/)).toHaveCount(0);
    await expect(page.getByText(/3331234567/)).toBeVisible();
    await page.getByRole("button", { name: "Conferma e invia ordine" }).click();
    await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
    await page.getByRole("button", { name: /Aggiungi al carrello$/ }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const fullIndividualSlot = await scheduledSlot(page, store, exclusive!);
    await expect(fullIndividualSlot).toBeDisabled();
    await expect(fullIndividualSlot).toHaveAccessibleName(/Al completo$/);
    await page.getByRole("combobox", { name: "Quando?", exact: true }).selectOption({ label: "Appena possibile" });
    await page.getByRole("link", { name: "← Carrello", exact: true }).click();
    await page.getByRole("button", { name: "Svuota carrello", exact: true }).click();
    await page.getByRole("link", { name: "Sfoglia il menu →", exact: true }).click();
    await page.getByRole("link", { name: "Ordine di gruppo", exact: true }).click();
    await expect(page.getByLabel("Link invito", { exact: true })).toHaveValue(/#invito=/);
    await page.getByRole("link", { name: "Sfoglia il menu →", exact: true }).click();
    await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
    await page.getByRole("button", { name: /Aggiungi al carrello$/ }).click();
    await page.getByRole("link", { name: /^Carrello/ }).click();
    await page.getByRole("link", { name: /Vai al checkout/ }).click();
    const fullGroupSlot = await scheduledSlot(page, store, exclusive!);
    await expect(fullGroupSlot).toBeDisabled();
    await expect(fullGroupSlot).toHaveAccessibleName(/Al completo$/);
    await (await scheduledSlot(page, store, other!)).check();
    await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
    await expect(page.getByText(/^Orario:/)).toHaveCount(0);
    await expect(page.getByText(/3331234567/)).toBeVisible();
    await page.getByRole("button", { name: "Conferma e invia ordine" }).click();
    await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Segui l'ordine", exact: true })).toBeVisible();
  } finally {
    await admin.close();
  }
});

test("il Profilo conserva la bozza se una modifica arriva fra rilettura e salvataggio", async ({ browser }) => {
  const operator = await browser.newContext();
  try {
    await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
    const page = await operator.newPage();
    await page.goto(`${adminOrigin}/operazioni/profilo`);
    const name = page.getByLabel("Nome sede", { exact: true });
    await expect(name).toBeVisible();
    const originalName = await name.inputValue();
    await name.fill("Bozza concorrente");
    let injectChange = true;
    await page.route(`**${storeApi}`, async route => {
      if (route.request().method() !== "GET" || !injectChange) { await route.continue(); return; }
      injectChange = false;
      const response = await route.fetch();
      const current = await response.json() as IndividualStore;
      const remote = await operator.request.put(`${adminOrigin}${storeApi}/profile`, {
        headers: { origin: adminOrigin }, data: { ...current, products:undefined, ingredients:undefined, menu:undefined, slots:[], contactPhone: "0612345678" }
      });
      expect(remote.ok()).toBe(true);
      await route.fulfill({ response });
    });
    const rejected = page.waitForResponse(response => response.url().endsWith(`${storeApi}/profile`) && response.request().method() === "PUT");
    await name.blur();
    expect((await rejected).status()).toBe(409);
    await expect(page.getByText("La configurazione è cambiata. Ricarica la sede e ripeti la modifica.", { exact: true })).toBeVisible();
    await expect(name).toHaveValue("Bozza concorrente");
    const canonical = await operator.request.get(`${adminOrigin}${storeApi}`);
    expect(await canonical.json()).toMatchObject({ name: originalName, contactPhone: "0612345678" });
    await page.unroute(`**${storeApi}`);
    page.once("dialog", async dialog => { expect(dialog.type()).toBe("beforeunload"); await dialog.accept(); });
    await page.reload();
    await name.fill("Nome dopo rilettura");
    const saved = page.waitForResponse(response => response.url().endsWith(`${storeApi}/profile`) && response.request().method() === "PUT");
    await name.blur();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
    expect(await (await operator.request.get(`${adminOrigin}${storeApi}`)).json()).toMatchObject({ name: "Nome dopo rilettura", contactPhone: "0612345678" });
  } finally {
    await operator.close();
  }
});
