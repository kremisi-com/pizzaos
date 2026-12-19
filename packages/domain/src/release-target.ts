export type ReleaseTarget = "pilot" | "sandbox" | "production";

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
