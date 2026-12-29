import { expect, test } from "@playwright/test";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3921";
const base = `${origin}/api/pilot/v1/pilot`;

test("telefono dopo accesso, checkout senza campo e modifica dal profilo", async ({ page, context, browser }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  await page.goto(`${origin}/ordina`);
  await page.evaluate(() => localStorage.setItem("pizzaos.individual-cart.v1", JSON.stringify({ version: 1, updatedAt: new Date().toISOString(),
    cart: { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] }
  })));
  await page.goto(`${origin}/ordina/checkout`);
  await page.getByRole("button", { name: "Conferma gli aggiornamenti", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Telefono per l'ordine", exact: true }).click();
  await expect(page).toHaveURL(/\/accesso\/telefono/);
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill("+393331234567");
  await page.getByRole("button", { name: "Salva telefono", exact: true }).click();
  await expect(page).toHaveURL(/\/ordina\/checkout\?sede=roma$/);
  await expect(page.getByText(/3331234567/)).toBeVisible();
  const promotions = page.getByRole("region", { name: "Coupon e fedeltà", exact: true });
  await expect(promotions.getByLabel("Codici coupon")).toBeVisible();
  await expect(promotions.getByText("Saldo punti", { exact: true })).toHaveCount(0);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await promotions.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect((await promotions.boundingBox())!.height).toBeLessThan(260);
    await page.screenshot({ path: `test-results/checkout-profile/checkout-${width}.png`, fullPage: true });
  }
  await promotions.getByRole("link", { name: "Saldo e dettagli nel profilo" }).click();
  await expect(page).toHaveURL(/\/ordina\/profilo\?sede=roma/);
  await expect(page.getByRole("region", { name: "Coupon e fedeltà" }).getByText("Saldo punti", { exact: true })).toBeVisible();
  const profilePhone = page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true });
  await expect(profilePhone).toBeEnabled();
  await profilePhone.fill("3331234567");
  await profilePhone.blur();
  await page.getByRole("button", { name: "Conferma nuovi dati", exact: true }).click();
  await expect(page.getByText("Modifiche salvate.", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/checkout-profile/profile-390.png", fullPage: true });
  await page.goto(`${origin}/ordina/checkout`);
  await expect(page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveCount(0);
  await expect(page.getByText(/3331234567/)).toBeVisible();
  await page.goto(`${origin}/accesso/telefono?ritorno=%2Fordina%2Fcheckout`);
  await expect(page).toHaveURL(/\/ordina\/checkout$/);
  await expect(page.getByRole("region", { name: "Riepilogo da confermare", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Conferma e invia ordine", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ordine inviato", exact: true })).toBeVisible();
  expect(await (await page.request.get(`${base}/customer-contact`)).json()).toEqual({ phone: "3331234567" });
  const anotherBrowser = await browser.newContext();
  try {
    await anotherBrowser.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
    const anotherPage = await anotherBrowser.newPage();
    await anotherPage.goto(`${origin}/ordina/profilo`);
    await expect(anotherPage.getByRole("textbox", { name: "Telefono per l'ordine", exact: true })).toHaveValue("3331234567");
  } finally { await anotherBrowser.close(); }
});

test("profilo mobile completo: nascita, dati fiscali, preferenze e coupon persistenti", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "bob", url: origin }]);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina/profilo?sede=roma`);
  await expect(page.getByRole("heading", { name: "Profilo", exact: true })).toBeVisible();
  const name = page.getByRole("textbox", { name: "Nome", exact: true });
  await name.fill("Bob aggiornato"); await name.blur();
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill("3337654321");
  await page.getByRole("button", { name: "Conferma nuovi dati", exact: true }).click();
  await page.locator("#fatturazione > summary").click();
  for (const [label, value] of [["Nome e cognome", "Bob aggiornato"], ["Codice fiscale", "RSSLCU80A01H501A"], ["Indirizzo", "Via Roma 1"], ["CAP", "00100"], ["Comune", "Roma"], ["Provincia", "RM"]]) {
    const input = page.getByRole("textbox", { name: label, exact: true }); await input.fill(value); await input.blur();
  }
  await expect.poll(async () => (await (await page.request.get(`${base}/customer-profile`)).json()).billing?.city).toBe("Roma");
  await page.locator("#comunicazioni > summary").click();
  await page.getByRole("checkbox", { name: "Offerte via email", exact: true }).check();
  await page.getByLabel(/Autorizzo questa pizzeria a usare il mio compleanno/).check();
  await page.getByLabel("Compleanno (GG/MM)", { exact: true }).fill("28/02");
  await page.getByRole("button", { name: "Salva preferenze" }).click();
  await expect.poll(async () => (await (await page.request.get(`${base}/stores/roma/customer-communications`)).json()).email).toBe(true);
  const operator = await browser.newContext();
  try {
    await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
    const couponResponse = await operator.request.post(`${base}/stores/roma/promotions/coupons`, { headers: { origin }, data: {
      code: "PROFILO", active: true, kind: "percent", value: 1000, startsAt: null, endsAt: null, minimumCents: 0,
      productIds: [], globalLimit: null, perCustomerLimit: 1, public: true
    } });
    expect(couponResponse.ok()).toBe(true); const coupon = await couponResponse.json();
    const assigned = await operator.request.post(`${base}/stores/roma/customer-coupons/assign`, { headers: { origin }, data: { couponId: coupon.id, customerId: "bob", requestId: "profile-browser-assignment" } });
    expect(assigned.ok()).toBe(true);
    await page.reload();
    await expect(page.getByText("PROFILO", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Copia codice", exact: true }).first().click();
    await expect(page.getByText("Codice copiato.", { exact: true })).toBeVisible();
    expect(await (await page.request.get(`${base}/customer-profile`)).json()).toMatchObject({ name: "Bob aggiornato", billing: { city: "Roma" } });
    await page.locator("#comunicazioni > summary").click();
    await expect(page.getByLabel("Compleanno (GG/MM)", { exact: true })).toHaveValue("28/02");
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/checkout-profile/profile-complete-${width}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  } finally { await operator.close(); }
});


test("preferenze personali sospese anche con dati salvati, senza letture o modifiche dal client", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  const endpoint = `${base}/food-preferences`;
  const requests: string[] = [];
  page.on("request", request => {
    if (request.url().startsWith(endpoint)) requests.push(request.method());
  });
  const previous = await context.request.get(endpoint);
  expect(previous.ok()).toBe(true);
  const original: unknown = await previous.json();
  const headers = { origin };
  try {
    expect((await context.request.put(endpoint, { headers, data: { avoid: ["Glutine"] } })).ok()).toBe(true);
    await page.goto(`${origin}/ordina/profilo?sede=roma#preferenze-alimentari`);
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.getByText("Dati personali", { exact: true })).toBeVisible();
      await expect(page.locator("#preferenze-alimentari")).toHaveCount(0);
      await expect(page.getByText("Allergeni e preferenze", { exact: true })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.goto(`${origin}/ordina?sede=roma`);
    await page.getByLabel("Scegli la sede").selectOption({ label: "Roma" });
    await expect(page.getByRole("button", { name: "Aggiungi Pizza", exact: true })).toBeVisible();
    expect(requests).toEqual([]);
    expect(await (await context.request.get(endpoint)).json()).toEqual({ avoid: ["Glutine"] });
  } finally {
    expect((await context.request.put(endpoint, { headers, data: original })).ok()).toBe(true);
  }
});

for (const channel of ["sms", "whatsapp"] as const) {
  test(`nuovo telefono: verifica ${channel} prima del salvataggio e ritorno al percorso richiesto`, async ({ page, context }) => {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
    const canonicalPhone = "+393332222222";
    let contact = { phone: "", verificationStatus: "missing", availableChannels: ["sms", "whatsapp"] };
    let approved = false;
    const sends: Record<string, unknown>[] = [];
    const saves: Record<string, unknown>[] = [];
    const challenge = {
      id: `browser-phone-${channel}`, phone: canonicalPhone, expectedPhone: "", channel,
      status: "pending", expiresAt: new Date(Date.now() + 600_000).toISOString(), resendAt: new Date(Date.now() + 60_000).toISOString(),
    };
    await page.route(`${base}/customer-contact`, async route => {
      if (route.request().method() === "GET") return route.fulfill({ json: contact });
      expect(route.request().method()).toBe("PUT");
      const body = route.request().postDataJSON() as Record<string, unknown>;
      saves.push(body);
      expect(approved).toBe(true);
      expect(body).toMatchObject({ phone: canonicalPhone, expectedPhone: "", verificationId: challenge.id });
      contact = { ...contact, phone: canonicalPhone, verificationStatus: "verified" };
      await route.fulfill({ json: contact });
    });
    await page.route(`${base}/phone-verifications`, async route => {
      expect(route.request().method()).toBe("POST");
      const body = route.request().postDataJSON() as Record<string, unknown>;
      sends.push(body);
      expect(body).toMatchObject({ expectedPhone: "", channel, requestId: expect.any(String) });
      await route.fulfill({ json: challenge });
    });
    await page.route(`${base}/phone-verifications/${challenge.id}/check`, async route => {
      expect(route.request().postDataJSON()).toEqual({ code: "123456" });
      approved = true;
      await route.fulfill({ json: { ...challenge, status: "approved" } });
    });
    await page.route(`${base}/phone-verifications/${challenge.id}`, route => route.fulfill({ json: { ...challenge, status: approved ? "approved" : "pending" } }));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${origin}/accesso/telefono?ritorno=%2Fordina`);
    const phone = page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true });
    await phone.fill("333 222 2222");
    if (channel === "sms") await page.getByRole("button", { name: "Non ho WhatsApp" }).click();
    await page.getByRole("button", { name: channel === "sms" ? "Ricevi il codice via SMS" : "Ricevi il codice su WhatsApp" }).click();
    const code = page.getByLabel("Codice di verifica", { exact: true });
    await expect(code).toBeVisible();
    expect(sends).toHaveLength(1);
    expect(saves).toHaveLength(0);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/checkout-profile/phone-${channel}-${width}.png`, fullPage: true });
    }
    await code.fill("123456");
    await page.getByRole("button", { name: "Verifica codice", exact: true }).click();
    await expect(phone).toHaveValue(canonicalPhone);
    expect(saves).toHaveLength(0);
    await page.getByRole("button", { name: "Salva telefono", exact: true }).click();
    await expect(page).toHaveURL(`${origin}/ordina`);
    expect(saves).toHaveLength(1);
    expect(contact).toMatchObject({ phone: canonicalPhone, verificationStatus: "verified" });
  });
}

test("profilo: verifica il candidato e conferma nome e telefono con una sola prova", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  const canonicalPhone = "+393334444444";
  let profile: Record<string, unknown> | null = null;
  let challenge: Record<string, unknown> | null = null;
  let approved = false;
  const writes: Record<string, unknown>[] = [];
  await page.route(`${base}/customer-profile`, async route => {
    if (route.request().method() === "GET") {
      if (!profile) {
        const response = await route.fetch();
        const original = await response.json() as Record<string, unknown>;
        profile = { ...original, phoneVerificationChannels: ["sms", "whatsapp"], phoneVerificationStatus: "legacy" };
      }
      return route.fulfill({ json: profile });
    }
    expect(route.request().method()).toBe("PATCH");
    const body = route.request().postDataJSON() as Record<string, unknown>;
    writes.push(body);
    expect(approved).toBe(true);
    expect(body).toEqual({ name: { expected: profile?.name, value: "Alice aggiornata" }, phone: { expected: profile?.phone, value: canonicalPhone }, phoneVerificationId: "profile-browser-proof" });
    profile = { ...profile, name: "Alice aggiornata", phone: canonicalPhone, phoneVerificationStatus: "verified" };
    await route.fulfill({ json: profile });
  });
  await page.route(`${base}/phone-verifications`, async route => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    expect(body).toMatchObject({ phone: canonicalPhone, expectedPhone: profile?.phone, channel: "whatsapp" });
    challenge = { ...body, id: "profile-browser-proof", status: "pending", expiresAt: new Date(Date.now() + 600_000).toISOString(), resendAt: new Date(Date.now() + 60_000).toISOString() };
    await route.fulfill({ json: challenge });
  });
  await page.route(`${base}/phone-verifications/profile-browser-proof/check`, async route => {
    expect(route.request().postDataJSON()).toEqual({ code: "123456" });
    approved = true;
    await route.fulfill({ json: { ...challenge, status: "approved" } });
  });
  await page.route(`${base}/phone-verifications/profile-browser-proof`, route => route.fulfill({ json: { ...challenge, status: approved ? "approved" : "pending" } }));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/ordina/profilo?sede=roma`);
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill("Alice aggiornata");
  await page.getByRole("textbox", { name: "Telefono per l'ordine", exact: true }).fill(canonicalPhone);
  expect(writes).toHaveLength(0);
  await page.getByRole("button", { name: "Ricevi il codice su WhatsApp" }).click();
  await page.getByLabel("Codice di verifica", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Verifica codice", exact: true }).click();
  await expect(page.getByRole("button", { name: "Verifica codice", exact: true })).toHaveCount(0);
  expect(writes).toHaveLength(0);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/checkout-profile/profile-phone-proof-${width}.png`, fullPage: true });
  }
  await page.getByRole("button", { name: "Conferma nuovi dati", exact: true }).click();
  await expect(page.getByText("Modifiche salvate.", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("registrazione su mobile con due dichiarazioni separate prima del checkout", async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
  let confirmed = false;
  const writes: unknown[] = [];
  const documents = () => ({ termsVersion: "1", privacyVersion: "1", registration: !confirmed, termsAccepted: confirmed, privacyRead: confirmed });
  await page.route(`${base}/session`, async route => {
    await route.fulfill({ json: { actor: { id: "alice", name: "Alice", email: "alice@example.test" },
      superadmin: false, storeIds: [], documents: documents() } });
  });
  await page.route(`${base}/customer-documents`, async route => {
    writes.push(route.request().postDataJSON());
    confirmed = true;
    await route.fulfill({ json: documents() });
  });
  await page.goto(`${origin}/accesso/telefono?ritorno=%2Fordina%2Fcheckout`);
  const confirm = page.getByRole("button", { name: "Conferma documenti" });
  await expect(confirm).toBeDisabled();
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "termini PizzaOS" })).toHaveAttribute("href", "/termini");
  await page.getByRole("checkbox", { name: /Accetto/ }).check();
  await expect(confirm).toBeDisabled();
  await page.getByRole("checkbox", { name: /Ho preso visione/ }).check();
  await expect(confirm).toBeEnabled();
  expect(writes).toEqual([]);
  await confirm.click();
  await expect(confirm).toHaveCount(0);
  expect(writes).toEqual([{ expectedCustomerId: "alice", termsVersion: "1", privacyVersion: "1", termsAccepted: true, privacyRead: true }]);
});
