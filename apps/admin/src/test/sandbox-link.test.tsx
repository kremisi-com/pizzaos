import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PlatformEnvironment } from "../features/restaurant-onboarding/platform-environment";

it("da Sandbox propone solo il ritorno alla dashboard Pilot senza invito", () => {
  const menu = document.createElement("div");
  menu.innerHTML = renderToStaticMarkup(<PlatformEnvironment target="sandbox" operational sandboxAvailable />);
  const links = menu.querySelectorAll("a");
  expect(links).toHaveLength(1);
  expect(links[0].href).toBe("https://admin.pilot.pizzaos.app/piattaforma");
  expect(links[0].relList.contains("noreferrer")).toBe(true);
  expect(menu.querySelector("button")).toBeNull();
  expect(menu.querySelector("[aria-current]")?.textContent).toContain("Sandbox");
  expect(menu.querySelector("li:last-child")?.textContent).toContain("Non attivo");
});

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

it("collega la Produzione solo dopo l'abilitazione, senza sessione o parametri", () => {
  vi.stubEnv("NEXT_PUBLIC_PIZZAOS_PRODUCTION_AVAILABLE", "true");
  try {
    for (const target of ["pilot", "sandbox", "production"] as const) {
      const menu = document.createElement("div");
      menu.innerHTML = renderToStaticMarkup(<PlatformEnvironment target={target} />);
      const link = menu.querySelector<HTMLAnchorElement>("li:last-child a");
      if (target === "production") expect(link).toBeNull();
      else {
        expect(link?.href).toBe("https://admin.pizzaos.app/piattaforma");
        expect(link?.relList.contains("noreferrer")).toBe(true);
      }
    }
  } finally { vi.unstubAllEnvs(); }
});
