import { tipAllocation, type TipRecipient } from "@pizzaos/domain";
import { describe, expect, it } from "vitest";

describe("Ripartizione pubblica delle mance", () => {
  const amounts = [100, 200, 201, 301, 500, 1999, 2000];

  it.each(amounts)("ripartisce esattamente %i centesimi", amountCents => {
    expect(tipAllocation(amountCents, "store")).toEqual({ riderCents: 0, storeCents: amountCents });
    expect(tipAllocation(amountCents, "rider")).toEqual({ riderCents: amountCents, storeCents: 0 });
    expect(tipAllocation(amountCents, "both")).toEqual({
      riderCents: Math.ceil(amountCents / 2),
      storeCents: Math.floor(amountCents / 2),
    });
  });

  const recipients = ["store", "rider", "both"] satisfies TipRecipient[];

  it.each(recipients)("rifiuta importi non interi o fuori limite per %s", recipient => {
    for (const amount of [-1, 0, 99, 100.5, 1999.5, 2001, NaN, Infinity, -Infinity]) {
      expect(tipAllocation(amount, recipient)).toBeNull();
    }
  });
});
