import type { SiteAttribution } from "@pizzaos/domain";

export type RegistrationQuery = { plan?: string; site?: string };
export function registrationParams(query: RegistrationQuery) {
  const values = new URLSearchParams();
  if (query.plan === "grow" || query.plan === "essential") values.set("plan", query.plan);
  if (typeof query.site === "string" && query.site.length <= 2048) values.set("site", query.site);
  return values.toString();
}

export function attribution(value: string | null): SiteAttribution | undefined {
  if (!value || value.length > 2048) return;
  try {
    const data: unknown = JSON.parse(value);
    if (data && typeof data === "object" && "assignments" in data && Array.isArray(data.assignments)
      && "revision" in data && Number.isSafeInteger(data.revision)) return data as SiteAttribution;
  } catch {
    // Invalid marketing parameters must not prevent registration.
  }
}

export function registrationCallback(origin: string, value?: string) {
  if (!value) return;
  try {
    const target = new URL(value);
    if (target.origin !== origin || target.pathname !== "/registrazione") return;
    return registrationParams(Object.fromEntries(target.searchParams));
  } catch { return; }
}
