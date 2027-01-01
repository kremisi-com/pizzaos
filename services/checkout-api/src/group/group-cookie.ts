const name = "pizzaos-group-access=";

/** Invalid or malformed cookies carry no identity. Only group routes may issue a new one. */
export function readGroupCapability(cookie: string | undefined): string | undefined {
  const raw = cookie?.split(";").map(part => part.trim()).find(part => part.startsWith(name))?.slice(name.length);
  if (!raw) return undefined;
  try {
    const value = decodeURIComponent(raw);
    return /^[A-Za-z0-9_-]{32,100}$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
