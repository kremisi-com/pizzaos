// @vitest-environment node
import { expect, it } from "vitest";
import { demandContext, finishDemand, observeDemand, requestedLoad } from "./checkout-demand";
import { store } from "./operational-emails/emails.test-fixture";

it("distingue pizze, posti forno e pezzi dei reparti senza copiare testi nel campione", () => {
  const product = store.products[0];
  const configuration = {
    ...store, products: [{ ...product, productType: "pizza" as const }, { ...product, id: "drink", productType: "product" as const }],
    operationalSettings: { categories: {}, departments: [], products: { pizza: "oven", drink: "bar" }, precedence: [],
      defaultDepartmentId: null, riders: [], fallbackSpeedKmH: 10 }
  };
  const line = { name: "Titolo privato", productId: "pizza", quantity: 2, optionIds: [], notes: "Nota privata", unitCents: 500 };
  expect(requestedLoad(configuration, [line, { ...line, productId: "drink", quantity: 3 }], 2)).toEqual({
    samples: 1, pizzas: 2, ovenUnits: 2, mapped: 1, "department:oven": 2, "department:bar": 3
  });
  expect(requestedLoad(store, [{ ...line, productId: "drink" }], 0)).toEqual({ samples: 1, pizzas: 0, ovenUnits: 0, mapped: 0 });
});

it("la sessione conserva soltanto fascia e carico aggregato, senza indirizzo, token, prodotti o note", async () => {
  const instant = Date.parse("2026-12-10T18:00:00Z");
  const startsAt = new Date(instant).toISOString();
  const measured = await new Promise<unknown>((resolve, reject) => {
    demandContext("12345678-0000-4000-8000-0123456789ab", "/v1/pilot/quote", () => {
      observeDemand(async (_id, sample) => { resolve(sample); }, {
        storeId: store.id, mode: "delivery", slotId: "slot", notes: "Nota riservata", priceToken: "segreto",
        address: { text: "Indirizzo riservato", latitude: 46, longitude: 8 },
        lines: [{ productId: "private-product", optionIds: [], quantity: 1, notes: "Altra nota" }]
      }, "Europe/Rome", instant, { id: "slot", startsAt, capacity: 2 }, { startsAt }, false, false,
      () => requestedLoad(store, [{ name: "Titolo privato", productId: "private-product", quantity: 1, optionIds: [], notes: "Altra nota", unitCents: 500 }], 0));
      void finishDemand(200).catch(reject);
    });
  });
  expect(measured).toEqual({ store: store.id, mode: "delivery", day: "2026-12-10", hour: 19,
    preference: startsAt, selected: startsAt, offered: false, reason: "available",
    load: { samples: 1, pizzas: 0, ovenUnits: 0, mapped: 0 } });
});
