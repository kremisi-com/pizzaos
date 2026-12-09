import { forwardMcpOAuth } from "@/composition/mcp-oauth-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return forwardMcpOAuth(request, "/.well-known/oauth-authorization-server", false);
}
