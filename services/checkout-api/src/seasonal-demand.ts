export function forecastOrders(samples: readonly number[]) {
  if (samples.length < 4) return { expected: null, lower: null, upper: null };
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    expected: sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2),
    lower: sorted[Math.max(0, Math.ceil(sorted.length * 0.1) - 1)],
    upper: sorted[Math.ceil(sorted.length * 0.9) - 1]
  };
}
