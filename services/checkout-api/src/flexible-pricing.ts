import { createHash } from "node:crypto";
import type { IndividualCart, IndividualQuote } from "@pizzaos/domain";

/** Apply the flexible benefit to the final unpaid product amounts, after other benefits. */
export function flexiblePricing(cart: IndividualCart, quote: IndividualQuote, percent = 3): IndividualQuote {
  if (cart.flexibleSlotId === undefined) return quote;
  const discountCents = Number(BigInt(quote.subtotalCents) * BigInt(percent) / 100n);
  const existing = quote.promotions;
  const lines = existing?.lines.map(line => ({ ...line })) ?? quote.lines.map(line => ({
    productId: line.productId, grossCents: line.unitCents * line.quantity,
    discountCents: 0, netCents: line.unitCents * line.quantity
  }));
  if (discountCents > 0) {
    const parts = lines.map((line, index) => {
      const product = BigInt(line.netCents) * BigInt(discountCents);
      return { index, share: Number(product / BigInt(quote.subtotalCents)), remainder: product % BigInt(quote.subtotalCents) };
    });
    let remaining = discountCents - parts.reduce((sum, part) => sum + part.share, 0);
    parts.sort((left, right) => left.remainder === right.remainder ? left.index - right.index : left.remainder > right.remainder ? -1 : 1);
    for (const part of parts) {
      if (remaining > 0) { part.share++; remaining--; }
      lines[part.index].netCents -= part.share;
      lines[part.index].discountCents += part.share;
    }
  }
  const subtotalCents = quote.subtotalCents - discountCents;
  const promotions = {
    ...(existing ?? { originalSubtotalCents: quote.subtotalCents, discountCents: 0, coupons: [], rewardDiscountCents: 0, redeemedPoints: 0, pointsPerEuro: 0 }),
    discountCents: (existing?.discountCents ?? 0) + discountCents, netSubtotalCents: subtotalCents, lines
  };
  const fingerprint = createHash("sha256").update(JSON.stringify({ base: quote.fingerprint, flexibleDiscountCents: discountCents, promotions })).digest("hex");
  return { ...quote, subtotalCents, totalCents: subtotalCents + quote.deliveryCents, flexibleDiscountCents: discountCents, flexiblePercent: percent, promotions, fingerprint };
}
