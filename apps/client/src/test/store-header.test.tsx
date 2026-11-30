import { cleanupDom, renderDom } from "@pizzaos/testing";
import { afterEach, expect, it } from "vitest";
import { storeHeaderImagePath } from "@pizzaos/domain";
import { OrderingCover } from "../features/menu/components/ordering-cover";
afterEach(cleanupDom);
it("mantiene la copertina predefinita e mostra quella configurata per sede", () => {
  const store = { id: "roma", name: "Roma" };
  const view = renderDom(<OrderingCover store={store} />);
  const cover = view.container.firstElementChild as HTMLElement;
  expect(cover.style.backgroundImage).toBe("");
  view.rerender(<OrderingCover store={{ ...store, headerImageId: "copertina" }} />);
  expect(cover.style.backgroundImage).toContain(storeHeaderImagePath("roma", "copertina"));
  view.rerender(<OrderingCover store={{ ...store, id: "milano", headerImageId: null }} />);
  expect(cover.style.backgroundImage).toBe("");
});
