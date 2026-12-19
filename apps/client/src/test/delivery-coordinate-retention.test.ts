import { expect, it } from "vitest";
import { readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";

it("drops a stale delivery point without changing the product lines or granting a fresh lifetime", () => {
  const now = new Date();
  const day = 86400000;
  let raw = "";
  const storage = { getItem: (key: string) => key === "pizzaos.individual-cart.v1" ? raw : null,
    setItem: (_key: string, value: string) => { raw = value; }, removeItem: () => { raw = ""; } };
  const cart = { mode: "delivery" as const, storeId: "a", lines: [{ productId: "a", quantity: 1, notes: "", optionIds: [] }],
    slotId: null, notes: "", address: { text: "Via A", latitude: 45, longitude: 8, coordinatesAt: now.getTime() - 13 * day } };
  writeIndividualDraft(storage, cart, now);
  expect(readIndividualDraft(storage, now)?.address).toEqual(cart.address);
  const later = new Date(now.getTime() + day);
  expect(readIndividualDraft(storage, later)?.lines).toEqual(cart.lines);
  expect(raw).not.toContain("latitude");
  expect(readIndividualDraft(storage, later)?.lines).toEqual(cart.lines);
  expect(readIndividualDraft(storage, new Date(now.getTime() + 7 * day))).toBeNull();
  writeIndividualDraft(storage, cart, later);
  expect(raw).not.toContain("latitude");
  raw = JSON.stringify({ version: 1, updatedAt: now.toISOString(), cart: { ...cart, address: { ...cart.address, coordinatesAt: undefined } } });
  expect(readIndividualDraft(storage, now)?.address).toBeUndefined();
  expect(raw).not.toContain("latitude");
});
