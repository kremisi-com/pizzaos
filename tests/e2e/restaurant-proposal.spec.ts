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
      p = { ...cmd.draft, revision: 1, planName: "Complete", benefits: [], id: cmd.id, edition };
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
  expect(actions).toEqual(["read", "save", "issue"]);
  expect(p?.terms.plan).toBe("complete");
  const phone = await browser.newPage({ viewport: { width: 360, height: 740 } });
  await phone.route("**/restaurant-onboarding/proposal", async (route) => {
    const cmd: RecipientCommand = route.request().postDataJSON();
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
  await phone.close();
});
