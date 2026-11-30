/** Bounded retries concern an unresolved resource, never an idle system scan. */
export function paymentRetryDelay(attempt = 0): number {
  return [30_000, 120_000, 300_000, 900_000][Math.min(3, Math.max(0, Math.trunc(attempt)))];
}
