import { NextResponse, type NextRequest } from "next/server";
import { getExperienceMode } from "./src/composition/session-mode";
import { resolveOperationalHost } from "./src/composition/operational-host";

export async function middleware(request: NextRequest) {
  const host = resolveOperationalHost(request);
  if (!host) return new NextResponse("Indirizzo non disponibile.", { status: 404 });
  const path = request.nextUrl.pathname;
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

export const config = { matcher: ["/", "/accesso", "/registrazione", "/piattaforma/:path*", "/operazioni/:path*", "/rider/:path*", "/tester/rider-path"] };
