/** Other configurations that reuse a POC spec retain their existing HTTP origins. */
export function pocOrigin(surface: "landing" | "client" | "admin"): string {
  const ports = { landing: 3010, client: 3001, admin: 3002 };
  const protocol = process.env.PIZZAOS_E2E_POC_HTTPS === "1" ? "https" : "http";
  return `${protocol}://127.0.0.1:${ports[surface]}`;
}
