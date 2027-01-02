import type { NextRequest } from "next/server";
import { proxyNetwork } from "@pizzaos/proxy-network";
import { sandboxDemoAuthAllowed, sandboxDemoCookies } from "@pizzaos/domain";
import { resolveClientHost, productionRequested, sandboxMode } from "@/composition/ordering-host";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };
async function proxy(request: NextRequest, context: Context): Promise<Response> {
  const endpoint = process.env.PIZZAOS_SERVICE_URL;
  const secret = process.env.PIZZAOS_PROXY_SECRET;
  if (!endpoint || !secret) return Response.json({ code: "service_unavailable", message: "Servizio ordini non configurato." }, { status: 503 });
  const host = await resolveClientHost(request.headers, request.nextUrl.origin);
  if (!host) return Response.json({ code: "not_found", message: "Sito ordini non configurato." }, { status: 404 });
  const publicOrigin = host.origin;
  const suppliedOrigin = request.headers.get("origin");
  const { path } = await context.params;
  const menuTelemetry = request.method === "POST" && path.length === 5 && path[0] === "v1" && path[1] === "pilot" && path[2] === "stores" && path[4] === "menu-telemetry";
  if (productionRequested() && path[0] === "auth" && (path[1] === "demo" || path[1]?.startsWith("sandbox-"))) {
    const headers = { "cache-control": "no-store" };
    // Sign-out reads this capability before choosing the live CSRF endpoint.
    return request.method === "GET" && path.join("/") === "auth/demo"
      ? Response.json({ active: false, enabled: false }, { headers })
      : new Response(null, { status: 403, headers });
  }
  const demoHandoff = !host.storefront && request.method === "POST" && path.join("/") === "auth/demo/handoff";
  if (request.method !== "GET" && !demoHandoff && suppliedOrigin !== publicOrigin) return Response.json({ code: "forbidden", message: "Origine richiesta non consentita." }, { status: 403 });
  if (!path.length || path.some(part => !part || part === "." || part === ".." || part.includes("/") || part.includes("\\")) || !(path[0] === "auth" || (path[0] === "v1" && path[1] === "pilot"))) return Response.json({ code: "not_found", message: "Percorso non disponibile." }, { status: 404 });
  const targetPath = (path[0] === "auth" ? "/api/pilot/" : "/") + path.map(encodeURIComponent).join("/");
  const sandbox = sandboxMode(request.headers);
  if (sandbox === "blocked" ||
    (sandbox === "operational" && path[0] === "auth" && !["session", "csrf", "signout", "demo", "sandbox-redeem"].includes(path.slice(1).join("/"))) ||
    (sandbox === "demo" && !sandboxDemoAuthAllowed(request.method, targetPath, suppliedOrigin, publicOrigin))) {
    return new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
  }
  const target = new URL(targetPath, endpoint);
  if (sandbox !== "demo" && !menuTelemetry) target.search = new URL(request.url).search;
  const headers = new Headers({ ...(!menuTelemetry ? await proxyNetwork(secret, request.headers) : {}), "x-pizzaos-proxy-secret": secret, "x-pizzaos-origin": publicOrigin });
  for (const name of menuTelemetry ? ["content-type"] : ["content-type", "cookie", "last-event-id", "accept"]) { const value = request.headers.get(name); if (value) headers.set(name, value); }
  const session=request.headers.get("x-pizzaos-checkout-session");
  if(session && /^[a-f0-9-]{36}$/.test(session) && /^\/v1\/pilot\/(quote|checkouts|groups\/[^/]+\/(quote|checkout))$/.test(targetPath))
    headers.set("x-pizzaos-checkout-session",session);
  if (sandbox === "demo") {
    const cookie = sandboxDemoCookies(headers.get("cookie") ?? "");
    if (cookie) headers.set("cookie", cookie);
    else headers.delete("cookie");
  }
  if (suppliedOrigin) headers.set("origin", suppliedOrigin);
  try {
    const response = await fetch(target, { method: request.method, headers, body: request.method === "GET" ? undefined : await request.arrayBuffer(), redirect: "manual", cache: "no-store", signal: request.signal });
    const output = new Headers();
    const location = response.headers.get("location");
    if (sandbox === "demo" && location !== null && !["/", "/poc", "/poc?errore=invito"].includes(location)) {
      return new Response(null, { status: 502, headers: { "cache-control": "no-store" } });
    }
    for (const name of ["content-type", "location", "x-accel-buffering", "retry-after", "x-request-id", "x-content-type-options"]) { const value = response.headers.get(name); if (value) output.set(name, value); }
    if (!menuTelemetry) for (const cookie of response.headers.getSetCookie()) output.append("set-cookie", cookie);
    const menuImage = request.method === "GET" && response.ok && ["menu-images", "logo-images", "header-images"].includes(path[4]) && path.length === 6;
    output.set("cache-control", menuImage ? response.headers.get("cache-control") ?? "no-store" : "no-store");
    return new Response(response.body, { status: response.status, headers: output });
  } catch {
    return Response.json({ code: "service_unavailable", message: "Connessione al servizio ordini non disponibile. Riprova." }, { status: 503 });
  }
}
export { proxy as GET, proxy as POST, proxy as PUT, proxy as PATCH };
