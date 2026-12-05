import { expect, test } from "./fixture";
import type { IndividualProduct, IndividualStore } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";

test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: "wait" }); });

for (const width of [320, 390]) {
  test(`box senza ripetizioni: pillole primary, selezione e tastiera a ${width}px`, async ({ page, context }, testInfo) => {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
    const child: IndividualProduct = { id: "bibita", name: "Bibita con nome lungo", description: "", available: true,
      priceCents: 200, ingredients: {}, allergens: [], options: [] };
    const products: IndividualProduct[] = [child, { ...child, id: "acqua", name: "Acqua" },
      { ...child, id: "esaurita", name: "Esaurita", available: false },
      { ...child, id: "box", name: "Box", productType: "box", meal: { steps: [
        { id: "bibite", name: "Bibite", min: 1, max: 1, allowRepeat: false,
          alternatives: ["bibita", "acqua", "esaurita"].map(productId => ({ productId, priceCents: 0 })) }
      ] } }];
    // Presentation and local selection only; authoritative quotes are covered by box-editor.spec.ts.
    await page.route("**/api/pilot/v1/pilot/stores/roma", async route => {
      const response = await route.fetch();
      const store = await response.json() as IndividualStore;
      await route.fulfill({ response, json: { ...store, clientPalette: { primary: "#426238", secondary: "#0A384F" }, products,
        menu: { id: "box-selection", name: "Menu", products,
          sections: [{ id: "prodotti", name: "Prodotti", productIds: ["box"] }] } } });
    });
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${origin}/ordina?sede=roma`);
    await page.getByRole("button", { name: "Aggiungi Box", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Box", exact: true });
    const choice = dialog.getByRole("checkbox", { name: child.name, exact: true });
    const label = choice.locator("..");
    const pill = label.locator("span");
    await expect(pill).toHaveText("Aggiungi");
    await expect(pill).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(pill).toHaveCSS("color", "rgb(66, 98, 56)");
    await expect(pill).toHaveCSS("border-top-color", "rgb(66, 98, 56)");
    const bounds = (await pill.boundingBox())!;
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(await dialog.locator(":scope > div").first().evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    await expect(dialog.getByRole("checkbox", { name: "Esaurita", exact: true })).toBeDisabled();
    await dialog.screenshot({ path: testInfo.outputPath(`box-selection-${width}.png`) });
    await label.click();
    await expect(choice).toBeChecked();
    await expect(pill).toHaveText("Incluso");
    await expect(pill).toHaveCSS("background-color", "rgb(66, 98, 56)");
    await expect(dialog.getByRole("checkbox", { name: "Acqua", exact: true })).toBeDisabled();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(choice).toBeFocused();
    await expect(pill).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Space");
    await expect(choice).not.toBeChecked();
    await expect(pill).toHaveText("Aggiungi");
    await expect(dialog.getByRole("checkbox", { name: "Acqua", exact: true })).toBeEnabled();
    await page.keyboard.press("Space");
    await expect(choice).toBeChecked();
    await expect(dialog.getByRole("button", { name: /Aggiungi al carrello/ })).toBeEnabled();
  });
}
