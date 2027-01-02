import { NextResponse, type NextRequest } from "next/server";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { getExperienceMode } from "./src/composition/session-mode";
import { resolveOperationalHost, productionRequested, sandboxMode } from "./src/composition/operational-host";

const demoPage = /^\/(?:poc(?:\/[^/]+)?)?$/;

export async function middleware(request: NextRequest) {
  const response = await routeRequest(request);
  if (sandboxMode(request.headers) === "operational") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Content-Security-Policy", "connect-src 'self'; img-src 'self' data: blob:; frame-src 'none'; form-action 'self'; worker-src 'none'; script-src 'self' 'unsafe-inline'");
  }
  return response;
}

async function routeRequest(request: NextRequest) {
  const sandbox = sandboxMode(request.headers);
  const route = request.nextUrl.pathname;
  if (productionRequested() && (route.startsWith("/poc") || route === "/tester/rider-path")) return new NextResponse(null, { status: 404 });
  if (sandbox === "blocked") return new NextResponse(null, { status: 404 });
  if (sandbox === "operational") {
    if (route === "/invito") return NextResponse.next();
    const origin = resolveOperationalHost(request)?.origin;
    if (!origin) return new NextResponse(null, { status: 404 });
    if (route.startsWith("/accesso")) return NextResponse.redirect(new URL("/invito", origin));
    if (route !== "/" && !/^\/(?:operazioni|piattaforma|rider)(?:\/|$)/.test(route)) {
      return new NextResponse(null, { status: 404 });
    }
  } else if (route === "/invito") return new NextResponse(null, { status: 404 });
  if (sandbox === "demo") {
    if (request.method !== "GET" && request.method !== "HEAD") return new NextResponse(null, { status: 404 });
    if (!demoPage.test(route) ||
      await getExperienceMode(request.headers, request.headers.get("cookie") ?? "", sandboxDemoOrigins.admin) !== "demo") {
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
  if (route.startsWith("/poc") || route.startsWith("/oauth/") ||
    route.startsWith("/.well-known/") || route === "/rider-push.js") return NextResponse.next();
  const host = resolveOperationalHost(request);
  if (!host) return new NextResponse("Indirizzo non disponibile.", { status: 404 });
  const path = request.nextUrl.pathname;
  if (path === "/proposta" || path === "/piattaforma/proposte") {
    if (host.surface !== "admin") return NextResponse.redirect(new URL("/", host.origin));
    if (path === "/proposta" || await getExperienceMode(request.headers, request.headers.get("cookie") ?? "", host.origin) !== "demo") {
      const headers = new Headers(request.headers);
      headers.set("x-pizzaos-private-page","1");
      const response=NextResponse.next({request:{headers}});
      response.headers.set("Referrer-Policy","no-referrer");
      response.headers.set("X-Frame-Options","DENY");
      response.headers.set("Cache-Control","private, no-store");
      return response;
    }
  }
  const operations = path === "/operazioni" || path.startsWith("/operazioni/");
  const onboarding = path === "/registrazione" || path === "/piattaforma" || path.startsWith("/piattaforma/");
  const tester = path === "/tester/rider-path";
  const rider = path === "/rider" || path.startsWith("/rider/");
  if (host.separateHosts && ((host.surface === "rider" && (operations || onboarding || tester)) || (host.surface === "admin" && rider))) {
    return NextResponse.redirect(new URL("/", host.origin));
  }
  if ((operations || onboarding || tester || rider) && await getExperienceMode(request.headers, request.headers.get("cookie") ?? "", host.origin) === "demo") {
    return NextResponse.redirect(new URL("/", host.origin));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/invito", "/proposta", "/", "/accesso", "/registrazione", "/piattaforma/:path*", "/operazioni/:path*", "/rider/:path*", "/tester/rider-path",
  "/poc/:path*", "/rider-push.js", "/oauth/:path*", "/.well-known/:path*"] };
