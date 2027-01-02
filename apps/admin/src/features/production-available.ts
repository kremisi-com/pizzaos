export function productionAvailable() {
  return process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION_AVAILABLE === "true";
}
