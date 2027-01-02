import { sandboxMode, productionRequested } from "../../../src/composition/ordering-host";

export const dynamic = "force-dynamic";

type DeployProbePayload = {
  app: "pizzaos-client";
  environment?: string;
  forwardedHost: string | null;
  forwardedProto: string | null;
  host: string | null;
  reachedApp: true;
  region?: string;
  timestamp: string;
  vercelUrl?: string;
};

function productionProbe(request: Request) {
  const sha = process.env.PIZZAOS_RELEASE_SHA;
  const host = request.headers.get("host")?.toLowerCase();
  const headers = { "cache-control": "no-store" };
  if (host !== "client.pizzaos.app" || sandboxMode(request.headers) !== "off") return new Response(null, { status: 404, headers });
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) return new Response(null, { status: 503, headers });
  return Response.json({ target: "production", mode: "public", surface: "client", sha }, { headers });
}

export function GET(request: Request): Response
{
  if (productionRequested()) return productionProbe(request);
  const headers = request.headers;
  const payload: DeployProbePayload = {
    app: "pizzaos-client",
    environment: process.env.VERCEL_ENV,
    forwardedHost: headers.get("x-forwarded-host"),
    forwardedProto: headers.get("x-forwarded-proto"),
    host: headers.get("host"),
    reachedApp: true,
    region: process.env.VERCEL_REGION,
    timestamp: new Date().toISOString(),
    vercelUrl: process.env.VERCEL_URL
  };

  console.info("pizzaos-client deploy probe reached app", {
    forwardedHost: payload.forwardedHost,
    host: payload.host,
    region: payload.region
  });

  return Response.json(payload, {
    headers: {
      "cache-control": "no-store"
    }
  });
}
