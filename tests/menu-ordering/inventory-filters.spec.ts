import { expect, test } from "./fixture";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

for (const width of [1440, 390]) {
  test(`filtri magazzino e autosalvataggio a ${width}px`, async ({ context, page }, testInfo) => {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${adminOrigin}/operazioni/magazzino`);
    const toolbar = page.getByRole("search", { name: "Filtri magazzino" });
    await expect(toolbar.getByRole("status")).toHaveText("1 di 1 ingredienti");
    let saves = 0;
    page.on("request", request => { if (request.method() === "PUT" && request.url().includes("/stores/")) saves++; });
    await toolbar.getByRole("searchbox").fill("IMPÀSTO");
    await toolbar.getByRole("searchbox").press("Enter");
    await toolbar.getByLabel("Utilizzo nel menu").selectOption("used");
    await toolbar.getByRole("combobox", { name: "Allergeni", exact: true }).selectOption("empty");
    await toolbar.getByLabel("Disponibilità").selectOption("available");
    await expect(toolbar.getByRole("status")).toHaveText("1 di 1 ingredienti");
    await toolbar.getByRole("switch", { name: "Possibili duplicati" }).check();
    await expect(toolbar.getByText("Nessun ingrediente corrisponde ai filtri selezionati.")).toBeVisible();
    await toolbar.getByRole("switch", { name: "Possibili duplicati" }).uncheck();
    await expect(page.getByLabel("Scorta Impasto", { exact: true })).toBeVisible();
    expect(saves).toBe(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({ path: testInfo.outputPath(`magazzino-${width}.png`), fullPage: true });
    await page.getByLabel("Scorta Impasto", { exact: true }).fill("0");
    const saved = page.waitForResponse(response => response.request().method() === "PUT" && response.url().includes("/stores/") && response.ok());
    await toolbar.getByRole("searchbox").focus();
    await saved;
    await expect(toolbar.getByRole("status")).toHaveText("0 di 1 ingredienti");
    await toolbar.getByLabel("Disponibilità").selectOption("out");
    await expect(page.getByLabel("Scorta Impasto", { exact: true })).toHaveValue("0");
    await page.reload();
    await expect(page.getByLabel("Scorta Impasto", { exact: true })).toHaveValue("0");
    await expect(page.getByRole("searchbox")).toHaveValue("");
  });
}
