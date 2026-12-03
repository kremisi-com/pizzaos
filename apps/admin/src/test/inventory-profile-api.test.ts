import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualStore, InventoryMutation, StoreProfileInput } from "@pizzaos/domain";
import { createIndividualApi } from "../composition/api/individual-api";

const canonical: IndividualStore = {
  id: "roma", name: "Roma", latitude: 41.9, longitude: 12.5,
  acceptingOrders: true, configurationRevision: "saved",
  ingredients: [{ id: "farina", name: "Farina", stock: 12 }], products: [], slots: [], deliveryBands: []
};

function setup(response = Response.json(canonical)) {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
  vi.stubGlobal("fetch", fetcher);
  return { api: createIndividualApi(), fetcher };
}

afterEach(() => vi.unstubAllGlobals());

describe("adapter HTTP scritture Magazzino e Profilo", () => {
  it("invia un batch inventario al percorso dedicato senza letture o campi della sede", async () => {
    const { api, fetcher } = setup();
    const mutation: InventoryMutation = {
      updates: [{ ingredientId: "farina", changes: { stock: { expected: 10, value: 12 } } }],
      creations: [], extraOrder: [{ ingredientId: "farina", expected: null, value: 0 }]
    };
    await expect(api.saveInventory("roma", mutation)).resolves.toEqual(canonical);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("/api/pilot/v1/pilot/stores/roma/inventory");
    expect(options?.method).toBe("PUT");
    expect(new Headers(options?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(options?.body))).toEqual(mutation);
  });

  it("invia solo il Profilo e il token indirizzo al percorso dedicato", async () => {
    const { api, fetcher } = setup();
    const profile: StoreProfileInput = {
      id: "roma", name: "Roma Centro", latitude: 41.9, longitude: 12.5,
      acceptingOrders: true, configurationRevision: "expected", slots: [], deliveryBands: []
    };
    await expect(api.saveProfile(profile, "confirmed-address")).resolves.toEqual(canonical);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe("/api/pilot/v1/pilot/stores/roma/profile");
    expect(options?.method).toBe("PUT");
    expect(new Headers(options?.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(String(options?.body))).toEqual({ ...profile, addressConfirmation: "confirmed-address" });
    for (const field of ["ingredients", "products", "menu"]) expect(JSON.parse(String(options?.body))).not.toHaveProperty(field);
  });

  it("propaga il conflitto inventario senza ritentare né rileggere il catalogo", async () => {
    const { api, fetcher } = setup(Response.json({ code: "revision_conflict", message: "La scorta è cambiata." }, { status: 409 }));
    await expect(api.saveInventory("roma", {
      updates: [{ ingredientId: "farina", changes: { stock: { expected: 10, value: 12 } } }], creations: []
    })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
