// @vitest-environment node
import { createHmac } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { forwardMcpOAuth } from "../apps/admin/src/composition/mcp-oauth-proxy";
import { forwardCustomerOAuth } from "../apps/client/src/composition/customer-oauth-proxy";
import { getExperienceMode as adminMode } from "../apps/admin/src/composition/session-mode";
import { getExperienceMode as clientMode } from "../apps/client/src/composition/session-mode";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it.each([
  { name: "admin", oauth: forwardMcpOAuth, mode: adminMode },
  { name: "client", oauth: forwardCustomerOAuth, mode: clientMode }
])("$name preserves network isolation for OAuth and demo sessions", async ({ name, oauth, mode }) => {
  const origin = "https://" + name + ".example.org";
  const secret = "local-proxy-test";
  vi.stubEnv("PIZZAOS_APP_ORIGIN", origin);
  vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.example.org");
  vi.stubEnv("PIZZAOS_PROXY_SECRET", secret);
  vi.stubEnv("VERCEL", "1");
  const networks: (string | null)[] = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo, init: RequestInit) => {
    networks.push(new Headers(init.headers).get("x-pizzaos-client-network"));
    return new Response(null, { status: 429, headers: { "retry-after": "42", "x-request-id": "abc" } });
  });
  for (const ip of ["192.0.2.1", "192.0.2.2"]) {
    const headers = new Headers({ host: new URL(origin).host, "x-vercel-forwarded-for": ip, "x-pizzaos-client-network": "invalid" });
    const response = await oauth(new Request(origin, { headers }), "token", false);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("x-request-id")).toBe("abc");
    expect(await mode(headers, "pizzaos.demo-session=opaque")).toBe("live");
    const digest = createHmac("sha256", secret).update("group-network:" + ip).digest("hex");
    expect(networks.slice(-2)).toEqual([digest, digest]);
  }
});
