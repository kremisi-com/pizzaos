import { act } from "react";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoreLogoCrop } from "@pizzaos/domain";
import { StoreLogo } from "../features/identity";
import { OrderingCover } from "../features/menu/components/ordering-cover";
import { SignInScreen } from "../features/identity/components/sign-in-screen";

const identity = { id: "roma", name: "Roma Centro", logoImageId: "logo-roma", logoBackgroundColor: "#112233" };
const crop: StoreLogoCrop = { x: .5, y: .5, zoom: 2 };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState({}, "", "/accesso");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ csrfToken: "local-test-csrf", enabled: false })));
});
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); });

function imageLayers(image: HTMLElement, container: HTMLElement): HTMLElement[] {
  const layers: HTMLElement[] = [];
  for (let layer: HTMLElement | null = image; layer && layer !== container; layer = layer.parentElement) layers.push(layer);
  return layers;
}

function geometry(image: HTMLElement, container: HTMLElement) {
  // Rendering may apply geometry to the image or its frame; inspect the complete painted chain.
  return imageLayers(image, container).map(layer => {
    const style = getComputedStyle(layer);
    return { inline: layer.getAttribute("style"), width: style.width, height: style.height,
      transform: style.transform, objectFit: style.objectFit, objectPosition: style.objectPosition,
      left: style.left, top: style.top, overflow: style.overflow };
  });
}

async function decodedLogo() {
  const image = domScreen.getByRole<HTMLImageElement>("img", { name: identity.name });
  Object.defineProperties(image, { naturalWidth: { configurable: true, value: 1600 }, naturalHeight: { configurable: true, value: 900 } });
  await act(async () => { domFireEvent.load(image); });
  return image;
}

function expectBackground(image: HTMLElement, container: HTMLElement) {
  expect(imageLayers(image, container).some(layer => getComputedStyle(layer).backgroundColor === "rgb(17, 34, 51)")).toBe(true);
  expect(getComputedStyle(image).filter === "" || getComputedStyle(image).filter === "none").toBe(true);
}

describe("presentazione pubblica del logo", () => {
  it("mostra il colore della sede dietro il logo della copertina e applica il crop salvato", async () => {
    const view = renderDom(<OrderingCover store={{ ...identity, logoCrop: null }} profileHref="/ordina/profilo" />);
    const initial = await decodedLogo();
    expectBackground(initial, view.container);
    const before = geometry(initial, view.container);
    view.rerender(<OrderingCover store={{ ...identity, logoCrop: { x: 0, y: 1, zoom: 2 } }} profileHref="/ordina/profilo" />);
    const cropped = await decodedLogo();
    expectBackground(cropped, view.container);
    expect(geometry(cropped, view.container)).not.toEqual(before);
    expect(domScreen.getByRole("link", { name: "Apri profilo" }).getAttribute("href")).toBe("/ordina/profilo");
  });

  it.each([
    { x: 0, y: .5, zoom: 2 }, { x: .5, y: 1, zoom: 2 }, { x: .5, y: .5, zoom: 3 },
  ])("applica ciascun parametro del crop anche con fit contain (%j)", async changed => {
    const view = renderDom(<StoreLogo store={{ ...identity, logoCrop: crop }} width={184} height={63} fit="contain" />);
    const before = geometry(await decodedLogo(), view.container);
    view.rerender(<StoreLogo store={{ ...identity, logoCrop: changed }} width={184} height={63} fit="contain" />);
    const image = await decodedLogo();
    expect(geometry(image, view.container)).not.toEqual(before);
    expectBackground(image, view.container);
  });

  it("applica colore e ritaglio nell'accesso ordinario sul dominio della sede", async () => {
    const view = renderDom(<SignInScreen returnTo="/ordina" store={{ ...identity, logoCrop: null }} />);
    const uncropped = await decodedLogo();
    expectBackground(uncropped, view.container);
    const before = geometry(uncropped, view.container);
    view.rerender(<SignInScreen returnTo="/ordina" store={{ ...identity, logoCrop: { x: 0, y: 1, zoom: 2 } }} />);
    const cropped = await decodedLogo();
    expectBackground(cropped, view.container);
    expect(geometry(cropped, view.container)).not.toEqual(before);
    expect(domScreen.getByRole("heading", { name: "Accedi e continua" })).toBeTruthy();
  });

  it("riempie lo spazio libero con il blu predefinito se il colore è assente", async () => {
    renderDom(<StoreLogo store={{ ...identity, logoBackgroundColor: null, logoCrop: { x: .5, y: .5, zoom: .25 } }} width={184} height={63} />);
    const image = await decodedLogo();
    expect(getComputedStyle(image.parentElement!).backgroundColor).toBe("rgb(10, 56, 79)");
  });

  it("usa la presentazione completa di PizzaOS quando il logo manca o fallisce anche con fit cover", async () => {
    const view = renderDom(<StoreLogo width={184} height={63} fit="cover" />);
    const fallback = domScreen.getByRole<HTMLImageElement>("img", { name: "PizzaOS" });
    const fallbackSource = fallback.getAttribute("src");
    const fallbackGeometry = geometry(fallback, view.container);
    expect(getComputedStyle(fallback).objectFit).not.toBe("cover");
    view.rerender(<StoreLogo store={{ ...identity, logoCrop: { x: 0, y: 1, zoom: 5 } }} width={184} height={63} fit="cover" />);
    domFireEvent.error(await decodedLogo());
    const failedFallback = domScreen.getByRole<HTMLImageElement>("img", { name: "PizzaOS" });
    expect(failedFallback.getAttribute("src")).toBe(fallbackSource);
    expect(geometry(failedFallback, view.container)).toEqual(fallbackGeometry);
    expect(domScreen.queryByRole("img", { name: identity.name })).toBeNull();
  });

  it("l'accesso demo conserva PizzaOS anche quando riceve colore e crop della sede", async () => {
    await act(async () => { renderDom(<SignInScreen returnTo="/ordina" store={{ ...identity, logoCrop: crop }} demoOnly />); });
    const fallback = domScreen.getByRole<HTMLImageElement>("img", { name: "PizzaOS" });
    expect(getComputedStyle(fallback).objectFit).not.toBe("cover");
    expect(domScreen.queryByRole("img", { name: identity.name })).toBeNull();
  });
});
