import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storeLogoImagePath } from "@pizzaos/domain";
import { StoreLogo } from "../features/identity";
import { OrderingCover } from "../features/menu/components/ordering-cover";
import { SignInScreen } from "../features/identity/components/sign-in-screen";
import { PoweredBy } from "../composition/powered-by";

const store = { id: "roma", name: "Roma Centro", logoImageId: "logo-roma" };
beforeEach(() => {
  window.history.replaceState({}, "", "/accesso");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ csrfToken: "local-test-csrf", enabled: false })));
});
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); });

describe("identità della sede nel client", () => {
  it("usa il percorso same-origin e il nome della sede come testo alternativo", () => {
    renderDom(<StoreLogo store={store} width={148} height={37} />);
    const image = domScreen.getByRole("img", { name: store.name });
    const source = image.getAttribute("src");
    expect(source).not.toBeNull();
    expect(new URL(source!, window.location.origin).href).toBe(new URL(storeLogoImagePath(store.id, store.logoImageId), window.location.origin).href);
    expect(image.getAttribute("width")).toBe("148");
    expect(image.getAttribute("height")).toBe("37");
  });

  it("mostra PizzaOS se il logo manca o il caricamento fallisce", () => {
    const view = renderDom(<StoreLogo width={148} height={37} />);
    expect(domScreen.getByRole("img", { name: "PizzaOS" })).toBeTruthy();
    view.rerender(<StoreLogo store={store} width={148} height={37} />);
    domFireEvent.error(domScreen.getByRole("img", { name: store.name }));
    expect(domScreen.getByRole("img", { name: "PizzaOS" })).toBeTruthy();
    view.rerender(<StoreLogo store={{ ...store, id: "milano", name: "Milano", logoImageId: "logo-milano" }} width={148} height={37} />);
    expect(domScreen.getByRole("img", { name: "Milano" })).toBeTruthy();
  });

  it("mostra il logo nella copertina mantenendo l'accesso al profilo", () => {
    renderDom(<OrderingCover store={store} profileHref="/ordina/profilo" />);
    expect(domScreen.getByRole("img", { name: store.name })).toBeTruthy();
    expect(domScreen.getByRole("link", { name: "Apri profilo" }).getAttribute("href")).toBe("/ordina/profilo");
  });

  it("usa il logo nell'accesso della sede e PizzaOS nell'accesso generico o demo", () => {
    const view = renderDom(<SignInScreen returnTo="/ordina" store={store} />);
    expect(domScreen.getByRole("img", { name: store.name })).toBeTruthy();
    view.rerender(<SignInScreen returnTo="/ordina" />);
    expect(domScreen.getByRole("img", { name: "PizzaOS" })).toBeTruthy();
    view.rerender(<SignInScreen returnTo="/ordina" store={store} demoOnly />);
    expect(domScreen.getByRole("img", { name: "PizzaOS" })).toBeTruthy();
    expect(domScreen.queryByRole("img", { name: store.name })).toBeNull();
  });

  it("presenta Powered by PizzaOS con link solo su PizzaOS in una nuova scheda", () => {
    renderDom(<PoweredBy />);
    const footer = domScreen.getByRole("contentinfo");
    expect(footer.textContent).toContain("Powered by PizzaOS");
    const link = domScreen.getByRole("link", { name: "PizzaOS" });
    expect(new URL(link.getAttribute("href")!).origin).toBe("https://www.pizzaos.app");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.textContent).toBe("PizzaOS");
  });
});
