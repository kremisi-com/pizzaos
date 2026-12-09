import { expect, test } from "./fixture";
import type { MenuDraft, MenuImageGeneration, MenuWorkspace, StartMenuImageGeneration } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

for (const published of [false, true]) test(
  published ? "mantiene gli ordini attivi e applica la foto al menu pubblicato solo alla conferma"
    : "recupera l'anteprima dopo reload e applica soltanto alla bozza, con modal desktop e mobile",
  async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
  const before = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
  const draft: MenuDraft = { id: "image-generation", name: "Menu immagini", sections: [{ id: "drinks", name: "Bibite", productIds: ["drink"] }],
    products: [{ id: "drink", name: "Aranciata", description: "Bottiglia 33 cl", productType: "product", priceCents: 320,
      available: true, ingredients: {}, allergens: [], options: [] }] };
  const saved = await context.request.put(`${origin}${menuPath}/drafts`, { headers: { origin }, data: { revision: before.revision, draft } });
  expect(saved.ok(), await saved.text()).toBe(true);
  if (published) {
    const { revision } = await saved.json() as MenuWorkspace;
    const response = await context.request.post(`${origin}${menuPath}/publish`, { headers: { origin }, data: { revision, draftId: draft.id } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  const baseline = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
  const contextId = published ? `published:${draft.id}` : draft.id;
  const uploaded = await context.request.post(`${origin}/api/pilot/v1/pilot/stores/roma/menu-images`, { headers: { origin, "content-type": "image/png" },
    data: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAn0lEQVRoge2SQQkAQRDDKqZSznPsrYh7hIFCBKSh4etpohuwAdUrsgv1LtEN2IDqFdmFepfoBmxA9YrsQr1LdAM2oHpFdqHeJboBG1C9IrtQ7xLdgA2oXpFdqHeJbsAGVK/ILtS7RDdgA6pXZBfqXaIbsAHVK7IL9S7RDdiA6hXZhXqX6AZsQPWK7EK9S3QDNqB6RXah3iW6ARtQveIfHr1g8QCf3jjdAAAAAElFTkSuQmCC", "base64") });
  expect(uploaded.ok(), await uploaded.text()).toBe(true);
  const { id: imageId } = await uploaded.json() as { id: string };
  let result: MenuImageGeneration | null = null;
  let starts = 0;
  await page.route("**/menu-image-generations**", async route => {
    if (route.request().method() === "POST") {
      starts++;
      const input = route.request().postDataJSON() as StartMenuImageGeneration;
      expect(input).toMatchObject({ draftId: contextId, productId: "drink" });
      expect(input.sourceImageId).toBeUndefined();
      result = { id: input.requestId, draftId: contextId, productId: "drink", status: "queued", createdAt: new Date().toISOString() };
      await route.fulfill({ status: 202, json: result });
    } else await route.fulfill({ json: result });
  });
  const openProduct = async (generate = false) => {
    await page.goto(`${origin}/operazioni/menu`);
    if (published) await page.getByRole("button", { name: "Torna alla modifica", exact: true }).click();
    else await page.getByLabel("Menu da modificare").selectOption(draft.id);
    await page.getByRole("button", { name: "Modifica Aranciata", exact: true }).click();
    if (generate) await page.getByRole("button", { name: "Genera con AI", exact: true }).click();
  };
  await openProduct(true);
  const dialog = page.getByRole("dialog", { name: "Genera immagine" });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(element => element.matches(":modal"))).toBe(true);
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    await expect(dialog.getByRole("button", { name: "Genera immagine", exact: true })).toBeVisible();
  }
  await page.screenshot({ path: testInfo.outputPath("image-generation-mobile.png") });
  await dialog.getByRole("button", { name: "Genera immagine", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Generazione in corso");
  await dialog.getByRole("button", { name: "Chiudi generazione immagine" }).click();
  expect(result).not.toBeNull();
  result = { ...result!, status: "succeeded", imageId };
  await openProduct();
  const photo = page.getByRole("region", { name: "Foto del prodotto", exact: true });
  await expect(photo.getByRole("img", { name: "Anteprima generata del prodotto" })).toBeVisible();
  await expect(photo.getByText("Anteprima pronta")).toHaveCount(0);
  await expect(photo.getByText("Scegli se usarla come foto del prodotto.")).toHaveCount(0);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await photo.scrollIntoViewIfNeeded();
    const bounds = (await photo.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
    await expect(photo.getByRole("button", { name: "Usa questa immagine" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`photo-ready-${viewport.width}.png`) });
  }
  await photo.getByRole("button", { name: "Rigenera", exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Chiudi generazione immagine" }).click();
  await expect(photo.getByRole("button", { name: "Rigenera", exact: true })).toBeFocused();
  expect(starts).toBe(1);
  expect(await (await context.request.get(`${origin}${menuPath}`)).json()).toEqual(baseline);
  await photo.getByRole("button", { name: "Usa questa immagine" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => {
    const workspace = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
    return (published ? workspace.published : workspace.drafts.find(item => item.id === draft.id))?.products[0].imageId;
  }).toBe(imageId);
  const after = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
  await expect(photo.getByRole("button", { name: "Genera con AI", exact: true })).toBeVisible();
  await expect(photo.getByLabel("Carica foto del prodotto")).toHaveCount(1);
  await expect(photo.getByRole("button", { name: "Usa questa immagine" })).toHaveCount(0);
  await photo.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("photo-applied-mobile.png") });
  if (published) {
    expect(after.drafts).toEqual(baseline.drafts);
    const publicResponse = await context.request.get(`${origin}/api/pilot/v1/pilot/stores/roma`);
    expect(await publicResponse.json()).toMatchObject({
      acceptingOrders: true, products: [expect.objectContaining({ id: "drink", imageId })]
    });
    expect(after.published.products[0]).toEqual({ ...draft.products[0], imageId });
  } else {
    expect(after.published).toEqual(before.published);
    expect(after.drafts.find(item => item.id === draft.id)?.products[0]).toEqual({ ...draft.products[0], imageId });
  }
});
