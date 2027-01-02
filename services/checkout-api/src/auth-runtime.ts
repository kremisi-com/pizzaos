import { Auth, type AuthConfig } from "@auth/core";
import Google from "@auth/core/providers/google";
import { UnknownAction } from "@auth/core/errors";
import Nodemailer from "@auth/core/providers/nodemailer";
import PostgresAdapter from "@auth/pg-adapter";
import { createTransport } from "nodemailer";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { pilotOrigins, type IndividualActor } from "@pizzaos/domain";
import { createDemoAccess, DEMO_EMAIL } from "./demo-access";
import { authDiagnosticPhases, type AuthDiagnosticPhase, type Diagnostics } from "./diagnostics";
import { orderingSubdomainForOrigin } from "./ordering-sites";

export interface OrderingAuthOptions {
  pool: Pool; secret: string; proxySecret: string; origins: string[];
  orderingDomain?: string;
  orderingAuthOrigin?: string;
  googleClientId: string; googleClientSecret: string; smtpUrl: string; emailFrom: string;
  siteProxySecret?: string;
  pocPublicKey?: import("node:crypto").KeyObject;
  demoPassword?: string;
  demoHandoff?: { secret: string; origin: string };
  diagnostics?: Diagnostics;
  onSessionEnded?: (sessionId: string) => Promise<void>;
}
function equalSecret(actual: unknown, expected: string): boolean {
  if (typeof actual !== "string") return false;
  const a = Buffer.from(actual); const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Only the server reads the HttpOnly Auth.js cookie. Its digest can identify a delivery binding without storing credentials. */
function sessionDigest(cookie: string, secure: boolean): string {
  const name = `${secure ? "__Secure-" : ""}authjs.session-token`;
  const parts = cookie.split(";").map(item => item.trim()).map(item => { const index = item.indexOf("="); return [item.slice(0, index), item.slice(index + 1)] as const; });
  let token = parts.find(([key]) => key === name)?.[1];
  if (!token) token = parts.filter(([key]) => key.startsWith(`${name}.`) && /^\d+$/.test(key.slice(name.length + 1)))
    .sort(([left], [right]) => Number(left.slice(name.length + 1)) - Number(right.slice(name.length + 1))).map(([, value]) => value).join("");
  return token ? createHash("sha256").update(token).digest("hex") : "";
}
function authenticatedActor(id: string, user?: { email: string; name: string | null }): IndividualActor | null {
  if (!user?.email || user.email.toLowerCase() === DEMO_EMAIL) return null;
  return { id, email: user.email.toLowerCase(), name: user.name?.trim() || user.email.split("@")[0] };
}

/** Auth.js owns identity in this service, independently of the application UIs. */
export function createOrderingAuth(options: OrderingAuthOptions) {
  const adapter = PostgresAdapter(options.pool);
  const demo = createDemoAccess({ secret: options.secret, password: options.demoPassword, handoff: options.demoHandoff, pocPublicKey: options.pocPublicKey });
  const pairs = [pilotOrigins.admin, pilotOrigins.rider, pilotOrigins.client]
    .filter(pair => options.origins.includes(pair.original) && options.origins.includes(pair.pilot));
  const tenantOrigin = (origin: string) => !!options.orderingDomain && !options.origins.includes(origin) && !!orderingSubdomainForOrigin(origin, options.orderingDomain);
  const knownOrigin = (value: unknown): value is string => typeof value === "string" && (options.origins.includes(value) || tenantOrigin(value));
  function originOf(request: Pick<FastifyRequest, "headers">): string {
    const origin = request.headers["x-pizzaos-origin"];
    if (!knownOrigin(origin)) throw new Error("Origine non consentita.");
    return origin;
  }
  // Tenant orders and their Google redirect proxy must use the same provider secret.
  const customerSecret = createHmac("sha256", options.secret).update("pizzaos:customer-adult:v1").digest("hex");
  function customerOrigin(origin: string) {
    return tenantOrigin(origin) || origin === options.orderingAuthOrigin ||
      (origin === pilotOrigins.client.pilot && pairs.includes(pilotOrigins.client)) ||
      (!options.orderingAuthOrigin && !/^(?:admin|rider)\./.test(new URL(origin).hostname) &&
        !/^http:\/\/(?:127\.0\.0\.1|localhost):3002$/.test(origin));
  }
  function config(origin: string, authPhase: AuthDiagnosticPhase, requireAdult = customerOrigin(origin), expectedSigninRejection = false): AuthConfig {
    const customer = customerOrigin(origin);
    const guardedAdapter: NonNullable<AuthConfig["adapter"]> = {
      ...adapter,
      async getSessionAndUser(token) {
        const pair = await adapter.getSessionAndUser?.(token);
        if (!pair || requireAdult && !("adult_declared_at" in pair.user && pair.user.adult_declared_at)) return null;
        return pair;
      },
      ...(customer ? {
        async createSession({ userId, sessionToken, expires }: { userId: string; sessionToken: string; expires: Date }) {
          const saved = await options.pool.query(
            `WITH declared AS (UPDATE users SET
               customer_registration_started=customer_registration_started OR adult_declared_at IS NULL,
               adult_declared_at=clock_timestamp() WHERE id=$1 RETURNING id)
             INSERT INTO sessions ("userId",expires,"sessionToken") SELECT id,$2,$3 FROM declared
             RETURNING "sessionToken","userId",expires`, [userId, expires, sessionToken]);
          if (!saved.rowCount) throw new Error("Per continuare devi essere maggiorenne");
          return { userId, sessionToken, expires };
        }
      } : {})
    };
    const proxyOrigin = options.orderingDomain && options.orderingAuthOrigin;
    const pair = pairs.find(item => origin === item.original || origin === item.pilot);
    const callback = pair?.original ?? (proxyOrigin && (origin === proxyOrigin || tenantOrigin(origin)) ? proxyOrigin : undefined);
    const googleRedirectProxy = callback && `${callback}/api/pilot/auth`;
    return {
      secret: customer ? customerSecret : options.secret, adapter: guardedAdapter, basePath: "/api/pilot/auth", trustHost: true,
      useSecureCookies: origin.startsWith("https:"),
      session: { strategy: "database", maxAge: 30 * 24 * 60 * 60 },
      pages: { signIn: "/accesso", verifyRequest: "/accesso?verifica=1", error: "/accesso" },
      providers: [
        // Linking is limited to Google's cryptographically authenticated profile
        // and the verified-email guard below; magic-link identity uses that email.
        Google({ clientId: options.googleClientId, clientSecret: options.googleClientSecret, allowDangerousEmailAccountLinking: true,
          ...(googleRedirectProxy ? { redirectProxyUrl: googleRedirectProxy } : {}) }),
        Nodemailer({ server: options.smtpUrl, from: options.emailFrom, maxAge: 15 * 60,
          async sendVerificationRequest({ identifier, url }) {
            const result = await createTransport(options.smtpUrl).sendMail({ to: identifier, from: options.emailFrom, subject: "Accedi a PizzaOS", text: `Apri questo link per accedere a PizzaOS:\n${url}\n\nIl link scade tra 15 minuti. Se non hai richiesto l'accesso, ignora questa email.` });
            if (result.rejected.length || (result.pending?.length ?? 0)) throw new Error("Email non consegnata.");
          }
        })
      ],
      callbacks: {
        async signIn({ account, profile, user }) { return user.email?.trim().toLowerCase() !== DEMO_EMAIL && (account?.provider !== "google" || profile?.email_verified === true); },
        async redirect({ url }) { const target = new URL(url, origin); return target.origin === origin ? target.href : origin; },
        async session({ session, user }) { return { ...session, user: { ...session.user, id: String(user.id) } }; }
      },
      logger: {
        error(error) {
          const expected = expectedSigninRejection && error instanceof UnknownAction;
          options.diagnostics?.report(error, { operation: "authentication", provider: "authjs", authPhase,
            ...(expected ? { code: "auth_signin_method_not_allowed", category: "expected" } : {}) });
        },
        warn() { options.diagnostics?.record("authentication_warning", { operation: "authentication", provider: "authjs", authPhase }); }
      }
    };
  }
  function sessionId(request: Pick<FastifyRequest, "headers">): string {
    return sessionDigest(typeof request.headers.cookie === "string" ? request.headers.cookie : "", originOf(request).startsWith("https:"));
  }
  return {
    sessionId,
    isCustomerOrigin: customerOrigin,
    async isSessionActive(id: string, customerId: string): Promise<boolean> {
      if (!id || !/^\d+$/.test(customerId)) return false;
      const sessions = await options.pool.query<{ sessionToken: string }>('SELECT "sessionToken" FROM sessions WHERE "userId"=$1 AND expires > now()', [customerId]);
      return sessions.rows.some(row => createHash("sha256").update(row.sessionToken).digest("hex") === id);
    },
    async resolveAccount(actorId: string): Promise<IndividualActor | null> {
      if (!/^\d+$/.test(actorId)) return null;
      const { rows: [user] } = await options.pool.query<{ email: string; name: string | null }>(
        "SELECT email,name FROM users WHERE id=$1", [actorId]
      );
      return authenticatedActor(actorId, user);
    },
    async resolveActiveSession(id: string, actorId: string): Promise<IndividualActor | null> {
      if (!/^[a-f0-9]{64}$/.test(id) || !/^\d+$/.test(actorId)) return null;
      const { rows: [match] } = await options.pool.query<{ email: string; name: string | null }>(
        `SELECT u.email,u.name FROM sessions s JOIN users u ON u.id=s."userId"
          WHERE u.id=$1 AND s.expires>now() AND encode(sha256(convert_to(s."sessionToken",'UTF8')),'hex')=$2`,
        [actorId, id]);
      return authenticatedActor(actorId, match);
    },
    isDemoRequest(request: FastifyRequest) {
      const origin = originOf(request);
      return !tenantOrigin(origin) && demo.isActive(typeof request.headers.cookie === "string" ? request.headers.cookie : "", origin);
    },
    authorizeProxy(request: Pick<FastifyRequest, "headers" | "method"> & { routeOptions: { url?: string } }) {
      const origin = request.headers["x-pizzaos-origin"];
      if (!knownOrigin(origin)) return false;
      if (equalSecret(request.headers["x-pizzaos-proxy-secret"], options.proxySecret)) return true;
      // The landing credential is domain-separated and only valid on the three acquisition routes.
      const siteSecret = options.siteProxySecret ?? options.demoHandoff?.secret;
      if (!siteSecret || !options.origins.includes(origin) || request.headers.cookie
        || options.siteProxySecret && origin !== pilotOrigins.admin.original) return false;
      const route = request.routeOptions?.url;
      if (!(request.method === "GET" && route === "/v1/site") &&
          !(request.method === "POST" && (route === "/v1/site/events" || route === "/v1/site/leads"))) return false;
      const key = createHmac("sha256", siteSecret).update("pizzaos:site-proxy:v1").digest("hex");
      return equalSecret(request.headers["x-pizzaos-proxy-secret"], key);
    },
    async authHandler(request: FastifyRequest): Promise<Response> {
      const origin = originOf(request);
      const headers = new Headers();
      for (const name of ["cookie", "content-type", "origin"]) { const value = request.headers[name]; if (typeof value === "string") headers.set(name, value); }
      headers.set("host", new URL(origin).host);
      const body = request.method === "GET" ? undefined : typeof request.body === "string" ? request.body : JSON.stringify(request.body);
      const webRequest = new Request(new URL(request.url, origin), { method: request.method, headers, body });
      const path = new URL(webRequest.url).pathname;
      const tenant = tenantOrigin(origin);
      if (path.includes("//")) return Response.json({ code: "forbidden", message: "Per continuare devi essere maggiorenne" }, { status: 403 });
      if (customerOrigin(origin) && request.method === "POST" && /^\/api\/pilot\/auth\/signin(?:\/|$)/.test(path)) {
        const values = new URLSearchParams(body).getAll("adult");
        if (values.length !== 1 || values[0] !== "1") {
          return Response.json({ code: "forbidden", message: "Per continuare devi essere maggiorenne" }, { status: 403 });
        }
      }
      if (tenant && path.startsWith("/api/pilot/auth/demo")) {
        if (request.method === "GET" && path === "/api/pilot/auth/demo") {
          return Response.json({ enabled: false, active: false }, { headers: { "cache-control": "no-store" } });
        }
        return Response.json({ code: "not_found", message: "Accesso demo non disponibile." }, { status: 404 });
      }
      const demoResponse = tenant ? undefined : await demo.handle(webRequest.clone());
      if (demoResponse) return demoResponse;
      if (new URL(webRequest.url).pathname === "/api/pilot/auth/session" && demo.isActive(headers.get("cookie") ?? "", origin)) return Response.json(null, { headers: { "cache-control": "no-store" } });
      const endingSession = path === "/api/pilot/auth/signout" && request.method === "POST" ? sessionId(request) : "";
      const segments = path.startsWith("/api/pilot/auth/") ? path.slice("/api/pilot/auth/".length).split("/").filter(Boolean) : [];
      const [action] = segments;
      const validAction = segments.length === 1 || segments.length === 2 && ["signin", "callback", "webauthn-options"].includes(action ?? "");
      const authPhase = validAction ? authDiagnosticPhases.find(phase => phase !== "session-lookup" && phase === action) ?? "unknown" : "unknown";
      // Provider sign-in endpoints require POST; Auth.js rejects a GET with UnknownAction.
      const expectedSigninRejection = request.method === "GET" && /^\/api\/pilot\/auth\/signin\/(?:google|nodemailer)\/?$/.test(path);
      const response = await Auth(webRequest, config(origin, authPhase, customerOrigin(origin), expectedSigninRejection));
      if (endingSession && response.status < 400 && response.headers.getSetCookie().some(value => /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?=;/.test(value))) await options.onSessionEnded?.(endingSession);
      const output = new Headers(response.headers);
      output.set("cache-control", "no-store");
      if (response.headers.getSetCookie().some(value => /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?=[^;]/.test(value) && !/Max-Age=0(?:;|$)/i.test(value))) output.append("set-cookie", demo.clearSession(origin));
      return new Response(response.body, { status: response.status, headers: output });
    },
    async authenticate(request: FastifyRequest): Promise<IndividualActor | null> {
      const origin = originOf(request);
      if (!tenantOrigin(origin) && demo.isActive(typeof request.headers.cookie === "string" ? request.headers.cookie : "", origin)) throw Object.assign(new Error("La demo non può accedere alle operazioni reali."), { statusCode: 403, code: "demo_session" });
      const route = request.routeOptions?.url ?? "";
      const purchase = /^\/v1\/pilot\/(checkouts|groups|orders\/:id\/additions)(?:\/|$)/.test(route);
      const response = await Auth(new Request(`${origin}/api/pilot/auth/session`, { headers: { cookie: typeof request.headers.cookie === "string" ? request.headers.cookie : "" } }), config(origin, "session-lookup", purchase || customerOrigin(origin)));
      const session: unknown = await response.json();
      if (!session || typeof session !== "object" || !("user" in session)) return null;
      const user = session.user;
      if (!user || typeof user !== "object" || !("id" in user) || !("email" in user) || typeof user.email !== "string" || !user.email) return null;
      if (user.email.trim().toLowerCase() === DEMO_EMAIL) return null;
      const name = "name" in user && typeof user.name === "string" && user.name.trim() ? user.name : user.email.split("@")[0];
      return { id: String(user.id), email: user.email.toLowerCase(), name };
    }
  };
}
