import { NextResponse, type NextRequest } from "next/server";
import { deployedDestinations, publicLandingRequested } from "./src/features/showcase/destinations";
import { operationalSandbox, isSandbox, sandbox, sandboxAuthority, sandboxRoutingValid } from "./src/features/showcase/sandbox";

export function middleware(request: NextRequest) {
  const host = request.headers.get("host");
  if (publicLandingRequested() || process.env.PIZZAOS_PILOT_ALIASES === "dedicated") {
    try {
      deployedDestinations(host);
      if (publicLandingRequested() && request.nextUrl.pathname === "/api/demo-request" && request.method !== "POST") {
        return new NextResponse(null, { status: 404 });
      }
      return NextResponse.next();
    } catch {
      return new NextResponse(null, { status: 404, headers: { "cache-control": "no-store" } });
    }
  }
  if (!isSandbox() && !sandboxAuthority(host)) return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (!sandboxRoutingValid() || host?.toLowerCase() !== new URL(sandbox.origin).host ||
    !(path === "/" || (path === "/api/demo-request" && !operationalSandbox()) || path === "/robots.txt" ||
      path.startsWith("/_next/static/") || path === "/brand/logo-horizontal-color.svg" ||
      path === "/brand/pattern.svg" || path === "/favicon.ico")) {
    return new NextResponse(null, { status: 404, headers: { "cache-control": "no-store" } });
  }
  return NextResponse.next();
}
