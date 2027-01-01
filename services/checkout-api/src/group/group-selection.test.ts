import { describe, expect, it } from "vitest";
import { groupSelection } from "./group-selection";
import { validateGroupInput, GroupOrderingError } from "./group-service";

const actor = { id: "host", email: "host@example.test", name: "Host" };
const line = { productId: "pizza", quantity: 1, optionIds: [], notes: "" };

describe("selezione delle ricevute di gruppo", () => {
  it("isola i rimborsi per attore e non li attribuisce a una capability ospite", () => {
    const access = { actor, capability: "guest-secret" };
    const refunds = groupSelection(access, "group", "refund", "key");
    expect(refunds.requests).toHaveLength(1);
    expect(refunds.requests).toEqual(groupSelection({ actor }, "group", "refund", "key").requests);
    expect(refunds.requests).not.toEqual(groupSelection({ actor: { ...actor, id: "other" } }, "group", "refund", "key").requests);
    expect(groupSelection({ actor: null, capability: access.capability }, "group", "refund", "key").requests).toEqual([]);
  });

  it("recupera entrambe le identità dopo accesso senza esporre la capability", () => {
    const guest = { actor: null, capability: "guest-secret" };
    const joined = groupSelection({ ...guest, actor }, "group", "join", "key");
    expect(joined.requests).toEqual([
      ...groupSelection({ actor }, "group", "join", "key").requests ?? [],
      ...groupSelection(guest, "group", "join", "key").requests ?? []
    ]);
    expect(joined.requests).toHaveLength(2);
    expect(JSON.stringify(joined)).not.toContain(guest.capability);
  });

  it.each(["join", "transfer", "replaceLines"] as const)("convalida importi e cardinalità per %s", operation => {
    const input = operation === "join" ? { inviteToken: "token" }
      : operation === "transfer" ? { revision: 1, idempotencyKey: "key" } : { revision: 1, participantId: "member" };
    const check = (expectedPrices: unknown) => validateGroupInput(operation, { ...input, lines: [line], expectedPrices });
    expect(() => check([null])).not.toThrow();
    expect(() => check([0])).not.toThrow();
    for (const invalid of [[], [10, 20], [-1], [1.5], ["100"], null]) {
      expect(() => check(invalid)).toThrow(GroupOrderingError);
    }
  });
});
