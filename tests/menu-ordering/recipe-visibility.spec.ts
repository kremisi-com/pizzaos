import { expect, test } from "@playwright/test";
import type { MenuWorkspace } from "@pizzaos/domain";

const adminOrigin = process.env.PIZZAOS_E2E_ADMIN_URL ?? "http://127.0.0.1:3732";
const clientOrigin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";
const menuPath = "/api/pilot/v1/pilot/stores/roma/menu-admin";

test("la spunta nasconde la ricetta nel menu solo dopo la pubblicazione", async ({ browser, page, context }) => {
  const operator = await browser.newContext();
  await operator.addCookies([{ name: "pizzaos-e2e-actor", value: "operator", url: adminOrigin }]);
  await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: clientOrigin }]);
  try {
    const initial = await operator.request.get(`${adminOrigin}${menuPath}`);
    expect(initial.ok()).toBe(true);
    const workspace = await initial.json() as MenuWorkspace;
    const draft = { ...workspace.published, id: "recipe-visible" };
    const saved = await operator.request.put(`${adminOrigin}${menuPath}/drafts`, {
      headers: { origin: adminOrigin }, data: { revision: workspace.revision, draft }
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    const published = await operator.request.post(`${adminOrigin}${menuPath}/publish`, {
      headers: { origin: adminOrigin }, data: { revision: (await saved.json() as MenuWorkspace).revision, draftId: draft.id }
    });
    expect(published.ok(), await published.text()).toBe(true);
    const editable = { ...draft, id: "recipe-hidden" };
    const next = await operator.request.put(`${adminOrigin}${menuPath}/drafts`, {
      headers: { origin: adminOrigin }, data: { revision: (await published.json() as MenuWorkspace).revision, draft: editable }
    });
    expect(next.ok(), await next.text()).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${clientOrigin}/ordina`);
    const card = page.getByRole("article").filter({ has: page.getByRole("button", { name: "Aggiungi Pizza", exact: true }) });
    await expect(card.getByText("Impasto", { exact: true })).toBeVisible();

    const admin = await operator.newPage();
    await admin.goto(`${adminOrigin}/operazioni/menu`);
    await admin.getByLabel("Menu da modificare").selectOption(editable.id);
    await admin.getByRole("button", { name: "Modifica Pizza", exact: true }).click();
    const checkbox = admin.getByRole("checkbox", { name: "visualizza ricetta nel menu" });
    await expect(checkbox).toBeChecked();
    const saving = admin.waitForResponse(response => response.request().method() === "PUT" && response.url().endsWith(`${menuPath}/drafts`));
    await checkbox.uncheck();
    expect((await saving).ok()).toBe(true);
    await admin.reload();
    await admin.getByLabel("Menu da modificare").selectOption(editable.id);
    await admin.getByRole("button", { name: "Modifica Pizza", exact: true }).click();
    await expect(checkbox).not.toBeChecked();
    await page.reload();
    await expect(card.getByText("Impasto", { exact: true })).toBeVisible();

    await admin.getByRole("button", { name: "Pubblica menu", exact: true }).click();
    const publishing = admin.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith(`${menuPath}/publish`));
    await admin.getByRole("button", { name: "Conferma pubblicazione", exact: true }).click();
    expect((await publishing).ok()).toBe(true);
    await page.reload();
    await expect(card.getByText("Impasto", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Aggiungi Pizza", exact: true }).click();
    await expect(page.getByRole("dialog").getByText("Ingredienti: Impasto", { exact: true })).toBeVisible();
  } finally {
    await operator.close();
  }
});
