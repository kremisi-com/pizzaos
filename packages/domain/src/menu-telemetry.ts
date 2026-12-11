import type { IndividualStore } from "./individual-ordering";

export const menuTelemetryEventLimit = 30;

export interface MenuTelemetryCell {
  sectionId: string;
  productId: string;
  /** Zero-based card position within its rendered section. */
  position: number;
}

export interface MenuTelemetryEvent extends MenuTelemetryCell {
  kind: "impression" | "click";
}

export interface MenuTelemetryBatch {
  menuId: string;
  layoutRevision: string;
  events: MenuTelemetryEvent[];
}

/** A structural location on the published grid, independent of screen and cursor coordinates. */
export function menuTelemetryLayout(store: Pick<IndividualStore, "menu" | "products">) {
  if (!store.menu || store.products.some(product => product.goldenOnly)) return null;
  const standalone = new Set(store.products.filter(product => product.standaloneAvailable !== false).map(product => product.id));
  const cells = store.menu.sections.filter(section => !section.hidden).flatMap(section =>
    section.productIds.filter(productId => standalone.has(productId)).map((productId, position) => ({
      sectionId: section.id, productId, position,
    })));
  const menuId = store.menu.id;
  const key = JSON.stringify([menuId, cells.map(({ sectionId, productId, position }) => [sectionId, productId, position])]);
  return { menuId, cells, key };
}

export async function menuTelemetryLayoutRevision(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}

export interface MenuTelemetryApi {
  send(storeId: string, batch: MenuTelemetryBatch): Promise<void>;
}
