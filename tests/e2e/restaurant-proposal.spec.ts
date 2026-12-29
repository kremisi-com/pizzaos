import { test, expect } from "@playwright/test";
import type { ProposalField, ProposalView, ProposalCommand, RecipientCommand } from "@pizzaos/domain";

const host = process.env.PIZZAOS_E2E_ADMIN_URL;
test("SuperAdmin prepara Complete e il titolare conferma da telefono senza login", async ({
  page,
  browser,
  context
}) => {
  if (!host) throw new Error("Missing admin origin");
  const token = "test-personal-link";
  await context.addCookies([
    { name: "pizzaos-e2e-actor", value: "superadmin", url: host, httpOnly: true, sameSite: "Lax" }
  ]);
  const profile = {
    taxCode: "",
    pec: "",
    company: "Esempio SRL",
    restaurantName: "Pizzeria",
    address: "Via Roma 1",
    legalAddress: "Via Roma 1",
    firstName: "Ada",
    lastName: "Rossi",
    vat: "01234567890",
    phone: "02000000",
    billingEmail: "owner@example.test",
    sdi: "ABC1234"
  };
  const doc = { html: "<html><head></head><body>Testo della pizzeria</body></html>", digest: "test" };
  const edition = { version: "test", documents: { condizioni: doc, trattamento: doc, privacy: doc } };
  const plans = ["essential", "grow", "complete"].map((id) => ({
    id,
    name: id === "complete" ? "Complete" : id,
    priceCents: 7900
  }));
  let p: ProposalView | undefined;
  const actions: string[] = [];
  await page.route("**/platform/proposals", async (route) => {
    const cmd: ProposalCommand = route.request().postDataJSON();
    actions.push(cmd.action);
    if (cmd.action === "save")
      p = {
        ...cmd.draft,
        revision: 1,
        planName: "Complete",
        benefits: ["Ordini di gruppo", "Pizza Builder", "Funzione della sede", "Fotografie AI"],
        benefitCategories: ["Ordini e consegne", "Menu e sito", "Categoria personalizzata", "Menu e sito"],
        id: cmd.id, edition
      };
    const proposals = p
      ? [{ ...p, state: cmd.action === "issue" ? "open" : "draft", url: host + "/proposta#" + token }]
      : [];
    await route.fulfill({
      json: {
        plans,
        proposals,
        months: 2,
        contacts: [{ name: "Pizzeria", storeId: "", email: "owner@example.test", profile }],
        usage: [],
        settings: {},
        settingsRevision: 0
      }
    });
  });
  await page.goto(host + "/piattaforma/pizzerie");
  await page.getByText("Gestisci proposte", { exact: true }).click();
  await page.getByText("Nuova proposta", { exact: true }).click();
  await page.getByPlaceholder("Nome o email").fill("pizzeria");
  await page.getByRole("button", { name: "Pizzeria · owner@example.test" }).click();
  await page.getByRole("button", { name: "Continua", exact: true }).click();
  await page.getByRole("button", { name: /^Complete/ }).click();
  await page.getByLabel("Trattamento IVA").selectOption({ label: "IVA inclusa" });
  await page.getByLabel("Scadenza della proposta").fill("2099-12-31");
  await page.getByRole("button", { name: "Continua", exact: true }).click();
  await page.getByRole("button", { name: "Salva bozza" }).click();
  await page.getByRole("button", { name: "Genera link personale" }).click();
  await page.getByRole("button", { name: "Anteprima smartphone" }).click();
  await expect(page.getByText("La tua proposta", { exact: true })).toBeVisible();
  await expect(
    page.locator("script[src*='googletagmanager'],script[src*='clarity.ms'],a[href*='test-personal-link']")
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Cosa comprende il piano" }).last().click();
  const previewDialog = page.getByRole("dialog", { name: "Cosa comprende il piano" });
  await expect(previewDialog).toBeVisible();
  expect((await previewDialog.boundingBox())?.width).toBeLessThanOrEqual(390);
  await previewDialog.getByRole("button", { name: "Chiudi", exact: true }).click();
  expect(actions).toEqual(["read", "save", "issue"]);
  expect(p?.terms.plan).toBe("complete");
  const phone = await browser.newPage({ viewport: { width: 360, height: 740 } });
  const requests: string[] = [];
  await phone.route("**/restaurant-onboarding/proposal", async (route) => {
    const cmd: RecipientCommand = route.request().postDataJSON();
    requests.push(cmd.action);
    if (!p || cmd.token !== token) throw new Error("Missing link");
    if (cmd.action === "patch") {
      for (const field of Object.keys(profile) as ProposalField[]) {
        const patch = cmd.patch[field];
        if (patch) p.profile[field] = patch.value;
      }
      p.revision++;
    }
    if (cmd.action === "accept") {
      expect(cmd.revision).toBe(p.revision);
      p.proof = { ...cmd.statements, acceptedAt: "2026-01-01T10:00:00Z" };
    }
    await route.fulfill({ json: p });
  });
  await phone.goto(host + "/proposta#" + token);
  const details = phone.getByRole("button", { name: "Cosa comprende il piano" });
  await expect(details).toBeVisible();
  await expect(phone.getByRole("img", { name: "PizzaOS" })).toBeVisible();
  const before = [...requests];
  const modal = phone.getByRole("dialog", { name: "Cosa comprende il piano" });
  for (const width of [320, 390, 1024]) {
    const height = width === 320 ? 568 : 800;
    await phone.setViewportSize({ width, height });
    await details.click();
    await expect(modal).toBeVisible();
    const box = await modal.boundingBox();
    if (!box) throw new Error("Finestra assente");
    if (width < 640) expect(box.y + box.height).toBeCloseTo(height, 0);
    else expect(box.y * 2 + box.height).toBeCloseTo(height, 0);
    await expect(modal.getByText("AI inclusa.", { exact: false })).toBeVisible();
    await expect(modal.getByText("Pizza Builder")).toBeVisible();
    await expect(modal.getByText("Fotografie AI")).toBeVisible();
    expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(modal.getByRole("button", { name: "Torna alla proposta" })).toBeInViewport();
    await phone.keyboard.press("Escape");
    await expect(details).toBeFocused();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await phone.setViewportSize({ width: 360, height: 740 });
  await details.click();
  await modal.getByText("Categoria personalizzata").click();
  await expect(modal.getByText("Funzione della sede")).toBeVisible();
  await modal.getByRole("button", { name: "Torna alla proposta" }).click();
  await expect(details).toBeFocused();
  expect(requests).toEqual(before);
  const next = phone.getByRole("button", { name: "Continua", exact: true });
  await next.click();
  await phone.getByLabel("Cognome").fill("Verdi");
  await next.click();
  await expect(phone.getByRole("button", { name: "Riepilogo" })).toBeDisabled();
  for (let i = 0; i < 3; i++) {
    await phone.getByRole("button", { name: "Leggi", exact: true }).first().click();
    await expect(phone.frameLocator("iframe").getByText("Testo della pizzeria")).toBeVisible();
    await phone.getByRole("button", { name: "Torna ai documenti" }).click();
    await phone.getByRole("checkbox").nth(i).check();
  }
  await phone.getByRole("button", { name: "Riepilogo" }).click();
  await expect(phone.getByText("Verdi", { exact: true })).toBeVisible();
  await phone.getByLabel("Qualifica").selectOption("owner");
  await phone.getByRole("checkbox").nth(0).check();
  await phone.getByRole("checkbox").nth(1).check();
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await phone.getByRole("button", { name: "Conferma proposta" }).click();
  await expect(phone.getByText("Conferma ricevuta", { exact: true })).toBeVisible();
  await phone.emulateMedia({ media: "print" });
  await expect(phone.getByText("Funzione della sede", { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(details).toBeHidden();
  await phone.close();
});

test("SuperAdmin copia in Sandbox solo i gruppi confermati da telefono", async ({ page, context }) => {
  if (!host) throw new Error("Missing admin origin");
  await page.setViewportSize({ width: 390, height: 844 });
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: host, httpOnly: true, sameSite: "Lax" }]);
  await page.route(/\/platform(?:\?.*)?$/, route => route.fulfill({ json: {
    releaseTarget: "pilot", copyDestinations: ["sandbox"], collectedCents: 0, outstandingCents: 0, upcomingRenewals: 0,
    restaurants: [{ storeId: "sede-a", registrationId: null, name: "Sede di prova", invoices: [], canManage: true }]
  } }));
  const requests: unknown[] = [];
  await page.route("**/stores/sede-a/duplicate", route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    return route.fulfill({ json: body.mode === "preview"
      ? { status: "preview", revision: "a".repeat(64), products: 4, promotions: 0 }
      : { status: "created", name: body.name, storeId: "nuova" } });
  });
  await page.goto(host + "/piattaforma/pizzerie");
  await page.getByText("Sede di prova", { exact: true }).first().click();
  await expect(page.getByRole("button", { name: /Copia in Produzione/ })).toBeDisabled();
  await page.getByRole("button", { name: "Copia in Sandbox" }).click();
  await page.getByLabel("Nome della nuova sede").fill("Nuova");
  await page.getByLabel("Promozioni", { exact: true }).uncheck();
  await page.getByRole("button", { name: "Aggiorna anteprima" }).click();
  await expect(page.getByText("4 prodotti · 0 promozioni pubblicate")).toBeVisible();
  await page.getByRole("button", { name: "Crea copia" }).click();
  await expect(page.getByText(/Copia in Sandbox completata/)).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({ destination: "sandbox", mode: "apply", name: "Nuova",
    revision: "a".repeat(64), options: { menu: true, promotions: false } });
});
