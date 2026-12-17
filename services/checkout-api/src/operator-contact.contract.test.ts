// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildOrderingApp } from "./http-app";
import { createDiagnostics } from "./diagnostics";
import { buyer, cart, fixture, operator, root, store } from "./operational-emails/emails.test-fixture";

const phone = "333 123 4567";
const number = "+39 3331234567";
const url = "/v1/pilot/operator/contact";

async function setup() {
  const f = await fixture();
  await f.service.invite(root, store.id, operator.email);
  let sequence = 0;
  async function submit(name: string, value = phone, mode: "pickup" | "delivery" = "delivery") {
    const preview = { surface: "board" as const, cart: cart(mode) };
    const { fingerprint } = await f.service.operatorQuote(operator, preview);
    return f.service.operatorOrder(operator, { ...preview, channel: "phone", fingerprint, name, phone: value, idempotencyKey: `test-contact-${++sequence}` });
  }
  return { ...f, submit, lookup: () => f.service.operatorContact(operator, store.id, number) };
}

describe("rubrica operatore", () => {
  it("riconosce recapiti della sede, senza copiare ordini, email o informazioni del profilo", async () => {
    const f = await setup();
    await f.submit("Alba");
    await f.submit("Alba", "00393331234567");
    expect(await f.lookup()).toEqual({ name: "Alba", addresses: [cart("delivery").address] });
    await f.service.saveStore(root, { ...store, id: "other-store" });
    expect(await f.service.operatorContact(root, "other-store", phone)).toBeNull();
    await expect(f.service.operatorContact(operator, "other-store", phone)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.operatorContact(buyer, store.id, phone)).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.operatorContact(null, store.id, phone)).rejects.toMatchObject({ code: "unauthorized" });
    await f.submit("Altro nome", number);
    expect(await f.lookup()).toBeNull();
  });

  it("esclude gli ospiti scaduti al dodicesimo mese senza cancellare la comanda o riattivare indirizzi scaduti", async () => {
    const f = await setup();
    const order = await f.submit("Alba");
    f.advance(365 * 86400000 - 1);
    expect(await f.lookup()).toMatchObject({ name: "Alba" });
    f.advance(1);
    expect(await f.lookup()).toBeNull();
    expect((await f.service.orders(operator, store.id)).map(value => value.id)).toContain(order.id);
    // Same telephone used for a later order. Use the existing repository as a historical fixture.
    await f.repository.transact(state => {
      state.orders.newer = { ...order, id: "newer", submittedAt: f.options.now().toISOString(), cart: cart("pickup") };
    });
    expect(await f.lookup()).toEqual({ name: "Alba", addresses: [] });
  });

  it("usa solo il contatto di un ordine online inviato, gestisce il mancato riscontro e protegge il percorso", async () => {
    const f = await setup();
    await f.checkout("cash", "delivery");
    const app = buildOrderingApp({ service: f.service, authenticate: async () => operator, diagnostics: createDiagnostics({ level: "silent" }), customerOrigin: "https://client.test" });
    try {
      const lookup = (value: string, origin?: string) => app.inject({ method: "POST", url, payload: { phone: value, storeId: store.id },
        headers: origin ? { "x-pizzaos-origin": origin } : {} });
      const response = await lookup(phone);
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json()).toEqual({ name: buyer.name, addresses: [cart("delivery").address] });
      expect((await lookup("3330000000")).json()).toBeNull();
      expect((await lookup("333")).statusCode).toBe(400);
      expect((await lookup(number, "https://client.test")).statusCode).toBe(403);
    } finally { await app.close(); }
  });
});
