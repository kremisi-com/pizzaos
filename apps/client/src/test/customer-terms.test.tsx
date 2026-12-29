import { cleanupDom, domScreen as screen, renderDom } from "@pizzaos/testing";
import { afterEach, describe, expect, it } from "vitest";
import TermsPage, { metadata } from "../../app/termini/page";

afterEach(cleanupDom);

describe("Termini pubblici del client", () => {
  it("distingue il venditore del modello di recesso dai contatti della piattaforma", () => {
    renderDom(<TermsPage />);
    const article = screen.getByRole("article");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(metadata.title);
    const model = article.querySelector("blockquote");
    expect(model?.textContent).toContain("AP di Prandoni Andrea");
    expect(model?.querySelector("a")?.getAttribute("href")).toBe("mailto:lapizzaspeciale@gmail.com");
    for (const address of ["info@pizzaos.app", "privacy@pizzaos.app"]) {
      for (const link of screen.getAllByRole("link", { name: address })) {
        expect(link.getAttribute("href")).toBe(`mailto:${address}`);
        expect(model?.contains(link)).toBe(false);
      }
    }
    const notice = screen.getByRole("link", { name: "informativa privacy PizzaOS" });
    expect(notice.getAttribute("href")).toBe("https://client.pizzaos.app/privacy/pizzaos.pdf");
    expect(notice.getAttribute("target")).toBe("_blank");
    expect(notice.getAttribute("rel")).toContain("noreferrer");
    expect(article.querySelector("form, input, button")).toBeNull();
  });

  it("distingue la disdetta dal recesso e preserva gli utilizzi pagati dopo la cancellazione", () => {
    renderDom(<TermsPage />);
    const section = (name: string) => {
      let node = screen.getByRole("heading", { level: 2, name }).nextElementSibling;
      const paragraphs: string[] = [];
      while (node && node.tagName !== "H2") {
        paragraphs.push(node.textContent ?? "");
        node = node.nextElementSibling;
      }
      return paragraphs.join(" ");
    };
    const plans = section("Abbonamenti e card prepagate");
    expect(plans).toMatch(/card prepagata.+senza rinnovo automatico/);
    expect(plans).toMatch(/30 giorni.+65-bis/);
    expect(plans).not.toMatch(/portafoglio|credito residuo/);
    expect(section("Recesso dagli acquisti online")).toMatch(/14 giorni.+54-bis.+Recedere dal contratto qui.+Conferma recesso.+ricevuta.+non conferma un rimborso/);
    expect(section("Preferenze e cancellazione")).toMatch(/coupon promozionali inutilizzati.+tutti gli utilizzi residui fino a esaurimento o scadenza/);
    expect(section("Assistenti digitali collegati")).toMatch(/ChatGPT prepara il carrello.+pagamento.+solo sul sito della sede/);
  });
});
