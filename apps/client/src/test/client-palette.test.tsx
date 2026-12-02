import { act } from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domWaitFor, renderDom } from "@pizzaos/testing";
import type { IndividualStore } from "@pizzaos/domain";
import { ClientThemeProvider } from "../composition/client-theme-provider";
import { useStoreClientTheme } from "../features/identity";

const harness = vi.hoisted(() => ({ pathname: "/ordina", refresh: () => {}, stores: vi.fn(), catalog: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => harness.pathname }));
vi.mock("../composition/api/individual-api", () => ({ createIndividualApi: () => ({ stores: harness.stores, catalog: harness.catalog }) }));
vi.mock("../composition/use-pilot-updates", () => ({ usePilotUpdates: (_scopes: unknown, refresh: () => void) => { harness.refresh = refresh; return "live"; } }));
const first: IndividualStore = { id: "roma", name: "Roma", latitude: 0, longitude: 0, acceptingOrders: true,
  products: [], ingredients: [], slots: [], deliveryBands: [], clientPalette: { primary: "#FFFFFF", secondary: "#FFFF00" } };
const second = { ...first, id: "napoli", clientPalette: { primary: "#225588", secondary: "#112233" } };
function Catalog({ store }: { store: IndividualStore | null }) {
  useStoreClientTheme(store);
  return createPortal(<div data-testid="detail">Dettaglio prodotto</div>, document.body);
}
const color = (name = "primary") => document.body.style.getPropertyValue(`--pizzaos-color-${name}`);
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  harness.pathname = "/ordina";
  harness.stores.mockResolvedValue([first, second]);
  harness.catalog.mockImplementation(async (id: string) => id === second.id ? second : first);
});
afterEach(() => { cleanupDom(); vi.unstubAllGlobals(); vi.clearAllMocks(); window.localStorage.clear(); window.sessionStorage.clear(); });

describe("tema client della sede", () => {
  it("applica i colori al body condiviso da navigazione e portali e li sostituisce al cambio sede", async () => {
    const view = renderDom(<ClientThemeProvider enabled><Catalog store={first} /></ClientThemeProvider>);
    expect(color()).toBe("#FFFFFF");
    expect(color("primary-foreground")).toBe("#000000");
    expect(color("secondary")).toBe("#FFFF00");
    view.rerender(<ClientThemeProvider enabled><Catalog store={second} /></ClientThemeProvider>);
    expect(color()).toBe("#225588");
    expect(color("secondary")).toBe("#112233");
    await act(async () => {});
    expect(color()).toBe("#225588");
    view.rerender(<ClientThemeProvider enabled><Catalog store={{ ...second, clientPalette: null }} /></ClientThemeProvider>);
    expect(color()).toBe("#B74424");
    expect(color("secondary")).toBe("#0A384F");
    view.unmount();
    expect(color()).toBe("#B74424");
  });

  it("aggiorna il tema dal catalogo sulle revisioni e lo conserva se il recupero fallisce", async () => {
    renderDom(<ClientThemeProvider enabled initialStore={first}><p>Storico</p></ClientThemeProvider>);
    await domWaitFor(() => expect(harness.catalog).toHaveBeenCalledWith(first.id));
    const updated = { ...first, clientPalette: { primary: "#334455", secondary: "#556677" } };
    harness.catalog.mockResolvedValue(updated);
    await act(async () => harness.refresh());
    await domWaitFor(() => expect(color()).toBe("#334455"));
    harness.catalog.mockRejectedValue(new Error("Offline"));
    await act(async () => harness.refresh());
    expect(color()).toBe("#334455");
  });

  it("non eredita la palette reale nella demo o nell'accesso generico", async () => {
    const view = renderDom(<ClientThemeProvider enabled={false} initialStore={first}><Catalog store={first} /></ClientThemeProvider>);
    expect(color()).toBe("#B74424");
    expect(harness.catalog).not.toHaveBeenCalled();
    harness.pathname = "/accesso";
    view.rerender(<ClientThemeProvider enabled><p>Accesso</p></ClientThemeProvider>);
    expect(color()).toBe("#B74424");
    expect(harness.catalog).not.toHaveBeenCalled();
  });
});
