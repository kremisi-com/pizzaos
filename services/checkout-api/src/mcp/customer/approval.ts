import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { OrderingError } from "../../ordering-error";

const address = z.strictObject({
  text: z.string(), latitude: z.number(), longitude: z.number(), coordinatesAt: z.number(),
});
const attempt = {
  cartId: z.uuid(), fingerprint: z.string(), expiresAt: z.number(),
};
const payload = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("address"), address, expiresAt: z.number() }),
  z.strictObject({ kind: z.literal("addition"), ...attempt, seller: z.string(), orderId: z.string(), deltaCents: z.number() }),
  z.strictObject({
    kind: z.literal("purchase"), ...attempt, seller: z.string(), account: z.string().nullable(),
    method: z.enum(["cash", "card", "satispay", "free"]), totalCents: z.number(),
    slotId: z.string(), address: address.optional(), phoneFingerprint: z.string(),
    benefits: z.strictObject({ couponCodes: z.array(z.string()), redeemReward: z.boolean() }).optional(),
  }),
]);

/** Opaque references are scoped to a live customer grant's owner and store.
 * They never authorize a tool. Every call still requires OAuth and a fresh permission check.
 */
export function createApprovalReferences(secret: string) {
  const key = createHmac("sha256", secret).update("pizzaos/mcp/customer/quote/v1").digest();
  return {
    contact(phone: string) {
      return createHmac("sha256", key).update(phone).digest("base64url");
    },
    seal(owner: string, storeId: string, value: z.input<typeof payload>) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(JSON.stringify([owner, storeId])));
      const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload.parse(value))), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
    },
    open(owner: string, storeId: string, reference: string) {
      try {
        const bytes = Buffer.from(reference, "base64url");
        if (reference !== bytes.toString("base64url")) throw new Error();
        const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
        cipher.setAAD(Buffer.from(JSON.stringify([owner, storeId])));
        cipher.setAuthTag(bytes.subarray(12, 28));
        const plain = Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
        const data = payload.parse(JSON.parse(plain.toString()));
        if (Date.now() < data.expiresAt) return data;
      } catch {
        // Do not distinguish malformed data from another customer's reference.
      }
      throw new OrderingError("revision_conflict", "Riferimento non valido o scaduto. Verifica lo stato prima di riprovare.");
    },
  };
}
