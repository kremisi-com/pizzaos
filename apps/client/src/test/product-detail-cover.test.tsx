import { afterEach, expect, it, vi } from "vitest";
import type { IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWithin, renderDom } from "@pizzaos/testing";
import { MenuLineEditor } from "../features/menu";

const child: IndividualProduct = { id: "bibita", name: "Bibita", description: "Fresca", priceCents: 200,
  available: true, ingredients: {}, allergens: [], options: [], imageId: "foto-bibita" };
const products: IndividualProduct[] = [
  { ...child, id: "pizza", name: "Pizza", pizza: { kind: "taste", sourceId: "pizza", defaultSelections: [],
    previewImages: [{ doughId: "classico", baseId: "rossa", imagePath: "/anteprima.png" }] } },
  { ...child, id: "panino", name: "Panino", productType: "sandwich" },
  child,
  ...(["box", "meal"] as const).map(productType => ({ ...child, id: productType, name: productType, productType,
    meal: { steps: [{ id: "bibita", name: "Bibita", min: 1, max: 1, alternatives: [{ productId: child.id, priceCents: 0 }] }] } }))
];
const store: IndividualStore = { id: "sede", name: "Sede", latitude: 0, longitude: 0, acceptingOrders: true,
  ingredients: [], slots: [], deliveryBands: [], products };
afterEach(cleanupDom);

it.each(products)("mostra solo la foto pubblicata nel dettaglio $name, anche in modifica", product => {
  const line: IndividualLine = { productId: product.id, quantity: 2, optionIds: [], notes: "Fresca" };
  renderDom(<MenuLineEditor store={store} product={product} line={line} avoid={[]} onSave={vi.fn()} />);
  domFireEvent.click(domScreen.getByRole("button", { name: `Modifica ${product.name}` }));
  const dialog = domScreen.getByRole("dialog", { name: product.name });
  const image = dialog.querySelector("img");
  expect(image?.getAttribute("src")).toContain("/api/pilot/v1/pilot/stores/sede/menu-images/foto-bibita");
  expect(image?.getAttribute("alt")).toBe("");
  const title = domWithin(dialog).getByRole("heading", { name: product.name });
  expect(image!.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  domFireEvent.error(image!);
  expect(dialog.querySelector("img")).toBeNull();
  if (product.id === "bibita") expect(domWithin(dialog).queryByRole("textbox")).toBeNull();
  else expect(domWithin(dialog).getByDisplayValue("Fresca")).toBeTruthy();
  domFireEvent.click(domWithin(dialog).getByRole("button", { name: "Chiudi personalizzazione" }));
  expect(domScreen.queryByRole("dialog")).toBeNull();
});

it.each(products)("non aggiunge copertine o anteprime quando $name non ha una foto", product => {
  renderDom(<MenuLineEditor store={{ ...store, products: store.products.map(item => item.id === product.id ? { ...item, imageId: undefined } : item) }} product={{ ...product, imageId: undefined }} avoid={[]} onSave={vi.fn()} />);
  domFireEvent.click(domScreen.getByRole("button", { name: `Personalizza ${product.name}` }));
  expect(domScreen.getByRole("dialog", { name: product.name }).querySelector("img")).toBeNull();
});

it.each(["box", "meal"])("la scelta interna di %s usa la foto del prodotto scelto", id => {
  const product = products.find(item => item.id === id)!;
  renderDom(<MenuLineEditor store={{ ...store, products: store.products.map(item => item.id === product.id ? { ...item, imageId: undefined } : item) }} product={{ ...product, imageId: undefined }} avoid={[]} onSave={vi.fn()} />);
  domFireEvent.click(domScreen.getByRole("button", { name: `Personalizza ${product.name}` }));
  domFireEvent.click(domWithin(domScreen.getByRole("dialog", { name: product.name })).getByRole(id === "box" ? "checkbox" : "radio", { name: /Bibita/ }));
  domFireEvent.click(domScreen.getByRole("button", { name: /Personalizza Scelta/i }));
  const nested = domScreen.getByRole("dialog", { name: "Bibita" });
  expect(nested.querySelector("img")?.getAttribute("src")).toContain("/menu-images/foto-bibita");
  expect(domWithin(nested).getByRole("button", { name: id === "box" ? "Aggiungi alla box" : "Aggiungi al menu" })).toBeTruthy();
});
