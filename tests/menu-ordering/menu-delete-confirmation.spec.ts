import { expect, test } from "./fixture";
import type { MenuDraft, MenuWorkspace } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

test("apre la conferma eliminazione al centro dello schermo e rimuove solo la bozza confermata", async ({ context, page }) => {
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  const before = await (await context.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
  const draft: MenuDraft = { id: "delete-confirmation", name: "Menu da validare – impasto e pizza", products: [],
    sections: Array.from({ length: 25 }, (_, index) => ({ id: `section-${index}`, name: `Categoria ${index + 1}`, productIds: [] })) };
  const saved = await context.request.put(`${adminOrigin}${menuPath}/drafts`, {
    headers: { origin: adminOrigin }, data: { revision: before.revision, draft }
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  const workspace = await saved.json() as MenuWorkspace;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${adminOrigin}/operazioni/menu`);
  await page.getByLabel("Menu da modificare").selectOption(draft.id);
  const trigger = page.getByRole("button", { name: "Elimina bozza", exact: true });
  const dialog = page.getByRole("dialog", { name: `Eliminare ${draft.name}?` });
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await trigger.click();
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(element => element.matches(":modal"))).toBe(true);
    const bounds = await dialog.boundingBox();
    expect(bounds).not.toBeNull();
    expect(Math.abs(bounds!.x + bounds!.width / 2 - size.width / 2)).toBeLessThan(2);
    expect(Math.abs(bounds!.y + bounds!.height / 2 - size.height / 2)).toBeLessThan(2);
    await dialog.getByRole("button", { name: "Annulla", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  }
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const cancelled = await (await context.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
  expect(cancelled).toEqual(workspace);
  await trigger.click();
  await dialog.getByRole("button", { name: "Conferma eliminazione", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Menu da modificare")).toHaveValue("");
  await expect(page.getByLabel("Menu da modificare").locator(`option[value="${draft.id}"]`)).toHaveCount(0);
  const remaining = await (await context.request.get(`${adminOrigin}${menuPath}`)).json() as MenuWorkspace;
  expect(remaining.published).toEqual(before.published);
  expect(remaining.drafts).toEqual(before.drafts);
  await page.reload();
  await expect(page.getByLabel("Menu da modificare").locator(`option[value="${draft.id}"]`)).toHaveCount(0);
});
