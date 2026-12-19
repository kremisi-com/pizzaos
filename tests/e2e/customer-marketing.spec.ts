import { expect, test } from "@playwright/test";
import type { CustomerAccountProfile, CustomerCampaign, CustomerClassificationWorkspace, CustomerMarketingAutomationConfiguration, CustomerPlan, IndividualCart, PromotionConfiguration } from "@pizzaos/domain";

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
    const birthResponse = await customer.request.patch(endpoint("/customer-profile"), { headers: { origin }, data: { birthDate: { expected: profile.birthDate, value: "28/02" }, birthdayStores: { expected: profile.birthdayStores ?? [], value: ["roma"] } } });
    expect(birthResponse.ok(), `${birthResponse.status()} ${await birthResponse.text()}`).toBe(true);
    const preferencesResponse = await customer.request.patch(endpoint("/stores/roma/customer-communications"), { headers: { origin }, data: { email: { expected: false, value: true } } });
    expect(preferencesResponse.ok(), `${preferencesResponse.status()} ${await preferencesResponse.text()}`).toBe(true);
    const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [{ productId: "pizza", quantity: 1, notes: "", optionIds: [] }] };
    const quote = await customer.request.post(endpoint("/quote"), { headers: { origin }, data: { cart } });
    expect(quote.ok(), await quote.text()).toBe(true);
    const order = await customer.request.post(endpoint("/checkouts"), { headers: { origin }, data: {
      cart, fingerprint: (await quote.json()).fingerprint, method: "cash", phone: "3331111111", idempotencyKey: "customer-marketing-browser"
    } });
    expect(order.ok(), await order.text()).toBe(true);

    await page.goto(`${origin}/operazioni/marketing`);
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

    // The automatic benefit can use a hidden template without publishing it.
    await page.getByRole("button", { name: "Modifica PROFILO10", exact: true }).click();
    await page.getByLabel("Visibile nel profilo dei clienti", { exact: true }).uncheck();
    await page.getByRole("button", { name: "Salva coupon", exact: true }).click();
    await expect.poll(async () => {
      const current = await (await page.request.get(endpoint("/stores/roma/promotions"))).json() as PromotionConfiguration;
      return current.coupons.find(value => value.id === coupon!.id)?.public;
    }).toBe(false);
    await page.getByLabel("Titolo recupero inattività", { exact: true }).fill("Ti aspettiamo di nuovo");
    await page.getByLabel("Titolo recupero inattività", { exact: true }).blur();
    await page.getByLabel("Messaggio recupero inattività", { exact: true }).fill("Un vantaggio personale per il tuo prossimo ordine.");
    await page.getByLabel("Messaggio recupero inattività", { exact: true }).blur();
    await page.getByLabel("Coupon recupero inattività", { exact: true }).selectOption(coupon!.id);
    await page.getByLabel("Giorni di inattività", { exact: true }).selectOption("60");
    await page.getByLabel("Durata coupon inattività (giorni)", { exact: true }).fill("21");
    await page.getByLabel("Durata coupon inattività (giorni)", { exact: true }).blur();
    await page.getByLabel("Orario recupero inattività", { exact: true }).fill("11:45");
    await page.getByLabel("Orario recupero inattività", { exact: true }).blur();
    await page.getByLabel("Sconto automatico cliente inattivo attivo", { exact: true }).check();
    await page.getByLabel("Coupon dopo ordine", { exact: true }).selectOption(coupon!.id);
    await page.getByLabel("Durata coupon dopo ordine (giorni)", { exact: true }).fill("7");
    await page.getByLabel("Durata coupon dopo ordine (giorni)", { exact: true }).blur();
    await page.getByLabel("Orario richiesta recensione", { exact: true }).fill("12:15");
    await page.getByLabel("Orario richiesta recensione", { exact: true }).blur();
    await page.getByLabel("Orario messaggio compleanno", { exact: true }).fill("09:30");
    await page.getByLabel("Orario messaggio compleanno", { exact: true }).blur();
    await page.getByLabel("Promozione automatica dopo ordine attiva", { exact: true }).check();
    const automations = () => page.request.get(endpoint("/stores/roma/marketing-automations"))
      .then(response => response.json() as Promise<CustomerMarketingAutomationConfiguration>);
    await expect.poll(automations).toMatchObject({
      inactivityEnabled: true, inactivityDays: 60, inactivityCouponId: coupon!.id,
      inactivityValidityDays: 21, inactivitySendTime: "11:45",
      reviewCouponEnabled: true, reviewCouponId: coupon!.id, reviewValidityDays: 7,
      reviewSendTime: "12:15", birthdaySendTime: "09:30"
    });
    await page.reload();
    await expect(page.getByLabel("Sconto automatico cliente inattivo attivo", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Promozione automatica dopo ordine attiva", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Coupon recupero inattività", { exact: true })).toHaveValue(coupon!.id);
    await expect(page.getByLabel("Orario richiesta recensione", { exact: true })).toHaveValue("12:15");
    // These controls are independent from the existing review-request switch.
    await expect(page.getByLabel("Richiesta recensione attiva", { exact: true })).not.toBeChecked();
    await page.getByLabel("Sconto automatico cliente inattivo attivo", { exact: true }).uncheck();
    await page.getByLabel("Promozione automatica dopo ordine attiva", { exact: true }).uncheck();
    await expect.poll(automations).toMatchObject({ inactivityEnabled: false, reviewCouponEnabled: false });

    await page.getByRole("link", { name: "Clienti", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Clienti della sede", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Nuovo tag", exact: true }).click();
    await page.getByLabel("Nome tag", { exact: true }).fill("Clienti abituali");
    await page.getByRole("button", { name: "Salva tag", exact: true }).click();
    const classification = () => page.request.get(endpoint("/stores/roma/customer-classification"))
      .then(response => response.json() as Promise<CustomerClassificationWorkspace>);
    await expect.poll(async () => (await classification()).tags[0]?.name).toBe("Clienti abituali");
    await page.getByRole("button", { name: "Chiudi", exact: true }).click();
    await page.getByLabel("Cerca cliente", { exact: true }).fill("alice@example.test");
    await page.getByRole("button", { name: "Gestisci Alice", exact: true }).click();
    await page.getByLabel("Blacklist · richiedi pagamento online", { exact: true }).check();
    await page.getByLabel("Goldenlist · consenti prodotti riservati", { exact: true }).check();
    await page.getByLabel("Clienti abituali", { exact: true }).check();
    await expect.poll(async () => {
      const state = await classification();
      return state.customers.alice;
    }).toMatchObject({ blacklist: true, goldenlist: true, tagIds: [expect.any(String)] });
    await page.getByLabel("Compleanno (GG/MM)", { exact: true }).fill("01/03");
    await page.getByRole("button", { name: "Conferma correzione", exact: true }).click();
    await expect.poll(async () => ((await (await customer.request.get(endpoint("/customer-profile"))).json()) as CustomerAccountProfile).birthDate).toBe("01/03");
    await page.getByLabel("Coupon da assegnare al cliente", { exact: true }).selectOption(coupon!.id);
    await page.getByRole("button", { name: "Assegna coupon", exact: true }).click();
    await expect.poll(async () => {
      const coupons = await (await customer.request.get(endpoint("/stores/roma/customer-coupons"))).json() as { personal: boolean }[];
      return coupons.some(value => value.personal);
    }).toBe(true);

    await page.getByRole("link", { name: "Marketing", exact: true }).click();
    await page.getByRole("button", { name: "Nuova campagna", exact: true }).click();
    await page.getByLabel("Titolo campagna", { exact: true }).fill("Campagna del browser");
    await page.getByLabel("Messaggio", { exact: true }).fill("Messaggio configurato nel test browser.");
    await page.getByLabel("Titolo campagna", { exact: true }).focus();
    await page.getByLabel("Destinatari", { exact: true }).selectOption("selected");
    await page.getByLabel("Filtra destinatari", { exact: true }).selectOption({ label: "Clienti abituali" });
    await page.getByRole("button", { name: "Seleziona i risultati", exact: true }).click();
    await expect(page.getByRole("button", { name: "Anteprima destinatari", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Anteprima destinatari", exact: true }).click();
    await expect(page.getByRole("table").filter({ has: page.getByText("Destinatari e canali", { exact: true }) })).toBeVisible();
    await page.getByRole("button", { name: "Conferma invio", exact: true }).click();
    await expect.poll(async () => {
      const campaigns = await (await page.request.get(endpoint("/stores/roma/campaigns"))).json() as CustomerCampaign[];
      return campaigns.find(value => value.title === "Campagna del browser");
    }).toMatchObject({ status: "completed", customerIds: ["alice"] });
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
