import { afterEach, describe, expect, it } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import type { IndividualStore } from "@pizzaos/domain";
import { OrderingCover } from "../features/menu/components/ordering-cover";
import { StoreInformationScreen } from "../features/store-information";

const store: IndividualStore = {
  id: "roma", name: "Roma Centro", address: "Via Roma 12", latitude: 41.9, longitude: 12.5,
  contactPhone: "0612345678", contactEmail: "roma@example.test", acceptingOrders: false,
  ingredients: [], products: [], slots: [], deliveryBands: [],
  publicInformation: {
    notice: "Ingresso dal cortile", websiteUrl: "https://example.test/menu", facebookUrl: "https://facebook.com/example",
    instagramUrl: "https://instagram.com/example", allergenNotice: "Chiedere al personale per il glutine",
    services: "Accesso senza gradini", paymentMethods: "Carte e contanti",
  },
  openingHours: [{ weekday: 1, windows: [{ startMinute: 720, endMinute: 840 }, { startMinute: 1140, endMinute: 1380 }] },
    ...[2, 3, 4, 5, 6, 7].map(weekday => ({ weekday, windows: [] }))],
};
afterEach(cleanupDom);

describe("informazioni pubbliche della sede", () => {
  it.each([null, { x: 0, y: 1, zoom: 2 }])("mantiene il logo associato al menu con riempimento, sfondo e ritaglio condivisi (%j)", logoCrop => {
    const identity = { ...store, logoImageId: "logo-roma", logoBackgroundColor: "#112233", logoCrop };
    const view = renderDom(<OrderingCover store={identity} />);
    const menuLogo = domScreen.getByRole<HTMLImageElement>("img", { name: store.name });
    const source = menuLogo.getAttribute("src");
    const presentation = menuLogo.getAttribute("style");
    view.rerender(<StoreInformationScreen store={identity} />);
    const informationLogo = domScreen.getByRole<HTMLImageElement>("img", { name: store.name });
    expect(informationLogo.getAttribute("src")).toBe(source);
    expect(informationLogo.getAttribute("style")).toBe(presentation);
    expect(informationLogo.style.objectFit).toBe("cover");
    expect(informationLogo.parentElement?.style.backgroundColor).toBe("rgb(17, 34, 51)");
    expect(informationLogo.parentElement?.parentElement?.style.backgroundColor).toBe("rgb(17, 34, 51)");
  });

  it.each(["/accesso", "/ordina/profilo"])("offre informazioni dalla copertina con profilo %s", profileHref => {
    renderDom(<OrderingCover store={store} profileHref={profileHref} />);
    const information = domScreen.getByRole("link", { name: "Informazioni sul locale" });
    expect(information.getAttribute("href")).toBe("/ordina/informazioni?sede=roma");
    const profile = domScreen.getByRole("link", { name: "Apri profilo" });
    expect(information.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("mostra il fallback PizzaOS completo se il logo manca o non si carica", () => {
    const view = renderDom(<StoreInformationScreen store={store} />);
    const fallback = domScreen.getByRole<HTMLImageElement>("img", { name: "PizzaOS" });
    const source = fallback.getAttribute("src");
    expect(fallback.style.objectFit).not.toBe("cover");
    view.rerender(<StoreInformationScreen store={{ ...store, logoImageId: "logo-roma" }} />);
    domFireEvent.error(domScreen.getByRole("img", { name: store.name }));
    const failedFallback = domScreen.getByRole<HTMLImageElement>("img", { name: "PizzaOS" });
    expect(failedFallback.getAttribute("src")).toBe(source);
    expect(failedFallback.style.objectFit).not.toBe("cover");
  });

  it("non espone informazioni reali dalla copertina demo senza sede", () => {
    renderDom(<OrderingCover />);
    expect(domScreen.queryByRole("link", { name: "Informazioni sul locale" })).toBeNull();
  });

  it("presenta dati salvati e destinazioni dei contatti", () => {
    renderDom(<StoreInformationScreen store={store} />);
    expect(domScreen.getByRole("heading", { name: store.name })).toBeTruthy();
    for (const value of [store.address!, "Ingresso dal cortile", "Accesso senza gradini", "Carte e contanti"]) {
      expect(domScreen.getByText(value)).toBeTruthy();
    }
    expect(domScreen.getByRole("link", { name: /chiama/i }).getAttribute("href")).toBe("tel:0612345678");
    expect(document.querySelector('a[href="mailto:roma@example.test"]')).toBeTruthy();
    expect(domScreen.getByRole("link", { name: /facebook/i }).getAttribute("href")).toBe(store.publicInformation!.facebookUrl);
    expect(domScreen.getByRole("link", { name: /instagram/i }).getAttribute("href")).toBe(store.publicInformation!.instagramUrl);
    expect(domScreen.getByRole("link", { name: /sito/i }).getAttribute("href")).toBe(store.publicInformation!.websiteUrl);
    expect(domScreen.getByRole("link", { name: /indicazioni/i }).getAttribute("href")).toMatch(/41\.9.*12\.5/);
    expect(domScreen.getByRole("link", { name: /ordina/i }).getAttribute("href")).toContain("/ordina");
    const allergens = domScreen.getByText("Allergeni", { exact: false });
    domFireEvent.click(allergens);
    expect(domScreen.getByText("Chiedere al personale per il glutine")).toBeTruthy();
  });

  it("presenta finestre, giorni chiusi e ordinazione disabilitata separatamente", () => {
    renderDom(<StoreInformationScreen store={store} />);
    expect(domScreen.getByText(/lunedì/i)).toBeTruthy();
    expect(document.body.textContent).toMatch(/12:00\s*[-–—]\s*14:00/);
    expect(document.body.textContent).toMatch(/19:00\s*[-–—]\s*23:00/);
    expect(domScreen.getAllByText(/chiuso/i).length).toBeGreaterThan(0);
    expect(document.body.textContent).toMatch(/ordini.*(?:sospesi|disabilitati|non disponibili)|non.*accett.*ordini/i);
    expect(document.body.textContent).not.toMatch(/capacità|revisione/i);
  });

  it("non inventa contatti, orari o informazioni mancanti e tratta il testo come testo semplice", () => {
    const minimal = { ...store, contactPhone: undefined, contactEmail: undefined, address: undefined,
      openingHours: undefined, publicInformation: { notice: "<b>Avviso semplice</b>" } };
    renderDom(<StoreInformationScreen store={minimal} />);
    expect(domScreen.getByText("<b>Avviso semplice</b>")).toBeTruthy();
    expect(document.querySelector("b")).toBeNull();
    expect(domScreen.queryByRole("link", { name: /chiama|facebook|instagram|sito/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(/19:00|12:00/);
    expect(domScreen.queryByText(/^Allergeni$/)).toBeNull();
  });
});
