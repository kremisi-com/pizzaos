import { NextResponse, type NextRequest } from "next/server";
import { getExperienceMode } from "./src/composition/session-mode";
import { resolveClientHost } from "./src/composition/ordering-host";

export async function middleware(request: NextRequest) {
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

export const config = { matcher: ["/", "/accesso/:path*", "/menu/:path*", "/products/:path*", "/product/:path*", "/cart/:path*", "/checkout/:path*", "/orders/:path*", "/group-order/:path*", "/rewards/:path*", "/profile/:path*", "/ordina/:path*", "/poc/:path*"] };
