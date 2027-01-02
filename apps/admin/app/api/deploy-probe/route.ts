import { resolveOperationalHost, productionRequested } from "../../../src/composition/operational-host";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const sha = process.env.PIZZAOS_RELEASE_SHA;
  const host = resolveOperationalHost(request);
  const headers = { "cache-control": "no-store" };
  if (!host || !productionRequested()) return new Response(null, { status: 404, headers });
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) return new Response(null, { status: 503, headers });
  return Response.json({ target: "production", mode: "public", surface: host.surface, sha }, { headers });
}
