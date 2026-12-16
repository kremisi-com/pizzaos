/** Opaque in-memory session. Never add it to the cart, payment or retry payload. */
export function checkoutSession() {
  const sessions = new Map<string, { id: string; expires: number }>();
  return async function measured<T>(
    key: string,
    confirm: boolean,
    send: (headers: Record<string, string>) => Promise<T>,
  ) {
    if (typeof window === "undefined" || !globalThis.crypto?.randomUUID) return send({});
    let current = sessions.get(key);
    if (!current || current.expires <= Date.now()) {
      current = { id: crypto.randomUUID(), expires: Date.now() + 86400000 };
      sessions.set(key, current);
    }
    const result = await send({ "x-pizzaos-checkout-session": current.id });
    if (confirm && sessions.get(key) === current) sessions.delete(key);
    return result;
  };
}
