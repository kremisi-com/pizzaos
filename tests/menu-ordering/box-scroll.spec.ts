import { expect, test } from "./fixture";
import type { IndividualProduct, MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";

test("la box scorre fino alle ultime alternative e alle note su mobile", async ({ browser, page, context }) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  try {
    const path = `${adminOrigin}/api/pilot/v1/pilot/stores/roma/menu-admin`;
    const headers = { origin: adminOrigin };
    const drinks: IndividualProduct[] = Array.from({ length: 12 }, (_, index) => ({
      id: `scroll-drink-${index}`, name: `Bibita ${index + 1}`, description: "", productType: "product",
      priceCents: 500, available: true, ingredients: {}, allergens: [], options: []
    }));
    const product: IndividualProduct = { id: "scroll-box", name: "Box bevande", description: "Scegli tre bevande",
      productType: "box", priceCents: 1500, available: true, ingredients: {}, allergens: [], options: [],
      meal: { steps: [{ id: "bevande", name: "Bevande", min: 3, max: 3, allowRepeat: true,
        alternatives: drinks.map(drink => ({ productId: drink.id, priceCents: 0 })) }] } };
    const draft: MenuDraft = { id: "box-scroll", name: "Menu prova", products: [...drinks, product],
      sections: [{ id: "box", name: "Box", productIds: [product.id, ...drinks.map(drink => drink.id)] }] };
    const workspace = await (await operator.request.get(path)).json() as MenuWorkspace;
    const saved = await operator.request.put(`${path}/drafts`, { headers, data: { revision: workspace.revision, draft } });
    expect(saved.ok(), await saved.text()).toBe(true);
    const published = await operator.request.post(`${path}/publish`, { headers,
      data: { revision: (await saved.json() as MenuWorkspace).revision, draftId: draft.id } });
    expect(published.ok(), await published.text()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    await page.getByRole("button", { name: "Aggiungi Box bevande", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: product.name, exact: true });
    const scroller = dialog.locator("[class*='scrollContent']");
    await expect(scroller).toHaveCSS("overflow-y", "auto");
    const last = dialog.getByRole("button", { name: "Aumenta Bibita 12", exact: true });
    await scroller.hover();
    await page.mouse.wheel(0, 900);
    await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await last.scrollIntoViewIfNeeded();
    for (let index = 0; index < 3; index++) await last.click();
    await expect(dialog.getByRole("button", { name: /Aggiungi al carrello/ })).toBeEnabled();
    const notes = dialog.getByRole("textbox");
    await notes.fill("Bevande fresche");
    const bounds = await notes.boundingBox();
    const cta = await dialog.getByRole("button", { name: /Aggiungi al carrello/ }).boundingBox();
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(cta!.y);
    await dialog.getByRole("button", { name: "Chiudi personalizzazione" }).click();
    await expect(dialog).toHaveCount(0);
  } finally { await operator.close(); }
});
