import { customerOAuthInteractionId, forwardCustomerOAuth } from "@/composition/customer-oauth-proxy";

export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path: string[] }> };

async function proxy(request: Request, { params }: Context) {
  const { path } = await params;
  const [action, uid] = path;
  if (path.length === 1 && action === "authorize" && request.method === "GET") return forwardCustomerOAuth(request, action, true);
  if (path.length === 1 && (action === "token" || action === "revoke") && request.method === "POST") return forwardCustomerOAuth(request, action, false);
  if (path.length === 2 && customerOAuthInteractionId.test(uid)
    && (action === "interaction" || (action === "authorize" && request.method === "GET"))) {
    return forwardCustomerOAuth(request, `${action}/${uid}`, true);
  }
  return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
}

export { proxy as GET, proxy as POST };
