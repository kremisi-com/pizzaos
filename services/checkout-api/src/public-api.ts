import type { IncomingMessage, ServerResponse } from "node:http";
import handler from "./vercel-api";

/** Never start the technical pilot from a commercial artifact. */
export default async function publicApi(request: IncomingMessage, response: ServerResponse) {
  if (process.env.PIZZAOS_RELEASE_TARGET !== "production" || process.env.PIZZAOS_PRODUCTION_MODE !== "public") {
    response.writeHead(503, { "content-type": "application/json", "cache-control": "no-store" });
    response.end(JSON.stringify({ code: "service_unavailable" }));
    return;
  }
  return handler(request, response);
}
