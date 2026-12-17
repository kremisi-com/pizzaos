import rateLimit from "@fastify/rate-limit";
import { isIP } from "node:net";
import type { FastifyInstance, FastifyRequest } from "fastify";

const defaults = { ordinary: 600, access: 60, integration: 300, webhook: 600 };
type Category = keyof typeof defaults;

export function requestLimits(env: Record<string, string | undefined>) {
  const limits = { ...defaults };
  for (const category of Object.keys(defaults) as Category[]) {
    const name = "PIZZAOS_RATE_LIMIT_" + category.toUpperCase();
    const raw = env[name];
    if (raw === undefined) continue;
    if (!/^[1-9][0-9]*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error(name + " non valido.");
    limits[category] = Number(raw);
  }
  return { limits, vercel: env.VERCEL === "1" };
}

function categoryOf(request: FastifyRequest, integrations?: ReadonlySet<string>): Category {
  const route = request.routeOptions.url ?? "";
  if (route === "/v1/stripe/webhook" || route === "/v1/stripe/connect-webhook") return "webhook";
  // Session probes run on navigation, rendering and polling. They are not login attempts.
  if (request.method === "GET" && (route === "/v1/pilot/phone-verifications/:id"
    || (route === "/api/pilot/auth/*" && ["/api/pilot/auth/mode", "/api/pilot/auth/session"].includes(request.url.split("?")[0])))) {
    return "ordinary";
  }
  if (route === "/v1/site/leads" || route.startsWith("/api/pilot/auth/") || route.startsWith("/oauth/")
    || route.startsWith("/v1/pilot/phone-verifications")) return "access";
  if (integrations?.has(route) || route.startsWith("/v1/pilot/platform/integrations")) return "integration";
  return "ordinary";
}

export function registerRequestLimits(app: FastifyInstance, options: {
  requestLimits?: ReturnType<typeof requestLimits>;
  authorizeProxy?: (request: FastifyRequest) => boolean;
  mcpPublicRoutes?: ReadonlySet<string>;
}) {
  const { limits, vercel } = options.requestLimits ?? requestLimits({});
  const category = (req: FastifyRequest) => categoryOf(req, options.mcpPublicRoutes);
  app.register(rateLimit, {
    global: false, timeWindow: 60_000, cache: 10_000,
    max: request => limits[category(request)],
    keyGenerator(request) {
      const network = request.headers["x-pizzaos-client-network"];
      const forwarded = request.headers["x-vercel-forwarded-for"];
      const peer = vercel && typeof forwarded === "string" && isIP(forwarded) ? forwarded : request.ip;
      const key = typeof network === "string" && /^[a-f0-9]{64}$/.test(network) && options.authorizeProxy?.(request)
        ? "proxy:" + network : "peer:" + peer;
      return category(request) + ":" + key;
    }
  });
  // Routes are registered synchronously, including those in child plugins.
  let check: ReturnType<FastifyInstance["createRateLimit"]>;
  app.addHook("onReady", async () => { check = app.createRateLimit(); });
  app.addHook("onRequest", async (request, reply) => {
    const result = await check(request);
    if (!result.isAllowed && result.isExceeded) {
      return reply.code(429).header("retry-after", Math.max(1, Math.ceil(result.ttl / 1000)))
        .header("cache-control", "no-store").send({
          code: "rate_limited", message: "Troppe richieste. Attendi qualche minuto e riprova.", requestId: request.id
        });
    }
  });
}
