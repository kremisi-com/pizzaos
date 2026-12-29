import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { sandboxDemoOrigins, sandboxRiderOrigin, type IndividualActor } from "@pizzaos/domain";
import type { createOrderingAuth } from "./auth-runtime";
import { cookie } from "./auth-session-cookie";
import { DEMO_EMAIL } from "./demo-access";
import { OrderingError } from "./ordering-error";

const origins = {
  admin: sandboxDemoOrigins.admin,
  client: sandboxDemoOrigins.client,
  rider: sandboxRiderOrigin
};
const sessionCookie = "__Host-pizzaos-sandbox";
const invite = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)).refine(value => value !== DEMO_EMAIL),
  name: z.string().trim().min(1).max(255).regex(/^[^\p{Cc}]+$/u),
  surface: z.enum(["admin", "client", "rider"]),
  requestId: z.uuid().toLowerCase()
});
const redemption = z.strictObject({
  token: z.string().regex(/^[\w-]{43}\.[\w-]{43}$/),
  adult: z.literal(true).optional()
});
type Config = { authSecret: string; superadminEmails: readonly string[] };
type User = { id: string; email: string; name: string | null };
type RequestHeaders = Pick<FastifyRequest, "headers">;

function mac(config: Config, scope: string, ...parts: string[]) {
  if (!config.authSecret.trim()) throw new Error("Configurazione Sandbox incompleta.");
  return createHmac("sha256", config.authSecret).update(JSON.stringify(["sandbox:v1", scope, ...parts])).digest("base64url");
}
function equal(value: unknown, expected: string) {
  return typeof value === "string" && !!expected && Buffer.byteLength(value) === Buffer.byteLength(expected)
    && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}
function privileged(config: Config, email: string) {
  return config.superadminEmails.some(value => value.trim().toLowerCase() === email);
}
function denied(): never {
  throw new OrderingError("forbidden", "Accesso non consentito o invito non valido.");
}
async function transaction<T>(pool: Pool, action: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    // Commit expiry cleanup independently, even when the subsequent redemption fails.
    // Keep only the opaque request key and expiry to prevent issuance on a stale retry.
    await db.query(`UPDATE verification_token SET token=''
      WHERE identifier ~ '^sandbox:[a-zA-Z0-9_-]{43}$' AND expires <= statement_timestamp() AND token <> ''`);
    await db.query("BEGIN");
    const result = await action(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

// The fragment contains neither personal details nor the database value alone as a usable credential.
// The request key survives consumption, so retries cannot mint a second grant.
async function issue(db: PoolClient, config: Config, input: z.infer<typeof invite>, issuer: string, bootstrap: boolean) {
  if (privileged(config, input.email) !== bootstrap) denied();
  const key = mac(config, "request", issuer, input.requestId);
  const identifier = "sandbox:" + key;
  const grant = JSON.stringify({ email: input.email, name: input.name, surface: input.surface, bootstrap });
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [identifier]);
  const existing = (await db.query<{ token: string; valid: boolean }>(
    "SELECT token,expires>clock_timestamp() AS valid FROM verification_token WHERE identifier=$1 FOR UPDATE", [identifier])).rows[0];
  if (!existing) {
    await db.query("INSERT INTO verification_token(identifier,token,expires) VALUES($1,$2,clock_timestamp()+interval '15 minutes')", [identifier, grant]);
  } else if (!existing.valid || existing.token !== grant) {
    throw new OrderingError("revision_conflict", "Richiesta già utilizzata. Crea un nuovo invito.");
  }
  return { url: origins[input.surface] + "/invito#token=" + key + "." + mac(config, "invite", key, grant) };
}

/** Internal only. The caller supplies the identity from an authenticated pilot SuperAdmin session. */
export async function createSandboxBootstrapInvite(pool: Pool, config: Config, actor: { email: string; name: string }, requestId: string) {
  const input = invite.safeParse({ email: actor.email, name: actor.name, requestId, surface: "admin" });
  if (!input.success || !privileged(config, input.data.email)) denied();
  return transaction(pool, db => issue(db, config, input.data, "bootstrap:" + input.data.email, true));
}

async function redeem(db: PoolClient, config: Config, origin: string, body: unknown) {
  const parsed = redemption.safeParse(body);
  if (!parsed.success) denied();
  const [key, signature] = parsed.data.token.split(".");
  const identifier = "sandbox:" + key;
  const row = (await db.query<{ token: string }>(
    "SELECT token FROM verification_token WHERE identifier=$1 AND expires>clock_timestamp() FOR UPDATE", [identifier])).rows[0];
  if (!row || !equal(signature, mac(config, "invite", key, row.token))) denied();
  const grant = invite.omit({ requestId: true }).extend({ bootstrap: z.boolean() }).parse(JSON.parse(row.token));
  const customer = grant.surface === "client";
  if (origins[grant.surface] !== origin || (customer && !parsed.data.adult) ||
      privileged(config, grant.email) !== grant.bootstrap || (grant.bootstrap && grant.surface !== "admin")) denied();
  const consumed = await db.query("UPDATE verification_token SET token='',expires=clock_timestamp() WHERE identifier=$1 AND expires>clock_timestamp()", [identifier]);
  if (consumed.rowCount !== 1) denied();
  await db.query("INSERT INTO users(email,name) VALUES($1,$2) ON CONFLICT DO NOTHING", [grant.email, grant.name]);
  const user = (await db.query<{ id: string }>("SELECT id::text FROM users WHERE lower(email)=$1 FOR UPDATE", [grant.email])).rows[0];
  if (!user) denied();
  if (customer) {
    await db.query("UPDATE users SET adult_declared_at=clock_timestamp(),customer_registration_started=true WHERE id=$1", [user.id]);
    // Reserved fictional contact for cash checkout. Preserve existing profile data and document evidence.
    await db.query(`INSERT INTO customer_ordering_contacts(customer_id,phone,verification_status)
      VALUES($1,'+12025550123','verified') ON CONFLICT DO NOTHING`, [user.id]);
  }
  const token = randomBytes(32).toString("base64url");
  const id = mac(config, "session", origin, token);
  await db.query(`INSERT INTO sessions ("userId","sessionToken",expires)
    VALUES($1,$2,clock_timestamp()+interval '12 hours')`, [user.id, (grant.bootstrap ? "bootstrap:" : "sandbox:") + id]);
  return token;
}

export function createSandboxAuth(pool: Pool, config: Config & { proxySecret: string }): ReturnType<typeof createOrderingAuth> {
  function originOf(request: RequestHeaders) {
    const origin = request.headers["x-pizzaos-origin"];
    return typeof origin === "string" && Object.values<string>(origins).includes(origin) &&
      equal(request.headers["x-pizzaos-proxy-secret"], config.proxySecret) ? origin : "";
  }
  function sessionId(request: RequestHeaders) {
    const origin = originOf(request);
    const token = cookie(request as FastifyRequest, sessionCookie);
    return origin && token && /^[\w-]{43}$/.test(token) ? mac(config, "session", origin, token) : "";
  }
  function actor(user?: User): IndividualActor | null {
    if (!user?.email || user.email.toLowerCase() === DEMO_EMAIL) return null;
    return { id: user.id, name: user.name?.trim() || user.email.split("@")[0], email: user.email.toLowerCase() };
  }
  async function session(id: string, actorId?: string, db?: PoolClient) {
    if (!/^[\w-]{43}$/.test(id)) return null;
    const user = (await (db ?? pool).query<User & { bootstrap: boolean }>(
      `SELECT u.id::text,u.email,u.name,s."sessionToken"=$2 AS bootstrap FROM sessions s JOIN users u ON u.id=s."userId"
       WHERE s."sessionToken" IN ($1,$2) AND s.expires>clock_timestamp() AND ($3::text IS NULL OR u.id::text=$3)${db ? " FOR SHARE" : ""}`,
      ["sandbox:" + id, "bootstrap:" + id, actorId ?? null])).rows[0];
    const account = actor(user);
    return account && privileged(config, account.email) === user.bootstrap ? account : null;
  }
  function reply(body: unknown, status = 200, headers: Record<string, string> = {}) {
    return Response.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
  }
  async function handle(request: FastifyRequest) {
    const origin = originOf(request);
    if (!origin) denied();
    const route = request.method + " " + request.url;
    const id = sessionId(request);
    if (route === "GET /api/pilot/auth/demo") return reply({ enabled: false, active: false });
    if (route === "GET /api/pilot/auth/session") {
      const user = await session(id);
      return reply(user ? { user } : null);
    }
    const csrfToken = mac(config, "csrf", origin, id);
    if (route === "GET /api/pilot/auth/csrf") return reply({ csrfToken });
    if (request.headers.origin !== origin) denied();
    const attributes = "; Path=/; Secure; HttpOnly; SameSite=Lax";
    if (route === "POST /api/pilot/auth/signout") {
      if (typeof request.body !== "string" || !equal(new URLSearchParams(request.body).get("csrfToken"), csrfToken)) denied();
      await pool.query('DELETE FROM sessions WHERE "sessionToken" IN ($1,$2)', ["sandbox:" + id, "bootstrap:" + id]);
      return reply(null, 303, { location: "/accesso", "set-cookie": sessionCookie + "=; Max-Age=0" + attributes });
    }
    if (route === "POST /api/pilot/auth/sandbox-invite" && origin === origins.admin) {
      return reply(await transaction(pool, async db => {
        const issuer = await session(id, undefined, db);
        if (!issuer || !privileged(config, issuer.email)) denied();
        const parsed = invite.safeParse(request.body);
        if (!parsed.success) throw new OrderingError("invalid_input", "Controlla i dati dell’invito.");
        return issue(db, config, parsed.data, issuer.id, false);
      }));
    }
    if (route === "POST /api/pilot/auth/sandbox-redeem") {
      const token = await transaction(pool, db => redeem(db, config, origin, request.body));
      return reply({ ok: true }, 200, { "set-cookie": sessionCookie + "=" + token + "; Max-Age=43200" + attributes });
    }
    denied();
  }
  return {
    sessionId,
    isCustomerOrigin: origin => origin === origins.client,
    isDemoRequest: () => false,
    authorizeProxy: request => !!originOf(request),
    authenticate: request => session(sessionId(request)),
    async isSessionActive(id, actorId) { return !!await session(id, actorId); },
    resolveActiveSession: (id, actorId) => session(id, actorId),
    async resolveAccount(id) {
      return actor((await pool.query<User>("SELECT id::text,email,name FROM users WHERE id::text=$1", [id])).rows[0]);
    },
    async authHandler(request) {
      try { return await handle(request); }
      catch (error) {
        if (error instanceof OrderingError) return reply({ code: error.code, message: error.message }, error.statusCode);
        throw error;
      }
    }
  };
}
