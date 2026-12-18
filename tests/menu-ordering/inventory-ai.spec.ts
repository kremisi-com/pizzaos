import { expect, test } from "./fixture";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("Allergeni AI · selezione, revisione e annullamento senza modifiche", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  let writes = 0;
  page.on("request", request => {
    if (request.method() === "PUT" && request.url().endsWith("/inventory")) writes++;
  });
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 830 });
    await page.getByRole("button", { name: "Allergeni AI" }).click();
    const modal = page.getByRole("dialog", { name: "Allergeni AI" });
    const check = modal.getByRole("checkbox").nth(1);
    const name = await check.getAttribute("aria-label");
    await page.route("**/inventory/allergen-suggestions", route => route.fulfill({ json: [{
      ingredientId: route.request().postDataJSON().ingredientIds[0], name,
      food: { contains: ["Senape"], mayContain: ["Soia"] }
    }] }), { times: 1 });
    await check.check();
    await modal.getByRole("button", { name: "Genera Tramite AI" }).click();
    await modal.getByRole("checkbox", { name: /Verificato/ }).check();
    await expect(modal.getByRole("button", { name: "Conferma e salva" })).toBeEnabled();
    await modal.locator("summary").click();
    expect(await modal.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await modal.screenshot({ path: test.info().outputPath(`revisione-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
  }
  expect(writes).toBe(0);
});

test("Unità e Quantità AI · tre scelte mancanti e approvazione collettiva con esclusione", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const seeded = await page.request.put(adminOrigin + "/api/pilot/v1/pilot/stores/roma/inventory", {
    headers: { origin: adminOrigin }, data: { updates: [], creations: [
      { id: "pomodoro", name: "Pomodoro", stock: null }, { id: "mozzarella", name: "Mozzarella", stock: null }
    ] }
  });
  expect(seeded.ok(), await seeded.text()).toBe(true);
  await page.goto(adminOrigin + "/operazioni/magazzino");
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("button", { name: "Unità e Quantità AI" }).click();
    const modal = page.getByRole("dialog", { name: "Unità e Quantità AI" });
    const names: string[] = [];
    for (const i of [1, 2, 3]) {
      const check = modal.getByRole("checkbox").nth(i);
      names.push((await check.getAttribute("aria-label"))!);
      await check.check();
    }
    await page.route("**/inventory/quantity-suggestions", route => {
      const ids: string[] = route.request().postDataJSON().ingredientIds;
      return route.fulfill({ json: ids.map((ingredientId, index) => ({
        ingredientId, name: names[index], quantity: { unit: "pz", productDose: 2 }
      })) });
    }, { times: 1 });
    await modal.getByRole("button", { name: "Genera Tramite AI" }).click();
    const save = modal.getByRole("button", { name: "Conferma e salva" });
    await expect(modal.getByText("3 mancanti")).toBeVisible();
    await expect(save).toBeDisabled();
    await modal.screenshot({ path: test.info().outputPath("mancanti-" + width + ".png") });
    const skip = modal.getByRole("checkbox", { name: /^Non verificato / }).first();
    await skip.check();
    await expect(modal.getByText("2 mancanti")).toBeVisible();
    await modal.getByRole("button", { name: "Prodotti Verificati" }).click();
    await expect(skip).toBeChecked();
    await expect(modal.getByRole("status")).toHaveText("3 / 3");
    await expect(save).toBeEnabled();
    await page.keyboard.press("Escape");
  }
});

test("Unità e Quantità AI · scorta esplicita, verifica e conferma atomica", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  let writes = 0;
  page.on("request", request => {
    if (request.method() === "PUT" && request.url().endsWith("/inventory")) writes++;
  });
  await page.route("**/inventory/quantity-suggestions", route => route.fulfill({ json: [{
    ingredientId: route.request().postDataJSON().ingredientIds[0], name: "Impasto", quantity: { unit: "g", productDose: 250 }
  }] }));
  await page.goto(adminOrigin + "/operazioni/magazzino");
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 830 });
    await page.getByRole("button", { name: "Unità e Quantità AI" }).click();
    const modal = page.getByRole("dialog", { name: "Unità e Quantità AI" });
    await modal.getByRole("checkbox", { name: "Impasto", exact: true }).check();
    await modal.getByRole("button", { name: "Genera Tramite AI" }).click();
    const save = modal.getByRole("button", { name: "Conferma e salva" });
    await expect(save).toBeDisabled();
    await modal.getByRole("spinbutton", { name: /Scorta/ }).fill("5000");
    await expect(modal.getByText("1 mancante")).toBeVisible();
    const approve = modal.getByRole("checkbox", { name: "Verificato Impasto", exact: true });
    await modal.getByRole("checkbox", { name: "Non verificato Impasto" }).check();
    await expect(save).toBeEnabled();
    await expect(modal.getByRole("button", { name: "Prodotti Verificati" })).toBeDisabled();
    await modal.getByRole("checkbox", { name: "Non verificato Impasto" }).uncheck();
    await expect(save).toBeDisabled();
    await modal.getByRole("button", { name: "Prodotti Verificati" }).click();
    await expect(approve).toBeChecked();
    await expect(approve).toHaveCSS("accent-color", "rgb(0, 134, 128)");
    await expect(modal.getByRole("checkbox", { name: "Non verificato Impasto" })).toHaveCSS("accent-color", "rgb(255, 196, 0)");
    const unit = await modal.getByRole("combobox").boundingBox();
    const dose = await modal.getByRole("spinbutton", { name: /Quantità necessaria/ }).boundingBox();
    expect(unit && dose && Math.abs(unit.y - dose.y) < 2 && unit.x < dose.x).toBe(true);
    if (width === 1440) expect((await approve.boundingBox())!.x).toBeLessThan(unit!.x);
    await expect(save).toBeEnabled();
    expect(await modal.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await modal.screenshot({ path: test.info().outputPath("quantita-" + width + ".png") });
    expect(writes).toBe(0);
    if (width === 1440) await page.keyboard.press("Escape");
    else await save.click();
    await expect(modal).toBeHidden();
  }
  expect(writes).toBe(1);
  await page.reload();
  await expect(page.getByLabel("Unità di misura Impasto", { exact: true })).toHaveValue("g");
  await expect(page.getByLabel("Scorta Impasto", { exact: true })).toHaveValue("5000");
  await expect(page.getByLabel("Quantità necessaria per prodotto Impasto", { exact: true })).toHaveValue("250");
  await expect(page.getByText("Scorta disponibile per circa 20 prodotti", { exact: true })).toBeVisible();
});
