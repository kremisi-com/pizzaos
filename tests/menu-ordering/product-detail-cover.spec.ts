import { expect, test } from "./fixture";
import type { IndividualProduct, IndividualStore } from "@pizzaos/domain";

const origin = process.env.PIZZAOS_E2E_CLIENT_URL ?? "http://127.0.0.1:3731";

for (const width of [390, 1280]) {
  test(`copertine prodotto, scelte interne e fallback a ${width}px`, async ({ page, context }, testInfo) => {
    await context.addCookies([{ name: "pizzaos-e2e-actor", value: "alice", url: origin }]);
    const child: IndividualProduct = { id: "bibita", name: "Bibita", description: "Fresca", available: true,
      priceCents: 200, ingredients: {}, allergens: [], options: [], imageId: "foto-bibita" };
    const products: IndividualProduct[] = [child,
      { ...child, id: "pizza", name: "Pizza", pizza: { kind: "taste", sourceId: "pizza", defaultSelections: [] } },
      { ...child, id: "panino", name: "Panino", productType: "sandwich" },
      ...(["box", "meal"] as const).map(productType => ({ ...child, id: productType,
        name: productType === "box" ? "Box" : "Menu completo", productType,
        meal: { steps: [{ id: "bibita", name: "Bibita", min: 1, max: 1, alternatives: [{ productId: child.id, priceCents: 0 }] }] } })),
      { ...child, id: "senza-foto", name: "Senza foto", imageId: undefined },
      { ...child, id: "foto-assente", name: "Foto assente", imageId: "inesistente" }
    ];
    // Isolate presentation from publication and quote behavior, covered by the consistency suite.
    await page.route("**/api/pilot/v1/pilot/stores/roma", async route => {
      const response = await route.fetch();
      const store = await response.json() as IndividualStore;
      await route.fulfill({ response, json: { ...store, products, menu: { id: "copertine", name: "Menu", products,
        sections: [{ id: "prodotti", name: "Prodotti", productIds: products.map(product => product.id) }] } } });
    });
    await page.route("**/menu-images/foto-bibita", route => route.fulfill({ status: 200,
      contentType: "image/png", path: "apps/client/public/images/pizza/rossa-classica.png" }));
    await page.route("**/menu-images/inesistente", route => route.fulfill({ status: 404, body: "" }));
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${origin}/ordina?sede=roma`);
    for (const product of products) {
      await page.getByRole("button", { name: `Aggiungi ${product.name}`, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: product.name, exact: true });
      const photo = dialog.locator('img[src*="/menu-images/"]');
      if (!product.imageId || product.imageId === "inesistente") {
        await expect(photo).toHaveCount(0);
      } else {
        await expect(photo).toBeVisible();
        await expect.poll(() => photo.evaluate(element => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
        await expect(photo).toHaveCSS("object-fit", "cover");
        const imageBox = await photo.boundingBox();
        const titleBox = await dialog.getByRole("heading", { name: product.name, exact: true }).boundingBox();
        expect(imageBox).not.toBeNull();
        expect(titleBox!.y).toBeGreaterThan(imageBox!.y);
        expect(imageBox!.y).toBeGreaterThanOrEqual(0);
        expect(imageBox!.height).toBeGreaterThanOrEqual(180);
        expect(imageBox!.width).toBeLessThanOrEqual(width);
        if (product.id === "pizza") await dialog.screenshot({ path: testInfo.outputPath(`copertina-${width}.png`) });
        if (product.productType === "box" || product.productType === "meal") {
          if (product.productType === "box") await dialog.getByRole("checkbox", { name: "Bibita" }).click();
          else await dialog.getByRole("radiogroup", { name: "Bibita" }).getByText("Bibita", { exact: true }).click();
          if (product.productType === "box") await dialog.getByRole("button", { name: /Personalizza Scelta/ }).click();
          const nested = page.getByRole("dialog", { name: "Bibita", exact: true });
          await expect(nested.locator('img[src*="/menu-images/foto-bibita"]')).toBeVisible();
          await page.keyboard.press("Escape");
        }
      }
      await expect(dialog.getByRole("button", { name: "Chiudi personalizzazione" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
  });
}
