import { createHash, webcrypto } from "node:crypto";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import type { IndividualProduct, IndividualStore, MenuTelemetryApi } from "@pizzaos/domain";
import { afterEach, expect, it, vi } from "vitest";
import { OperationalMenu, useMenuPreferences } from "../features/menu";
import { createMenuTelemetryApi } from "../composition/api/menu-telemetry-api";

const water: IndividualProduct = { id: "acqua", name: "Acqua", description: "Naturale", priceCents: 150,
  available: true, options: [], ingredients: {}, allergens: [] };
const tea: IndividualProduct = { ...water, id: "te", name: "Tè" };
const store: IndividualStore = { id: "roma", name: "Roma", latitude: 0, longitude: 0, acceptingOrders: true,
  deliveryBands: [], ingredients: [], slots: [], products: [water, tea],
  menu: { id: "menu-a", name: "Menu", sections: [{ id: "bibite", name: "Bibite", productIds: ["acqua", "te"] }] },
};
const first = { sectionId: "bibite", productId: "acqua", position: 0 };
const second = { sectionId: "bibite", productId: "te", position: 1 };

function Menu({ api, catalog = store }: { api?: MenuTelemetryApi; catalog?: IndividualStore }) {
  const preferences = useMenuPreferences(undefined, undefined);
  return <OperationalMenu store={catalog} preferences={preferences} onAdd={() => undefined} telemetryApi={api} />;
}

function installObserver() {
  let trigger: (target: Element, ratio: number) => void = () => { throw new Error("Osservatore non installato"); };
  const disconnect = vi.fn();
  const observe = vi.fn();
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("IntersectionObserver", class {
    observe = observe;
    disconnect = disconnect;
    constructor(callback: (entries: Pick<IntersectionObserverEntry, "intersectionRatio" | "isIntersecting" | "target">[]) => void) {
      trigger = (target, ratio) => callback([{ target, intersectionRatio: ratio, isIntersecting: ratio > 0 }]);
    }
  });
  return { emit: (target: Element, ratio: number) => trigger(target, ratio), observe, disconnect };
}

afterEach(() => {
  cleanupDom();
  vi.unstubAllGlobals();
});

it("rileva una visualizzazione per card e apre il prodotto di sempre con un clic", async () => {
  const { emit, observe } = installObserver();
  const send = vi.fn(async () => undefined);
  const { container, rerender } = renderDom(<Menu api={{ send }} />);
  const cards = container.querySelectorAll("[data-menu-telemetry-cell]");
  expect(observe).toHaveBeenCalledTimes(2);
  emit(cards[0], 0.49);
  emit(cards[0], 0.5);
  emit(cards[0], 1);
  emit(cards[1], 0.51);
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Acqua" }));
  expect(domScreen.getByRole("dialog", { name: "Acqua" })).toBeTruthy();
  expect(send).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("pagehide"));
  const layoutRevision = createHash("sha256").update(JSON.stringify(["menu-a", [["bibite", "acqua", 0], ["bibite", "te", 1]]])).digest("hex");
  await domWaitFor(() => expect(send).toHaveBeenCalledWith("roma", { menuId: "menu-a", layoutRevision,
    events: [{ ...first, kind: "impression" }, { ...second, kind: "impression" }, { ...first, kind: "click" }],
  }));
  rerender(<Menu api={{ send }} catalog={{ ...store }} />);
  emit(cards[0], 1);
  window.dispatchEvent(new Event("pagehide"));
  expect(send).toHaveBeenCalledTimes(1);
});

it("resta inattiva senza configurazione e omette il menu riservato", () => {
  const { observe } = installObserver();
  const send = vi.fn(async () => undefined);
  const { container, rerender } = renderDom(<Menu />);
  expect(container.querySelector("[data-menu-telemetry-cell]")).toBeNull();
  domFireEvent.click(domScreen.getByRole("button", { name: "Aggiungi Acqua" }));
  window.dispatchEvent(new Event("pagehide"));
  expect(observe).not.toHaveBeenCalled();
  rerender(<Menu api={{ send }} catalog={{ ...store, products: [water, { ...tea, goldenOnly: true }] }} />);
  expect(container.querySelector("[data-menu-telemetry-cell]")).toBeNull();
  expect(observe).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

it("invia il lotto senza credenziali, referrer o URL originali", async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetcher);
  expect(createMenuTelemetryApi(false)).toBeUndefined();
  const api = createMenuTelemetryApi(true);
  const batch = { menuId: "menu-a", layoutRevision: "a".repeat(64), events: [{ ...first, kind: "click" as const }] };
  await api?.send("roma", batch);
  expect(fetcher).toHaveBeenCalledWith("/api/pilot/v1/pilot/stores/roma/menu-telemetry", {
    method: "POST", headers: { "content-type": "application/json" }, credentials: "omit", referrerPolicy: "no-referrer",
    cache: "no-store", keepalive: true, body: JSON.stringify(batch),
  });
});
