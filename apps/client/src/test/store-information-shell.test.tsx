import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type { IndividualStore } from "@pizzaos/domain";
import { StoreInformationShell } from "../composition/store-information-shell";
import { StoreInformationScreen } from "../features/store-information";
import { OrderingCover } from "../features/menu/components/ordering-cover";

const first: IndividualStore = { id: "roma", name: "Sede Roma", latitude: 41.9, longitude: 12.5,
  acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [] };
const second: IndividualStore = { ...first, id: "napoli", name: "Sede Napoli", publicInformation: { notice: "Ingresso Napoli" } };
const storesPath = "/api/pilot/v1/pilot/stores";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}

function http(stores: IndividualStore[] = [first, second]) {
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(input instanceof Request ? input.url : String(input), window.location.origin).pathname;
    if (path === storesPath) return Response.json(stores);
    const selected = stores.find(store => path === `${storesPath}/${store.id}`);
    if (selected) return Response.json(selected);
    return Response.json({ code: "not_found", message: "Sede non trovata" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState({}, "", "/ordina/informazioni");
  window.localStorage.clear();
});
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("composizione pubblica informazioni della sede", () => {
  it("mostra il caricamento in attesa dell'elenco pubblico", async () => {
    const pending = deferred<Response>();
    const fetch = http();
    fetch.mockImplementationOnce(() => pending.promise);
    renderDom(<StoreInformationShell />);
    expect(domScreen.getByText(/caricamento|caricando/i)).toBeTruthy();
    await act(async () => pending.resolve(Response.json([first])));
    expect(await domScreen.findByRole("heading", { name: first.name })).toBeTruthy();
  });

  it("sceglie la sede esplicita anche quando non è la prima restituita", async () => {
    const fetch = http();
    renderDom(<StoreInformationShell storeId="napoli" />);
    expect(await domScreen.findByRole("heading", { name: second.name })).toBeTruthy();
    expect(domScreen.getByText("Ingresso Napoli")).toBeTruthy();
    expect(domScreen.queryByRole("heading", { name: first.name })).toBeNull();
    const paths = fetch.mock.calls.map(([input]) => String(input));
    expect(paths.some(path => path.includes(`${storesPath}/napoli`))).toBe(true);
    expect(paths.some(path => path.includes(`${storesPath}/roma`))).toBe(false);
  });

  it("non sostituisce una sede inesistente con un'altra sede", async () => {
    const fetch = http();
    renderDom(<StoreInformationShell storeId="inesistente" />);
    expect(await domScreen.findByText(/sede.*(?:non trovata|non (?:è )?disponibile|inesistente)|locale.*non disponibile/i)).toBeTruthy();
    expect(domScreen.queryByRole("heading", { name: first.name })).toBeNull();
    expect(domScreen.queryByRole("heading", { name: second.name })).toBeNull();
    expect(fetch.mock.calls.some(([input]) => String(input).includes(`${storesPath}/roma`))).toBe(false);
  });

  it("usa la prima sede pubblica quando il parametro è omesso e conserva il carrello", async () => {
    http([second, first]);
    const draft = JSON.stringify({ cart: { storeId: "napoli", lines: [{ productId: "pizza", quantity: 2 }] } });
    window.localStorage.setItem("pizzaos.individual-cart.v1", draft);
    renderDom(<StoreInformationShell />);
    expect(await domScreen.findByRole("heading", { name: second.name })).toBeTruthy();
    expect(window.localStorage.getItem("pizzaos.individual-cart.v1")).toBe(draft);
    expect(domScreen.getByRole("link", { name: /ordina/i }).getAttribute("href")).toContain("/ordina");
  });

  it("mostra esplicitamente l'assenza di sedi senza caricare un catalogo", async () => {
    const fetch = http([]);
    renderDom(<StoreInformationShell />);
    expect(await domScreen.findByText(/nessuna sede|nessun locale|sedi.*non disponibili/i)).toBeTruthy();
    expect(fetch.mock.calls.every(([input]) => String(input).endsWith("/stores"))).toBe(true);
  });

  it("consente di riprovare dopo un errore di rete", async () => {
    const fetch = http();
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderDom(<StoreInformationShell />);
    const retry = await domScreen.findByRole("button", { name: /riprova/i });
    expect(domScreen.queryByRole("heading", { name: first.name })).toBeNull();
    domFireEvent.click(retry);
    expect(await domScreen.findByRole("heading", { name: first.name })).toBeTruthy();
    expect(fetch.mock.calls.filter(([input]) => String(input).endsWith("/stores")).length).toBe(2);
  });

  it("ignora una risposta ricevuta dopo lo smontaggio", async () => {
    const pending = deferred<Response>();
    const fetch = http();
    fetch.mockImplementationOnce(() => pending.promise);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const view = renderDom(<StoreInformationShell />);
    await domWaitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    view.unmount();
    await act(async () => pending.resolve(Response.json([first])));
    expect(domScreen.queryByRole("heading", { name: first.name })).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it("offre il link informazioni anche alla copertina ospite senza profilo", () => {
    renderDom(<OrderingCover store={first} />);
    expect(domScreen.getByRole("link", { name: "Informazioni sul locale" }).getAttribute("href"))
      .toBe("/ordina/informazioni?sede=roma");
  });

  it("non rende navigabili URL pericolosi nei dati pubblici", () => {
    renderDom(<StoreInformationScreen store={{ ...first, publicInformation: {
      websiteUrl: "javascript:alert(1)", facebookUrl: "data:text/html,ciao", instagramUrl: "https://name:password@example.test",
    } }} />);
    expect(domScreen.queryByRole("link", { name: /sito|facebook|instagram/i })).toBeNull();
    expect(document.querySelector('a[href^="javascript:"], a[href^="data:"], a[href*="password@"]')).toBeNull();
  });
});
