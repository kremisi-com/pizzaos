import { proxyNetwork } from "@pizzaos/proxy-network";
import { resolveClientHost } from "./ordering-host";

export const customerOAuthInteractionId = /^[A-Za-z0-9_-]{20,128}$/;
const headersWithoutCache = { "cache-control": "no-store" };

export async function forwardCustomerOAuth(request: Request, path: string, browser: boolean) {
  const host = await resolveClientHost(request.headers);
  if (!host || host.storefront) return new Response(null, { status: 404, headers: headersWithoutCache });
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  if (!endpoint || !secret) return new Response(null, { status: 503, headers: headersWithoutCache });
  const target = new URL(`/oauth/mcp/customer/${path}`, endpoint);
  target.search = new URL(request.url).search;
  const headers = new Headers({ ...await proxyNetwork(secret, request.headers), "x-pizzaos-origin": host.origin, "x-pizzaos-proxy-secret": secret });
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  if (browser) {
    for (const name of ["cookie", "origin"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (request.method === "POST" && headers.get("origin") !== host.origin) {
      return new Response(null, { status: 403, headers: headersWithoutCache });
    }
  }
  try {
    const body = request.method === "POST" ? await request.arrayBuffer() : undefined;
    if (body && body.byteLength > 16_384) return new Response(null, { status: 413, headers: headersWithoutCache });
    const response = await fetch(target, { method: request.method, headers, body, redirect: "manual", cache: "no-store", signal: request.signal });
    const output = new Headers(headersWithoutCache);
    for (const name of ["location", "content-type", "content-security-policy", "referrer-policy", "x-content-type-options", "www-authenticate", "retry-after", "x-request-id"]) {
      const value = response.headers.get(name);
      if (value) output.set(name, value);
    }
    if (browser) for (const cookie of response.headers.getSetCookie()) output.append("set-cookie", cookie);
    return new Response(response.body, { status: response.status, headers: output });
  } catch {
    return new Response(null, { status: 503, headers: headersWithoutCache });
  }
}
