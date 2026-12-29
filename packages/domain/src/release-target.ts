export type ReleaseTarget = "pilot" | "sandbox" | "production";

/** Additional browser origins on the existing technical pilot, never tenant names. */
export const pilotOrigins = {
  landing: { original: "https://www.pizzaos.app", pilot: "https://pilot.pizzaos.app" },
  admin: { original: "https://admin.pizzaos.app", pilot: "https://admin.pilot.pizzaos.app" },
  rider: { original: "https://rider.pizzaos.app", pilot: "https://rider.pilot.pizzaos.app" },
  client: { original: "https://client.pizzaos.app", pilot: "https://client.pilot.pizzaos.app" }
} as const;

export function pilotOrigin(surface: keyof typeof pilotOrigins, configured: string | undefined, target?: string): string | undefined {
  const pair = pilotOrigins[surface];
  return target === "pilot" && configured === pair.original ? pair.pilot : undefined;
}

/** Only classify trusted server configuration. Never grants access. */
export function classifyReleaseTarget(
  env: Readonly<Record<string, string | undefined>>,
): ReleaseTarget | null {
  const target = env.PIZZAOS_RELEASE_TARGET;
  const mode = env.PIZZAOS_ENVIRONMENT;
  if (target === "production" && mode === "production") return target;
  if ((target === "pilot" || target === "sandbox") && mode === "test") return target;
  return null;
}

export function commercialReleaseEnabled(target: ReleaseTarget | null): boolean {
  const enabled: readonly ReleaseTarget[] = [];
  return target !== null && enabled.includes(target);
}
