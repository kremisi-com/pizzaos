import { expect, test, type APIRequestContext, type Route } from "./fixture";
import type { IndividualStore } from "@pizzaos/domain";

const admin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

async function saveName(request: APIRequestContext, name: string) {
  const loaded = await request.get(`${admin}/api/pilot/v1/pilot/stores/roma`);
  expect(loaded.ok()).toBe(true);
  const store = await loaded.json() as IndividualStore;
  const saved = await request.put(`${admin}/api/pilot/v1/pilot/stores/roma`, { headers: { origin: admin }, data: { ...store, name } });
  expect(saved.ok()).toBe(true);
}

test("annullare l'uscita conserva il Profilo e il salvataggio pendente", async ({ page, context }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin, httpOnly: true, sameSite: "Lax" }]);
  let blocked: Route | undefined;
  let submitted: (() => void) | undefined;
  const pending = new Promise<void>(resolve => { submitted = resolve; });
  await page.route("**/api/pilot/v1/pilot/stores/roma/profile", async route => {
    if (route.request().method() === "PUT") { blocked = route; submitted?.(); }
    else await route.continue();
  });
  await page.goto(`${admin}/operazioni/profilo`);
  const name = page.getByLabel("Nome sede", { exact: true });
  const originalName = await name.inputValue();
  try {
  await name.fill(`${originalName} centro`);
  const warnings: string[] = [];
  page.on("dialog", async dialog => { warnings.push(dialog.message()); await dialog.dismiss(); });
  await page.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Menu", exact: true }).click();
  await pending;
  expect(warnings).toEqual(["Ci sono modifiche non ancora salvate. Vuoi uscire comunque?"]);
  await expect(page).toHaveURL(`${admin}/operazioni/profilo`);
  await expect(name).toHaveValue(`${originalName} centro`);
  if (!blocked) throw new Error("Il salvataggio non è stato avviato");
  const saved = page.waitForResponse(response => response.url().endsWith("/stores/roma/profile") && response.request().method() === "PUT");
  await blocked.continue();
  expect((await saved).ok()).toBe(true);
  await expect.poll(async () => {
    const response = await context.request.get(`${admin}/api/pilot/v1/pilot/stores/roma`);
    return (await response.json() as IndividualStore).name;
  }).toBe(`${originalName} centro`);
  await page.getByRole("navigation", { name: "Navigazione admin" }).getByRole("link", { name: "Menu", exact: true }).click();
  await expect(page).toHaveURL(`${admin}/operazioni/menu`);
  expect(warnings).toHaveLength(1);
  } finally {
    await blocked?.continue().catch(() => {});
    await page.unroute("**/api/pilot/v1/pilot/stores/roma/profile");
    await saveName(context.request, originalName);
  }
});

test("due operatori ricevono il Profilo pulito ma una modifica locale conserva il conflitto", async ({ page, context, browser }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: admin, httpOnly: true, sameSite: "Lax" }]);
  const other = await browser.newContext();
  await other.addCookies([{ name: "pizzaos-e2e-actor", value: "superadmin", url: admin, httpOnly: true, sameSite: "Lax" }]);
  await page.goto(`${admin}/operazioni/profilo`);
  const name = page.getByLabel("Nome sede", { exact: true });
  const originalName = await name.inputValue();
  try {
    const remote = await other.newPage();
    await remote.goto(`${admin}/operazioni/profilo?sede=roma`);
    await remote.getByLabel("Nome sede", { exact: true }).fill(`${originalName} remota`);
    await remote.getByLabel("Nome sede", { exact: true }).press("Tab");
    await expect(remote.getByText("Configurazione salvata.", { exact: true })).toBeVisible();
    await expect(name).toHaveValue(`${originalName} remota`);
    await name.fill(`${originalName} locale`);
    // The second operator writes through the same public boundary without blurring the local editor.
    await saveName(other.request, `${originalName} remota 2`);
    await expect(name).toHaveValue(`${originalName} locale`);
    await name.press("Tab");
    await expect(page.getByRole("button", { name: "Riprova salvataggio", exact: true })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "La configurazione è cambiata" })).toBeVisible();
    await expect(name).toHaveValue(`${originalName} locale`);
    const stored = await other.request.get(`${admin}/api/pilot/v1/pilot/stores/roma`);
    expect((await stored.json() as IndividualStore).name).toBe(`${originalName} remota 2`);
  } finally {
    await saveName(other.request, originalName);
    await other.close();
  }
});
