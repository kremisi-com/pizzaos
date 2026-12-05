import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanupDom, domScreen, renderDom } from "@pizzaos/testing";
import { PizzaLoading } from "../features/loading";

afterEach(cleanupDom);

describe("caricamento condiviso del client", () => {
  it("annuncia il messaggio del chiamante senza controlli o immagini accessibili ridondanti", () => {
    renderDom(<PizzaLoading label="Caricamento del carrello…" />);
    expect(domScreen.getAllByRole("status")).toHaveLength(1);
    expect(domScreen.getByRole("status").textContent).toBe("Caricamento del carrello…");
    expect(domScreen.queryByRole("img")).toBeNull();
    expect(domScreen.queryByRole("button")).toBeNull();
    expect(domScreen.queryByRole("progressbar")).toBeNull();
  });

  it("è disponibile nel markup server anche prima dell'idratazione", () => {
    const markup = renderToStaticMarkup(<PizzaLoading label="Caricamento del menu…" />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain("Caricamento del menu…");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain("<canvas");
  });

  it("rimuove l'attesa quando il chiamante rende i dati e conserva il messaggio nella variante compatta", () => {
    const view = renderDom(<PizzaLoading compact label="Caricamento coupon…" />);
    expect(domScreen.getByRole("status").textContent).toBe("Caricamento coupon…");
    view.rerender(<p>Coupon disponibili</p>);
    expect(domScreen.queryByRole("status")).toBeNull();
    expect(domScreen.getByText("Coupon disponibili")).toBeTruthy();
  });
});
