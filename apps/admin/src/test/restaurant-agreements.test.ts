import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const directory = resolve(dirname(fileURLToPath(import.meta.url)), "../../public/accordi");
const files = ["condizioni.html", "trattamento.html", "privacy.html"];

function readDocument(file: string) {
  const html = readFileSync(resolve(directory, file), "utf8");
  return new DOMParser().parseFromString(html, "text/html");
}

describe("Documenti per la pizzeria senza sessione", () => {
  it("mantiene coerenti i due atti sulle modifiche e sui diritti pagati dopo la cancellazione", () => {
    const terms = readDocument("condizioni.html");
    const agreement = readDocument("trattamento.html");
    const changes = terms.querySelector("#modifiche + p")!.textContent!;
    expect(changes).toMatch(/30 giorni.*legge.*nuova accettazione.*SuperAdmin.*non comporta un blocco automatico/);
    expect(agreement.querySelector("#parti")?.parentElement?.textContent).toContain(changes);

    const reference = terms.querySelector('a[href="trattamento.html#cancellazione"]')!;
    const instructions = agreement.querySelector("#cancellazione")!.parentElement!;
    for (const section of [reference.parentElement!, instructions]) {
      expect(section.textContent).toMatch(/tutti gli utilizzi pagati delle card fino a esaurimento o scadenza/);
    }
    const steps = Array.from(instructions.querySelectorAll("ol li"), step => step.textContent);
    expect(steps).toEqual([
      expect.stringMatching(/solo i dati di una sede.*invariati/),
      expect.stringMatching(/coupon promozionali.*conferma esplicita/),
      expect.stringMatching(/Disattivare i rinnovi.*periodi già pagati/),
      expect.stringMatching(/ordini aperti.*completare la cancellazione/),
    ]);
  });

  it.each(files)("%s è leggibile senza eseguire codice o raccogliere un’adesione", (file) => {
    const page = readDocument(file);
    expect(page.documentElement.lang).toBe("it");
    expect(page.querySelectorAll("main h1")).toHaveLength(1);
    expect(page.title).toContain(page.querySelector("h1")!.textContent);
    expect(page.querySelector("form, input, button, script, iframe, [hidden], details, meta[http-equiv]")).toBeNull();
    expect(page.querySelector("main aside h2")?.textContent).toMatch(/prima dell’uso reale/);
    expect(page.querySelector('main a[href="mailto:privacy@pizzaos.app"]')).not.toBeNull();
    expect(page.querySelector('link[rel="stylesheet"]')?.getAttribute("href")).toBe("accordi.css");
    const nav = page.querySelector("header nav")!;
    expect(nav.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(file);
    expect(Array.from(nav.querySelectorAll("a"), link => link.getAttribute("href"))).toEqual(files);
  });

  it.each(files)("%s collega sezioni e allegati raggiungibili anche da altre pagine", (file) => {
    const page = readDocument(file);
    const ids = Array.from(page.querySelectorAll("[id]"), element => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    const headings = Array.from(page.querySelectorAll("main section h2"), heading => heading.id);
    expect(headings.length).toBeGreaterThan(0);
    expect(Array.from(page.querySelectorAll("main nav a"), link => link.getAttribute("href")))
      .toEqual(headings.map(id => "#" + id));
    for (const link of page.querySelectorAll("a")) {
      const href = link.getAttribute("href")!;
      expect(link.textContent?.trim()).toBeTruthy();
      if (href.startsWith("mailto:") || href.startsWith("https://")) continue;
      const [target, fragment] = href.split("#");
      expect(files).toContain(target || file);
      if (fragment) expect(readDocument(target || file).getElementById(fragment)).not.toBeNull();
    }
  });
});
