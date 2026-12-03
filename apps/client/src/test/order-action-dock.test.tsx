import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { OrderActionDock } from "../features/cart";

const original = Object.getOwnPropertyDescriptor(window, "visualViewport");
afterEach(() => {
  cleanupDom();
  vi.restoreAllMocks();
  if (original) Object.defineProperty(window, "visualViewport", original);
  else Reflect.deleteProperty(window, "visualViewport");
});
function fixture() {
  const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, scale: 1 });
  Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
  renderDom(<><label>Indirizzo<input /></label><OrderActionDock label="Totale" amount={800}>
    <button>Conferma e invia ordine</button>
  </OrderActionDock></>);
  return { viewport, dock: domScreen.getByRole("complementary", { name: "Riepilogo ordine" }) };
}
it("hides the action while typing with the keyboard open and restores it even with input focused", () => {
  const { viewport, dock } = fixture();
  domScreen.getByRole("textbox").focus();
  viewport.height = window.innerHeight - 360;
  viewport.dispatchEvent(new Event("resize"));
  expect(dock.dataset.keyboardOpen).toBe("true");
  // Selecting a suggestion can move focus before the keyboard animation finishes.
  domScreen.getByRole("textbox").blur();
  viewport.height += 10;
  viewport.dispatchEvent(new Event("resize"));
  expect(dock.dataset.keyboardOpen).toBe("true");
  viewport.height = window.innerHeight;
  viewport.dispatchEvent(new Event("resize"));
  expect(dock.dataset.keyboardOpen).toBe("false");
});
it("keeps actions for browser chrome changes, viewport resizes without editing, and pinch zoom", () => {
  const { viewport, dock } = fixture();
  viewport.height -= 60;
  viewport.dispatchEvent(new Event("resize"));
  expect(dock.dataset.keyboardOpen).toBe("false");
  viewport.height -= 300;
  viewport.dispatchEvent(new Event("resize"));
  expect(dock.dataset.keyboardOpen).toBe("false");
  viewport.scale = 2;
  domScreen.getByRole("textbox").focus();
  viewport.dispatchEvent(new Event("resize"));
  expect(dock.dataset.keyboardOpen).toBe("false");
});
it("removes viewport and focus listeners on unmount", () => {
  const { viewport } = fixture();
  const remove = vi.spyOn(viewport, "removeEventListener");
  const removeFocus = vi.spyOn(document, "removeEventListener");
  domFireEvent.focus(domScreen.getByRole("textbox"));
  cleanupDom();
  expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
  expect(removeFocus).toHaveBeenCalledWith("focusin", expect.any(Function));
});
