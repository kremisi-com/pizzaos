import { expect, test } from "./fixture";
import type { IngredientRemovalPlan, IndividualStore, MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const storePath = "/api/pilot/v1/pilot/stores/roma";

test("elimina un ingrediente da pubblicato e bozze senza ripristinarlo ai salvataggi successivi", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const headers = { origin: adminOrigin };
  const readStore = async () => {
    const response = await context.request.get(`${adminOrigin}${storePath}`);
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<IndividualStore>;
  };
  const readMenu = async () => {
    const response = await context.request.get(`${adminOrigin}${storePath}/menu-admin`);
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<MenuWorkspace>;
  };
  const initial = await readStore();
  const configured = await context.request.put(`${adminOrigin}${storePath}`, { headers, data: { ...initial,
    ingredients: [...initial.ingredients, { id: "removal-tomato", name: "Pomodoro", stock: 20 }, { id: "removal-zucchini", name: "Zucchine", stock: 30 }] } });
  expect(configured.ok(), await configured.text()).toBe(true);
  const draft = (id: string, name: string): MenuDraft => ({ id, name, sections: [{ id: `${id}-section`, name: "Prodotti", productIds: [`${id}-product`] }],
    products: [{ id: `${id}-product`, productType: "product", name: `${name} prodotto`, description: "", priceCents: 800, available: true, allergens: [],
      ingredients: { "removal-tomato": 2, "removal-zucchini": 3 },
      options: [{ id: `${id}-extra`, name: "Extra", priceCents: 100, available: true, ingredients: { "removal-tomato": null } }] }] });
  for (const candidate of [draft("removal-published", "Pubblicato"), draft("removal-draft", "Bozza")]) {
    const response = await context.request.put(`${adminOrigin}${storePath}/menu-admin/drafts`, { headers, data: { revision: (await readMenu()).revision, draft: candidate } });
    expect(response.ok(), await response.text()).toBe(true);
  }
  const published = await context.request.post(`${adminOrigin}${storePath}/menu-admin/publish`, { headers, data: { revision: (await readMenu()).revision, draftId: "removal-published" } });
  expect(published.ok(), await published.text()).toBe(true);
  await page.goto(`${adminOrigin}/operazioni/magazzino`);
  const ingredientRow = page.getByLabel("Scorta Pomodoro", { exact: true }).locator("xpath=ancestor::div[button][1]");
  const before = await readStore(); const beforeMenu = await readMenu();
  await ingredientRow.getByRole("button", { name: "Rimuovi ingrediente", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Elimina ingrediente", exact: true });
  await expect(dialog.getByRole("button", { name: "Conferma eliminazione", exact: true })).toBeDisabled();
  await dialog.getByRole("button", { name: "Annulla", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await readStore()).toEqual(before); expect(await readMenu()).toEqual(beforeMenu);
  const previewResponse = page.waitForResponse(response => response.request().method() === "GET" && response.url().endsWith("/ingredients/removal-tomato/removal"));
  await ingredientRow.getByRole("button", { name: "Rimuovi ingrediente", exact: true }).click();
  const preview = await previewResponse; expect(preview.ok(), await preview.text()).toBe(true);
  const plan = await preview.json() as IngredientRemovalPlan;
  expect(plan.targets.some(target => target.published)).toBe(true); expect(plan.targets.some(target => !target.published)).toBe(true);
  dialog = page.getByRole("dialog", { name: "Elimina ingrediente", exact: true });
  for (const target of plan.targets) {
    const fieldset = dialog.getByRole("group", { name: target.name, exact: true })
      .filter({ has: page.getByText(`${target.menuName} · ${target.published ? "Pubblicato" : "Bozza"}`, { exact: true }) });
    if (target.published) {
      await fieldset.getByLabel(`Azione ${target.name}`, { exact: true }).selectOption("replace");
      await fieldset.getByLabel(`Sostituisci in ${target.name}`, { exact: true }).selectOption("removal-zucchini");
    } else await fieldset.getByLabel(`Azione ${target.name}`, { exact: true }).selectOption("remove");
  }
  const removing = page.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/ingredients/removal-tomato/removal"));
  await dialog.screenshot({ path: test.info().outputPath("ingredient-removal-modal.png") });
  await dialog.getByRole("button", { name: "Conferma eliminazione", exact: true }).click();
  const removed = await removing; expect(removed.ok(), await removed.text()).toBe(true);
  await expect(dialog).toHaveCount(0); await expect(page.getByLabel("Scorta Pomodoro", { exact: true })).toHaveCount(0);
  const after = await readMenu();
  expect(after.published.products[0].ingredients).toEqual({ "removal-zucchini": 3 });
  expect(after.published.products[0].options[0].ingredients).toEqual({ "removal-zucchini": null });
  const savedDraft = after.drafts.find(candidate => candidate.id === "removal-draft")!;
  expect(savedDraft.products[0].ingredients).toEqual({ "removal-zucchini": 3 });
  expect(savedDraft.products[0].options[0].ingredients).toEqual({});
  const stock = page.getByLabel("Scorta Zucchine", { exact: true });
  await stock.fill("35");
  const saving = page.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith("/stores/roma/inventory"));
  await stock.press("Tab"); const savedStock = await saving; expect(savedStock.ok(), await savedStock.text()).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Scorta Pomodoro", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Scorta Zucchine", { exact: true })).toHaveValue("35");
  const finalStore = await readStore();
  expect(finalStore.ingredients.some(item => item.id === "removal-tomato")).toBe(false);
  expect(finalStore.products[0].ingredients).toEqual({ "removal-zucchini": 3 });
  expect((await readMenu()).drafts.find(candidate => candidate.id === "removal-draft")!.products[0].ingredients).toEqual({ "removal-zucchini": 3 });
});
