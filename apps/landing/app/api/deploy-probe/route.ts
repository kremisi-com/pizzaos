import { deployedDestinations, publicLandingRequested } from "../../../src/features/showcase/destinations";
import { publicPocReady } from "../../../src/features/home/demo-handoff";
import { siteCredential } from "../../../src/features/showcase/server";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const sha = process.env.PIZZAOS_RELEASE_SHA;
  const headers = { "cache-control": "no-store" };
  if (!publicLandingRequested()) return new Response(null, { status: 404, headers });
  try {
    deployedDestinations(request.headers.get("host"));
  } catch {
    return new Response(null, { status: 404, headers });
  }
  if (!sha || !/^[0-9a-f]{40}$/.test(sha) || !siteCredential() || !publicPocReady()) return new Response(null, { status: 503, headers });
  return Response.json({ target: "production", mode: "public", surface: "landing", sha }, { headers });
}
