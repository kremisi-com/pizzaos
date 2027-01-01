import type { IndividualCheckout } from "@pizzaos/domain";
import { copyIndividualCart, isIndividualCart, orderStorageKey } from "./draft";

const KEY = "pizzaos.individual-checkout.v1";

export type RetainCheckoutLock = (until: Promise<void>) => void;

/** Never queue a submission. Retain the lock for the POST and, without storage, until resolution. */
export async function withCheckoutLock<T>(change: (retain?: RetainCheckoutLock) => T, ifBusy?: () => void): Promise<T | undefined> {
  const key = orderStorageKey(KEY);
  if (!navigator.locks) return change();
  return new Promise<T | undefined>((resolve, reject) => {
    void navigator.locks.request(key, { ifAvailable: Boolean(ifBusy) }, lock => {
      if (key !== orderStorageKey(KEY)) return resolve(undefined);
      if (!lock) { ifBusy?.(); return resolve(undefined); }
      let held: Promise<void> | undefined;
      resolve(change(until => { held = until; }));
      return held;
    }).catch(reject);
  });
}

export interface IndividualCheckoutAttempt {
  key: string;
  actorId?: string;
  input?: IndividualCheckout;
  orderId?: string;
}

/** Keep only the original retry payload, never provider credentials or response secrets. */
export function createCheckoutAttempt(actorId: string, input: IndividualCheckout): IndividualCheckoutAttempt {
  return { key: input.idempotencyKey, actorId, input: {
    cart: copyIndividualCart(input.cart), fingerprint: input.fingerprint,
    phone: input.phone, ...(input.simulation ? { simulation: input.simulation } : {}), ...(input.wallet ? { wallet: input.wallet } : {}), method: input.method, idempotencyKey: input.idempotencyKey
  } };
}

export function readCheckoutAttempt(storage: Pick<Storage, "getItem">): IndividualCheckoutAttempt | null {
  const raw: unknown = JSON.parse(storage.getItem(orderStorageKey(KEY)) ?? "null");
  if (!raw || typeof raw !== "object" || !("key" in raw) || typeof raw.key !== "string") return null;
  // Old key-only attempts remain blocking: their original request cannot safely be reconstructed.
  if (!("version" in raw) || raw.version !== 1 || !("actorId" in raw) || typeof raw.actorId !== "string"
    || !("input" in raw) || !raw.input || typeof raw.input !== "object") return { key: raw.key };
  const input = raw.input;
  if (!("cart" in input) || !isIndividualCart(input.cart)
    || !("fingerprint" in input) || typeof input.fingerprint !== "string"
    || !("phone" in input) || typeof input.phone !== "string"
    || !("method" in input) || (input.method !== "cash" && input.method !== "card")
    || ("simulation" in input && (input.method !== "card" || "wallet" in input || (input.simulation !== "paid" && input.simulation !== "declined")))
    || ("wallet" in input && (input.wallet !== "satispay" || input.method !== "card"))
    || !("idempotencyKey" in input) || input.idempotencyKey !== raw.key) return { key: raw.key };
  const attempt = createCheckoutAttempt(raw.actorId, {
    cart: input.cart, fingerprint: input.fingerprint, phone: input.phone,
    ...("simulation" in input && (input.simulation === "paid" || input.simulation === "declined") ? { simulation: input.simulation } : {}),
    ...("wallet" in input ? { wallet: "satispay" as const } : {}), method: input.method, idempotencyKey: raw.key
  });
  if ("orderId" in raw && typeof raw.orderId === "string") attempt.orderId = raw.orderId;
  return attempt;
}

export function writeCheckoutAttempt(storage: Pick<Storage, "setItem">, attempt: IndividualCheckoutAttempt): void {
  if (!attempt.actorId || !attempt.input) return;
  storage.setItem(orderStorageKey(KEY), JSON.stringify({ version: 1, ...createCheckoutAttempt(attempt.actorId, attempt.input),
    ...(attempt.orderId ? { orderId: attempt.orderId } : {}) }));
}

export function removeCheckoutAttempt(storage: Pick<Storage, "removeItem">): void {
  storage.removeItem(orderStorageKey(KEY));
}
