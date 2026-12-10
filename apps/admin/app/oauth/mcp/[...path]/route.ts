import { forwardMcpOAuth, mcpInteractionId } from "@/composition/mcp-oauth-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: Request, { params }: Context) {
  const { path } = await params;
  if (path.length === 1 && path[0] === "authorize" && request.method === "GET") {
    return forwardMcpOAuth(request, "/oauth/mcp/authorize", true);
  }
  if (path.length === 1 && (path[0] === "token" || path[0] === "revoke") && request.method === "POST") {
    return forwardMcpOAuth(request, `/oauth/mcp/${path[0]}`, false);
  }
  if (path.length === 1 && path[0] === "connections") {
    return forwardMcpOAuth(request, "/oauth/mcp/connections", true);
  }
  if (path.length === 2 && mcpInteractionId.test(path[1]) &&
      (path[0] === "interaction" || (path[0] === "authorize" && request.method === "GET"))) {
    return forwardMcpOAuth(request, `/oauth/mcp/${path.join("/")}`, true);
  }
  return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
}

export { proxy as GET, proxy as POST };
