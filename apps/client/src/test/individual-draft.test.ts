import { describe, expect, it } from "vitest";
import type { IndividualCart } from "@pizzaos/domain";
import { removeCheckoutAttempt, createCheckoutAttempt, readCheckoutAttempt, writeCheckoutAttempt } from "../features/individual-ordering/checkout-attempt";
import { acknowledgeIndividualDraft, copyIndividualDraftCart, readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";

const key = "pizzaos.individual-cart.v1";
const created = new Date("2026-11-05T18:00:00.000Z");
const sevenDays = 7 * 24 * 60 * 60 * 1000;
const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "Citofono", lines: [{ productId: "pizza", quantity: 2, optionIds: ["extra"], notes: "Ben cotta" }] };
class StorageFake {
  values = new Map<string, string>();
  writes = 0;
  removals: string[] = [];
  getItem(name: string) { return this.values.get(name) ?? null; }
  setItem(name: string, value: string) { this.writes++; this.values.set(name, value); }
  removeItem(name: string) { this.removals.push(name); this.values.delete(name); }
}

describe("individual draft persistence", () => {
  it("confronta la bozza persistibile senza perdere l'indirizzo della richiesta o ignorare quello nuovo", () => {
    const storage = new StorageFake();
    const address = { text: "Via del Pilota 7, Roma", latitude: 41.9, longitude: 12.5 };
    const delivery: IndividualCart = { ...cart, mode: "delivery", address, deliveryInstructions: "Citofono" };
    writeIndividualDraft(storage, delivery, created);
    const expected = copyIndividualDraftCart(delivery, created);
    expect(expected).not.toHaveProperty("address");
    expect(readIndividualDraft(storage, created)).toEqual(expected);
    expect(delivery.address).toEqual(address);
    const changed = { ...delivery, address: { ...address, text: "Via del Pilota 9, Roma", coordinatesAt: created.getTime() } };
    writeIndividualDraft(storage, changed, created);
    expect(readIndividualDraft(storage, created)).toEqual(changed);
    expect(readIndividualDraft(storage, created)).not.toEqual(expected);
  });

  it("isola carrelli e tentativi Sandbox dopo il cambio di account senza ripiegare sul carrello generale", () => {
    const storage = new StorageFake();
    writeIndividualDraft(storage, cart);
    const general = storage.getItem(key);
    document.body.dataset.sandboxOperational = "1";
    try {
      expect(readIndividualDraft(storage)).toBeNull();
      expect(() => writeIndividualDraft(storage, cart)).toThrow();
      document.body.dataset.sandboxCart = "a".repeat(64);
      const first = { ...cart, notes: "Bozza A" };
      writeIndividualDraft(storage, first);
      const pending = createCheckoutAttempt("A", {
        cart: first, idempotencyKey: "incerto", fingerprint: "quote", method: "cash", phone: "3331111111"
      });
      writeCheckoutAttempt(storage, pending);
      expect(readIndividualDraft(storage)).toEqual(first);
      document.body.dataset.sandboxCart = "b".repeat(64);
      expect(readIndividualDraft(storage)).toBeNull();
      expect(readCheckoutAttempt(storage)).toBeNull();
      removeCheckoutAttempt(storage);
      acknowledgeIndividualDraft(storage, first);
      writeIndividualDraft(storage, { ...cart, notes: "Bozza B" });
      expect(readIndividualDraft(storage)?.notes).toBe("Bozza B");
      document.body.dataset.sandboxCart = "a".repeat(64);
      expect(readIndividualDraft(storage)).toEqual(first);
      expect(readCheckoutAttempt(storage)).toEqual(pending);
      expect(storage.getItem(key)).toBe(general);
    } finally {
      delete document.body.dataset.sandboxOperational;
      delete document.body.dataset.sandboxCart;
    }
  });

  it("normalizza i riferimenti del catalogo importato senza modificare note, scadenza o retry originali", () => {
    const storage = new StorageFake();
    const imported: IndividualCart = { ...cart, notes: "legacy-20261202-noel", lines: [{
      productId: "legacy-20261202-box-3", quantity: 2, optionIds: ["inventory:legacy-20261202-olio"], notes: "legacy-20261202-noel",
      selections: [{ optionId: "dough:legacy-20261202-fichi", quantity: 1 }],
      mealSelections: [{ stepId: "scelta", productId: "legacy-20261202-noel", quantity: 2, notes: "Ben cotta",
        removedIngredientIds: ["legacy-20261202-olio"], doughOptionId: "legacy-20261202-fichi" }]
    }] };
    writeIndividualDraft(storage, imported, created);
    const saved = storage.getItem(key);
    const recovered = readIndividualDraft(storage, created)!;
    expect(recovered.notes).toBe(imported.notes);
    expect(recovered.lines[0]).toEqual({ ...imported.lines[0], productId: "pizzaos-20261202-box-3",
      optionIds: ["inventory:pizzaos-20261202-olio"], selections: [{ optionId: "dough:pizzaos-20261202-fichi", quantity: 1 }],
      mealSelections: [{ ...imported.lines[0].mealSelections![0], productId: "pizzaos-20261202-noel",
        removedIngredientIds: ["pizzaos-20261202-olio"], doughOptionId: "pizzaos-20261202-fichi" }]
    });
    expect(storage.getItem(key)).toBe(saved);
    expect(readIndividualDraft(storage, new Date(created.getTime() + sevenDays))).toBeNull();
    const input = { cart: imported, fingerprint: "originale", method: "cash" as const, phone: "3331234567", idempotencyKey: "originale" };
    writeCheckoutAttempt(storage, createCheckoutAttempt("cliente", input));
    expect(readCheckoutAttempt(storage)?.input).toEqual(input);
  });
  it("preserves both flexible windows in the draft and the original checkout retry", () => {
    const storage = new StorageFake();
    const flexible: IndividualCart = { ...cart, slotId: "first", flexibleSlotId: "second" };
    writeIndividualDraft(storage, flexible, created);
    expect(readIndividualDraft(storage, created)).toEqual(flexible);
    const input = { cart: flexible, fingerprint: "flexible-quote", method: "cash" as const, phone: "3331234567", idempotencyKey: "flexible-retry" };
    writeCheckoutAttempt(storage, createCheckoutAttempt("cliente", input));
    expect(readCheckoutAttempt(storage)?.input).toEqual(input);
  });
  it.each(["pizza_taste", "pizza_formula"] as const)("preserves %s through draft recovery and the exact checkout retry payload", kind => {
    const storage = new StorageFake();
    const pizza: IndividualCart = { ...cart, lines: [{ productId: "wild", kind, quantity: 1, optionIds: [], notes: "",
      selections: [{ optionId: "base:rossa", quantity: 1 }, { optionId: "dough:integrale", quantity: 1 }] }] };
    writeIndividualDraft(storage, pizza, created);
    expect(readIndividualDraft(storage, created)).toEqual(pizza);
    const input = { cart: pizza, fingerprint: "preventivo-con-tipo", method: "cash" as const, phone: "3331234567", idempotencyKey: "pizza-retry" };
    const attempt = createCheckoutAttempt("cliente", input);
    expect(attempt.input).toEqual(input);
    writeCheckoutAttempt(storage, attempt);
    expect(readCheckoutAttempt(storage)?.input).toEqual(input);
  });
  it("saves a versioned device cart and preserves selections across login/reload", () => {
    const storage = new StorageFake();
    writeIndividualDraft(storage, cart, created);
    expect(JSON.parse(storage.values.get(key)!)).toEqual({ version: 1, updatedAt: created.toISOString(), cart });
    expect(readIndividualDraft(storage, new Date(created.getTime() + 1000))).toEqual(cart);
  });
  it("preserves configured choices and repeated quantities in the draft and original retry request", () => {
    const storage = new StorageFake();
    const configured: IndividualCart = { ...cart, lines: [{
      productId: "box", quantity: 2, optionIds: [], notes: "",
      selections: [{ optionId: "pils", quantity: 2 }, { optionId: "bionda", quantity: 1 }]
    }] };
    writeIndividualDraft(storage, configured, created);
    expect(readIndividualDraft(storage, created)).toEqual(configured);
    const input = { cart: configured, fingerprint: "totale", method: "cash" as const, phone: "3331234567", idempotencyKey: "tentativo" };
    writeCheckoutAttempt(storage, createCheckoutAttempt("cliente", input));
    expect(readCheckoutAttempt(storage)?.input).toEqual(input);
  });
  it("reading does not extend expiration; expires inclusively at seven days", () => {
    const storage = new StorageFake(); writeIndividualDraft(storage, cart, created);
    expect(readIndividualDraft(storage, new Date(created.getTime() + sevenDays - 1))).toEqual(cart);
    expect(storage.writes).toBe(1);
    expect(readIndividualDraft(storage, new Date(created.getTime() + sevenDays))).toBeNull();
    expect(storage.removals).toEqual([key]);
    expect(storage.values.has(key)).toBe(false);
  });
  it("refreshes updatedAt only when the cart is modified", () => {
    const storage = new StorageFake(); writeIndividualDraft(storage, cart, created);
    const modified = new Date(created.getTime() + sevenDays - 1000);
    writeIndividualDraft(storage, { ...cart, notes: "Nuova nota" }, modified);
    expect(readIndividualDraft(storage, new Date(created.getTime() + sevenDays))).toMatchObject({ notes: "Nuova nota" });
    expect(JSON.parse(storage.values.get(key)!).updatedAt).toBe(modified.toISOString());
  });
  it.each(["{", JSON.stringify({ version: 1, updatedAt: "not-a-date", cart }), JSON.stringify({ version: 2, updatedAt: created.toISOString(), cart }), JSON.stringify({ version: 1, updatedAt: created.toISOString(), cart: null })])("clears malformed and unsupported persisted drafts: %s", (value) => {
    const storage = new StorageFake(); storage.values.set(key, value);
    expect(readIndividualDraft(storage, created)).toBeNull();
    expect(storage.removals).toEqual([key]);
  });
  it("returns null for an absent draft without writing", () => {
    const storage = new StorageFake();
    expect(readIndividualDraft(storage, created)).toBeNull();
    expect(storage.writes).toBe(0);
  });
  it("persists cart fields without retaining payment, contact or credential extras", () => {
    const storage = new StorageFake();
    const untrusted = { ...cart, contact: { email: "private@example.it", phone: "123" }, clientSecret: "secret", token: "credential", payment: { number: "4242424242424242" } };
    writeIndividualDraft(storage, untrusted, created);
    expect(JSON.parse(storage.values.get(key)!).cart).toEqual(cart);
  });
});
