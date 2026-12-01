import { act } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClientApiContract, ClientCartResponse, ClientCatalogResponse } from "@pizzaos/domain";
import { domWaitFor as waitFor, domWithin as within } from "@pizzaos/testing";
import { CartScreen } from "../features/cart/components/cart-screen";
import { CLIENT_CART_STORAGE_KEY } from "../features/cart/cart-model";
import { CLIENT_CART_ID, createLocalClientApi } from "../composition/api/local-client-api";

const client = vi.hoisted(() => ({ api: undefined as ClientApiContract | undefined }));
vi.mock("../composition/api/client-api-provider", () => ({
  useClientApi: () => {
    if (!client.api) throw new Error("Missing public client port fixture");
    return client.api;
  }
}));

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function storedValues(storage: Storage) {
  return Array.from({ length: storage.length }, (_, index) => {
    const key = storage.key(index);
    if (key === null) throw new Error("Storage key disappeared during snapshot");
    return [key, storage.getItem(key)];
  }).sort(([left], [right]) => String(left).localeCompare(String(right)));
}

afterEach(() => {
  client.api = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("idratazione del carrello demo: contratto pubblico", () => {
  it("idrata senza errori una riga persistita e conserva quantità e storage dopo le risposte differite", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.localStorage.clear();
    const browserStorage = window.localStorage;
    const fixtureApi = createLocalClientApi({ storage: browserStorage, now: () => new Date("2026-03-27T10:30:00.000Z") });
    const cartResponse = await fixtureApi.addCartLine({ cartId: CLIENT_CART_ID, productId: "product-margherita", quantity: 3, notes: "Ben cotta" });
    const catalogResponse = await fixtureApi.getCatalog({ fulfillment: "delivery" });
    expect(cartResponse.cart.lines).toHaveLength(1);
    const line = cartResponse.cart.lines[0];
    if (!line) throw new Error("Public cart fixture requires one line");
    const product = catalogResponse.products.find(candidate => candidate.id === line.productId);
    if (!product) throw new Error("Public catalog fixture requires the persisted product");
    const savedCart = browserStorage.getItem(CLIENT_CART_STORAGE_KEY);
    if (!savedCart) throw new Error("Cart fixture must exist in the actual browser storage before SSR");
    const savedStorage = storedValues(browserStorage);
    const readingCart = deferred<ClientCartResponse>();
    const readingCatalog = deferred<ClientCatalogResponse>();
    const api: ClientApiContract = {
      ...fixtureApi,
      getCart: vi.fn(() => readingCart.promise),
      getCatalog: vi.fn(() => readingCatalog.promise)
    };
    client.api = api;
    const browserReads = vi.spyOn(browserStorage, "getItem");
    const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
    if (!windowDescriptor) throw new Error("Expected a browser window descriptor");
    let markup: string;
    try {
      Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: undefined });
      markup = renderToString(<CartScreen />);
    } finally {
      Object.defineProperty(globalThis, "window", windowDescriptor);
    }
    expect(browserReads).not.toHaveBeenCalled();
    const container = document.createElement("div");
    container.innerHTML = markup;
    document.body.append(container);
    const recoverable = vi.fn<(error: unknown) => void>();
    let root: Root | undefined;
    try {
      await act(async () => { root = hydrateRoot(container, <CartScreen />, { onRecoverableError: recoverable }); });
      await waitFor(() => expect(api.getCart).toHaveBeenCalled());
      expect(browserStorage.getItem(CLIENT_CART_STORAGE_KEY)).toBe(savedCart);
      await act(async () => {
        readingCart.resolve(cartResponse);
        readingCatalog.resolve(catalogResponse);
        await Promise.all([readingCart.promise, readingCatalog.promise]);
      });
      const heading = await within(container).findByRole("heading", { name: product.name });
      const row = heading.closest("article");
      if (!row) throw new Error("Expected a publicly rendered cart product row");
      expect(within(row).getByText(String(line.quantity), { exact: true })).toBeTruthy();
      expect(within(row).getByText(line.notes, { exact: true })).toBeTruthy();
      expect(browserStorage.getItem(CLIENT_CART_STORAGE_KEY)).toBe(savedCart);
      expect(storedValues(browserStorage)).toEqual(savedStorage);
      expect(recoverable.mock.calls.map(([error]) => error instanceof Error ? error.message : String(error))).toEqual([]);
    } finally {
      await act(async () => { root?.unmount(); });
      container.remove();
    }
  });
});
