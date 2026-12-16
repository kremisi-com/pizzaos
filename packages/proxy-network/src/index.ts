import ipaddr from "ipaddr.js";

/** Only pass the original platform headers. Do not copy client-provided network keys. */
export async function proxyNetwork(secret: string, source: Pick<Headers, "get">): Promise<Record<string, string>> {
  const ip = process.env.VERCEL === "1" ? source.get("x-vercel-forwarded-for") : null;
  if (!ip || ip.length > 45 || !ipaddr.isValid(ip)) return {};
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, bytes.encode(`group-network:${ip}`));
  return { "x-pizzaos-client-network": Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("") };
}
