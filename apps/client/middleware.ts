import { NextResponse, type NextRequest } from "next/server";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { getExperienceMode } from "./src/composition/session-mode";
import { resolveClientHost, sandboxMode } from "./src/composition/ordering-host";

const demoPage = /^\/(?:poc|menu|products|product\/[^/]+|cart|checkout|orders|group-order|rewards|profile)?$/;

export async function middleware(request: NextRequest) {
  const sandbox = sandboxMode(request.headers);
  const route = request.nextUrl.pathname;
  if (sandbox === "blocked") return new NextResponse(null, { status: 404 });
  if (sandbox === "demo") {
    if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse(null, { status: 404 });
    if (!demoPage.test(route) ||
      await getExperienceMode(request.headers, request.headers.get("cookie") ?? "") !== "demo") {
      const redirect = NextResponse.redirect(sandboxDemoOrigins.landing, { headers: { "cache-control": "no-store" } });
      const release = process.env.PIZZAOS_SANDBOX_RELEASE_ID;
      if (release) redirect.headers.set("x-sandbox-release", release);
      return redirect;
    }
    const response = NextResponse.next();
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Content-Security-Policy", `connect-src 'self'; img-src 'self' data: blob:; frame-src 'none'; form-action 'self' ${sandboxDemoOrigins.landing}`);
    return response;
  }
  if (route === "/api/deploy-probe" || route.startsWith("/oauth/") ||
    route.startsWith("/.well-known/") || route === "/order-push-sw.js" || route === "/termini") return NextResponse.next();
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/ordina/") && request.nextUrl.searchParams.has("payment_intent_client_secret")) {
    const clean = request.nextUrl.clone();
    clean.search = "";
    const reference = request.nextUrl.searchParams.get("tentativo");
    const targeted = pathname === "/ordina/checkout" && request.nextUrl.searchParams.get("ordine") === "1";
    if (reference) clean.hash = (targeted ? "ritorno-ordine=" : "ritorno-satispay=") + encodeURIComponent(reference);
    return NextResponse.redirect(clean, { headers: { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" } });
  }
  const routedHeaders = new Headers(request.headers);
  routedHeaders.delete("x-pizzaos-private-order-page");
  if (["/ordina/ordini", "/ordina/checkout", "/accesso", "/accesso/telefono"].includes(pathname)) {
    routedHeaders.set("x-pizzaos-private-order-page", "1");
  }
  const next = () => NextResponse.next({ request: { headers: routedHeaders } });
  if (pathname === "/" || pathname === "/accesso" || pathname === "/accesso/telefono") return next();
  const host = await resolveClientHost(request.headers, request.nextUrl.origin);
  const isDemoRoute = request.nextUrl.pathname === "/poc" || request.nextUrl.pathname.startsWith("/poc/");
  if (isDemoRoute && !host?.storefront) return next();
  const mode = host?.storefront ? "live" : await getExperienceMode(request.headers, request.headers.get("cookie") ?? "");
  const isLiveRoute = request.nextUrl.pathname === "/ordina" || request.nextUrl.pathname.startsWith("/ordina/");
  if ((mode === "demo" && isLiveRoute) || (mode === "live" && !isLiveRoute)) {
    if (!host && process.env.PIZZAOS_ORDERING_DOMAIN) return next();
    const liveTarget = request.nextUrl.pathname === "/orders" ? "/ordina/ordini"
      : request.nextUrl.pathname === "/cart" ? "/ordina/carrello"
      : request.nextUrl.pathname === "/checkout" ? "/ordina/checkout" : "/ordina";
    const target = new URL(mode === "demo" ? "/" : liveTarget, host?.origin ?? request.nextUrl.origin);
    return NextResponse.redirect(target);
  }
  return next();
}

export const config = { matcher: ["/", "/accesso/:path*", "/menu/:path*", "/products/:path*", "/product/:path*", "/cart/:path*", "/checkout/:path*", "/orders/:path*", "/group-order/:path*", "/rewards/:path*", "/profile/:path*", "/ordina/:path*", "/poc/:path*",
  "/termini", "/order-push-sw.js", "/api/deploy-probe", "/oauth/:path*", "/.well-known/:path*"] };
