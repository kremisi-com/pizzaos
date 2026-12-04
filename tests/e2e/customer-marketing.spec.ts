import { expect, test } from "@playwright/test";
import type { CustomerAccountProfile, CustomerCampaign, CustomerPlan, PromotionConfiguration } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:4052";
const endpoint = (path: string) => `${origin}/api/pilot/v1/pilot${path}`;

test("marketing operativo: clienti, coupon, campagne, compleanno e pubblicazione piano", async ({ browser }, testInfo) => {
  const operator = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const customer = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
  await customer.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  const page = await operator.newPage();
  page.setDefaultTimeout(20_000);
  page.on("dialog", dialog => { void dialog.accept(); });
  try {
    const profileResponse = await customer.request.get(endpoint("/customer-profile"));
    expect(profileResponse.ok()).toBe(true);
    const profile = await profileResponse.json() as CustomerAccountProfile;
    const birthResponse = await customer.request.patch(endpoint("/customer-profile"), { headers: { origin }, data: { birthDate: { expected: profile.birthDate, value: "1990-02-28" }, confirmBirthDate: true } });
    expect(birthResponse.ok(), `${birthResponse.status()} ${await birthResponse.text()}`).toBe(true);
    const preferencesResponse = await customer.request.patch(endpoint("/stores/roma/customer-communications"), { headers: { origin }, data: { email: { expected: false, value: true } } });
    expect(preferencesResponse.ok(), `${preferencesResponse.status()} ${await preferencesResponse.text()}`).toBe(true);

    await page.goto(`${origin}/operazioni/marketing`);
    await expect(page.getByRole("heading", { name: "Clienti della sede", exact: true })).toBeVisible();
    const reviews = page.getByRole("region", { name: "Richiesta recensione Google", exact: true });
    await expect(reviews.getByRole("heading", { name: "Richiesta recensione Google", exact: true })).toBeVisible();
    await expect(page.getByLabel("Richiesta recensione attiva", { exact: true })).not.toBeChecked();
    await expect(page.getByLabel("Richiesta recensione attiva", { exact: true })).toBeDisabled();
    await page.getByLabel("Link Google per la recensione", { exact: true }).fill("https://g.page/r/browser-review/review");
    await page.getByLabel("Link Google per la recensione", { exact: true }).blur();
    await expect.poll(async () => (await (await page.request.get(endpoint("/stores/roma/review-request"))).json() as { googleReviewUrl: string | null }).googleReviewUrl).toBe("https://g.page/r/browser-review/review");
    await page.getByLabel("Richiesta recensione attiva", { exact: true }).check();
    await expect.poll(async () => (await (await page.request.get(endpoint("/stores/roma/review-request"))).json() as { enabled: boolean }).enabled).toBe(true);
    await reviews.screenshot({ path: testInfo.outputPath("richiesta-recensione-google.png") });
    await page.reload();
    await expect(page.getByLabel("Richiesta recensione attiva", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Link Google per la recensione", { exact: true })).toHaveValue("https://g.page/r/browser-review/review");
    await page.getByLabel("Richiesta recensione attiva", { exact: true }).uncheck();
    await expect.poll(async () => (await (await page.request.get(endpoint("/stores/roma/review-request"))).json() as { enabled: boolean }).enabled).toBe(false);
    await page.getByRole("button", { name: "Nuovo coupon", exact: true }).click();
    await page.getByLabel("Codice coupon", { exact: true }).fill("PROFILO10");
    await page.getByLabel("Valore coupon", { exact: true }).fill("10");
    await page.getByLabel("Visibile nel profilo dei clienti", { exact: true }).check();
    await page.getByRole("button", { name: "Salva coupon", exact: true }).click();
    await expect(page.getByRole("button", { name: "Modifica PROFILO10", exact: true })).toBeVisible();
    const configuration = await (await page.request.get(endpoint("/stores/roma/promotions"))).json() as PromotionConfiguration;
    const coupon = configuration.coupons.find(value => value.code === "PROFILO10");
    expect(coupon?.public).toBe(true);

    await page.getByRole("button", { name: "Gestisci Alice", exact: true }).click();
    await page.getByLabel("Data di nascita del cliente", { exact: true }).fill("1990-03-01");
    await page.getByRole("button", { name: "Conferma correzione", exact: true }).click();
    await expect.poll(async () => ((await (await customer.request.get(endpoint("/customer-profile"))).json()) as CustomerAccountProfile).birthDate).toBe("1990-03-01");
    await page.getByLabel("Coupon da assegnare al cliente", { exact: true }).selectOption(coupon!.id);
    await page.getByRole("button", { name: "Assegna coupon", exact: true }).click();
    await expect.poll(async () => {
      const coupons = await (await customer.request.get(endpoint("/stores/roma/customer-coupons"))).json() as { personal: boolean }[];
      return coupons.some(value => value.personal);
    }).toBe(true);

    await page.getByRole("button", { name: "Nuova campagna", exact: true }).click();
    await page.getByLabel("Titolo campagna", { exact: true }).fill("Campagna del browser");
    await page.getByLabel("Messaggio", { exact: true }).fill("Messaggio configurato nel test browser.");
    await page.getByLabel("Titolo campagna", { exact: true }).focus();
    await expect(page.getByRole("button", { name: "Anteprima destinatari", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Anteprima destinatari", exact: true }).click();
    await expect(page.getByRole("table").filter({ has: page.getByText("Destinatari e canali", { exact: true }) })).toBeVisible();
    await page.getByRole("button", { name: "Conferma invio", exact: true }).click();
    await expect.poll(async () => {
      const campaigns = await (await page.request.get(endpoint("/stores/roma/campaigns"))).json() as CustomerCampaign[];
      return campaigns.find(value => value.title === "Campagna del browser")?.status;
    }).toBe("completed");
    await page.getByRole("button", { name: "Verifica consegne", exact: true }).click();
    await expect(page.getByRole("cell", { name: "Inviato", exact: true })).toBeVisible();

    await page.getByLabel("Titolo compleanno", { exact: true }).fill("Compleanno configurato");
    await page.getByLabel("Messaggio compleanno", { exact: true }).fill("Il messaggio del compleanno.");
    await page.getByLabel("Coupon compleanno", { exact: true }).selectOption(coupon!.id);
    await page.getByLabel("Campagna di compleanno attiva", { exact: true }).check();
    await expect.poll(async () => (await (await page.request.get(endpoint("/stores/roma/birthday-campaign"))).json() as { enabled: boolean }).enabled).toBe(true);

    await page.getByRole("button", { name: "Nuovo piano", exact: true }).click();
    await page.getByLabel("Nome piano", { exact: true }).fill("Card del browser");
    await page.getByLabel("Prezzo piano (€)", { exact: true }).fill("15");
    await page.getByLabel("Durata in mesi", { exact: true }).fill("1");
    await page.getByLabel("Sconto piano (%)", { exact: true }).fill("10");
    await page.getByLabel("Nome piano", { exact: true }).focus();
    await expect(page.getByRole("button", { name: "Pubblica piano", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Pubblica piano", exact: true }).click();
    await expect.poll(async () => {
      const plans = await (await customer.request.get(endpoint("/stores/roma/customer-plans"))).json() as CustomerPlan[];
      return plans.some(value => value.name === "Card del browser" && value.published);
    }).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("marketing-completo.png"), fullPage: true });
  } finally { await operator.close(); await customer.close(); }
});
