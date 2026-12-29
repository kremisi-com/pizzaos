import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PoweredBy } from "../composition/powered-by";

describe("attribuzione del footer PizzaOS", () => {
  it("nella Sandbox torna alla landing isolata senza parametri di attribuzione", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(<PoweredBy demo sandbox />);
    expect(container.querySelector("a")?.href).toBe("https://sandbox.pizzaos.app/");
  });

  it("apre la landing canonica con la provenienza della sede e conserva il referrer", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToStaticMarkup(<PoweredBy source="roma.pizzaos.app" />);
    const link = container.querySelector("a")!;
    const destination = new URL(link.href);
    expect(destination.origin).toBe("https://www.pizzaos.app");
    expect(Object.fromEntries(destination.searchParams)).toEqual({
      utm_source: "roma.pizzaos.app", utm_medium: "referral", utm_campaign: "powered_by", utm_content: "client_footer",
    });
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(link.getAttribute("referrerPolicy")).toBe("strict-origin-when-cross-origin");
    expect(container.textContent).toBe("Powered by PizzaOS");
  });

  it("separa la demo dalla sede e usa una provenienza generica senza sede", () => {
    for (const [props, expected] of [[{ source: "roma.pizzaos.app", demo: true }, "client_demo"], [{}, "client"]] as const) {
      const container = document.createElement("div");
      container.innerHTML = renderToStaticMarkup(<PoweredBy {...props} />);
      expect(new URL(container.querySelector("a")!.href).searchParams.get("utm_source")).toBe(expected);
    }
  });
});
