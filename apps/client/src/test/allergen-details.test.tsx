import { beforeEach, describe, expect, it } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { PizzaFoodDetails } from "../features/customization/components/pizza-food-details";

beforeEach(() => {
  cleanupDom();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
});

describe("dettaglio allergeni della composizione", () => {
  it("omette icone e comando quando non sono dichiarati allergeni", () => {
    renderDom(<PizzaFoodDetails productName="Pizza" composition={{ ingredients: [], contains: [], mayContain: [] }} />);
    expect(domScreen.queryByRole("button", { name: "Allergeni" })).toBeNull();
    expect(domScreen.queryByRole("group")).toBeNull();
  });

  it("mostra anche una composizione con sole possibili tracce, senza dichiararle presenti", () => {
    renderDom(<PizzaFoodDetails productName="Pizza" composition={{ ingredients: [], contains: [], mayContain: ["Sesamo", "Soia"] }} />);
    domFireEvent.click(domScreen.getByRole("button", { name: "Allergeni" }));
    const details = domScreen.getByRole("dialog", { name: "Allergeni" });
    expect(Array.from(details.querySelectorAll("li"), row => row.textContent)).toEqual([
      "🌱SesamoPuò contenere", "🫘SoiaPuò contenere"
    ]);
  });

  it("mantiene il nome testuale anche per una dichiarazione priva di icona conosciuta", () => {
    renderDom(<PizzaFoodDetails productName="Pizza" composition={{ ingredients: [], contains: ["Dichiarazione aggiuntiva"], mayContain: [] }} />);
    domFireEvent.click(domScreen.getByRole("button", { name: "Allergeni" }));
    expect(domScreen.getByRole("heading", { name: "Dichiarazione aggiuntiva" })).toBeTruthy();
    expect(domScreen.getByRole("dialog", { name: "Allergeni" }).querySelector("li")?.textContent).toBe("❓Dichiarazione aggiuntivaContiene");
  });
});
