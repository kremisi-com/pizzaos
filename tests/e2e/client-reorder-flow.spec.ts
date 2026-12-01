import { expect, test } from "@playwright/test";
import { pocOrigin } from "./poc-origins";
import { loginDemo } from "./demo-login";

test.beforeEach(async ({ context }) => { await loginDemo(context.request, pocOrigin("client")); });

test.describe("client reorder flow", () =>
{
  test("orders like last time and completes checkout from quick reorder", async ({ page }) =>
  {
    await page.goto(pocOrigin("client"));

    await expect(page.getByText("Ordina come l'ultima volta")).toBeVisible();

    await page.getByTestId("client-quick-reorder-button").click();

    await expect(page.getByText("Carrello aggiornato!")).toBeVisible();
    await page.getByRole("link", { name: "Vai al carrello" }).first().click();

    await expect(page.getByTestId("cart-checkout-link")).toBeVisible();
    await expect(page.getByText("Diavola Piccante")).toBeVisible();

    await page.getByTestId("cart-checkout-link").click();

    await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();

    await page.getByTestId("checkout-submit-button").click();

    await expect(page.getByRole("heading", { name: "Il tuo ordine è confermato" })).toBeVisible();
  });
});
