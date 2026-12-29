import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PlatformEnvironment } from "../features/restaurant-onboarding/platform-environment";

it("mostra l’ingresso alla demo solo con Pilot verificato e abilitazione esplicita", () => {
  const menu = document.createElement("div");
  menu.innerHTML = renderToStaticMarkup(<PlatformEnvironment target="pilot" />);
  expect(menu.querySelector("a")).toBeNull();
  menu.innerHTML = renderToStaticMarkup(<PlatformEnvironment target="production" sandboxAvailable />);
  expect(menu.querySelector("a")).toBeNull();
  menu.innerHTML = renderToStaticMarkup(<PlatformEnvironment target="pilot" sandboxAvailable />);
  const links = menu.querySelectorAll("a");
  expect(links).toHaveLength(1);
  expect(links[0].href).toBe("https://sandbox.pizzaos.app/");
  expect(links[0].rel).toContain("noreferrer");
  expect(menu.querySelector("li:last-child")?.textContent).toContain("Non attivo");
});
