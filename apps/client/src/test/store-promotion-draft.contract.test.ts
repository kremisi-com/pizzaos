import { describe, expect, it } from "vitest";
import type { IndividualCart, IndividualLine } from "@pizzaos/domain";
import { appendMenuLine } from "../features/menu/live-menu-model";
import { copyIndividualCart, isIndividualCart, readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";
import { createCheckoutAttempt, readCheckoutAttempt, writeCheckoutAttempt } from "../features/individual-ordering/checkout-attempt";

const line: IndividualLine = { productId: "pizza", quantity: 1, notes: "Ben cotta", optionIds: [], promotionActivationId: "activation-one",
  selections: [{ optionId: "dough", quantity: 1 }], mealSelections: [{ stepId: "choice", productId: "child", notes: "", removedIngredientIds: [] }] };
const cart: IndividualCart = { storeId: "roma", mode: "pickup", slotId: null, notes: "", lines: [line] };
function storage() { const values = new Map<string, string>(); return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } }; }

describe("attivazioni promozionali: identità e persistenza del carrello", () => {
  it("conserva il solo riferimento non segreto in copia, reload e tentativo originale di checkout", () => {
    const saved = storage(); const now = new Date("2030-01-01T10:00:00Z");
    expect(copyIndividualCart(cart)).toEqual(cart); expect(isIndividualCart(cart)).toBe(true);
    writeIndividualDraft(saved, cart, now); expect(readIndividualDraft(saved, now)).toEqual(cart);
    const input = { cart, fingerprint: "server-quote", method: "cash" as const, phone: "3331234567", idempotencyKey: "original-request" };
    writeCheckoutAttempt(saved, createCheckoutAttempt("alice", input)); expect(readCheckoutAttempt(saved)?.input).toEqual(input);
    expect(JSON.parse(saved.getItem("pizzaos.individual-cart.v1")!).cart.lines[0]).not.toHaveProperty("promotionPriceCents");
  });

  it("rifiuta una quantità maggiore di una per la stessa attivazione", () => {
    expect(isIndividualCart({ ...cart, lines: [{ ...line, quantity: 2 }] })).toBe(false);
    expect(isIndividualCart({ ...cart, lines: [{ ...line, quantity: 100 }] })).toBe(false);
  });

  it("non accorpa l’offerta con lo stesso prodotto acquistato normalmente o con un’altra attivazione", () => {
    const regular = { ...line }; delete regular.promotionActivationId;
    expect(appendMenuLine([regular], line)).toHaveLength(2);
    expect(appendMenuLine([line], regular)).toHaveLength(2);
    const second = { ...line, promotionActivationId: "activation-two" };
    expect(appendMenuLine([line], second)).toEqual([line, second]);
  });

  it("una risposta ripetuta della stessa aggiunta è idempotente senza aumentare la quantità", () => {
    const original = structuredClone(line); expect(appendMenuLine([original], structuredClone(original))).toEqual([line]);
    expect(original).toEqual(line);
  });
});
