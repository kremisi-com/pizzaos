import { expect, test } from "./fixture";
import type { MenuDraft, MenuImageGeneration, MenuWorkspace, StartMenuImageGeneration } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

test("recupera l'anteprima dopo reload e applica soltanto alla bozza, con modal desktop e mobile", async ({ page, context }, testInfo) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: origin }]);
  const before = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
  const draft: MenuDraft = { id: "image-generation", name: "Menu immagini", sections: [{ id: "drinks", name: "Bibite", productIds: ["drink"] }],
    products: [{ id: "drink", name: "Aranciata", description: "Bottiglia 33 cl", productType: "product", priceCents: 320,
      available: true, ingredients: {}, allergens: [], options: [] }] };
  const saved = await context.request.put(`${origin}${menuPath}/drafts`, { headers: { origin }, data: { revision: before.revision, draft } });
  expect(saved.ok(), await saved.text()).toBe(true);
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
      expect(input).toMatchObject({ draftId: draft.id, productId: "drink" });
      expect(input.sourceImageId).toBeUndefined();
      result = { id: input.requestId, draftId: draft.id, productId: "drink", status: "queued", createdAt: new Date().toISOString() };
      await route.fulfill({ status: 202, json: result });
    } else await route.fulfill({ json: result });
  });
  const openProduct = async () => {
    await page.goto(`${origin}/operazioni/menu`);
    await page.getByLabel("Menu da modificare").selectOption(draft.id);
    await page.getByRole("button", { name: "Modifica Aranciata", exact: true }).click();
    await page.getByRole("button", { name: "Genera con AI", exact: true }).click();
  };
  await openProduct();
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
  await expect(dialog.getByRole("img", { name: "Anteprima generata del prodotto" })).toBeVisible();
  expect(starts).toBe(1);
  await dialog.getByRole("button", { name: "Usa questa immagine" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => {
    const workspace = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
    return workspace.drafts.find(item => item.id === draft.id)?.products[0].imageId;
  }).toBe(imageId);
  const after = await (await context.request.get(`${origin}${menuPath}`)).json() as MenuWorkspace;
  expect(after.published).toEqual(before.published);
  expect(after.drafts.find(item => item.id === draft.id)?.products[0]).toEqual({ ...draft.products[0], imageId });
});
