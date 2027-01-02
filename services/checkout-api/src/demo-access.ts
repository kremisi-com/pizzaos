import { pilotOrigins } from "@pizzaos/domain";
import { createHmac, randomBytes, scrypt, scryptSync, timingSafeEqual, verify, type KeyObject } from "node:crypto";

function deriveKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, (error, key) => error ? reject(error) : resolve(key));
  });
}

const SESSION_SECONDS = 8 * 60 * 60;
const HANDOFF_MILLISECONDS = 10 * 60 * 1000;
export const DEMO_EMAIL = "poc@pizzaos.app";
type Purpose = "session" | "csrf";
interface Token { purpose: Purpose; origin: string; expires: number; nonce: string; }

function equal(actual: string, expected: string): boolean {
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
function cookieValues(header: string): Map<string, string> {
  return new Map(header.split(";").map(part => {
    const index = part.indexOf("=");
    return [part.slice(0, index).trim(), part.slice(index + 1)] as const;
  }));
}

function validHandoff(pass: string, origin: string, credential: string | KeyObject): boolean {
  if (pass.length > 2048) return false;
  const [payload, signature, extra] = pass.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  try {
    if (typeof credential === "string") {
      const expected = createHmac("sha256", credential).update(payload).digest("base64url");
      if (!equal(signature, expected)) return false;
    } else {
      const bytes = Buffer.from(signature, "base64url");
      if (bytes.length !== 64 || bytes.toString("base64url") !== signature ||
        Buffer.from(payload, "base64url").toString("base64url") !== payload ||
        !verify(null, Buffer.from(payload), credential, bytes)) return false;
    }
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString()) as Partial<{
      purpose: string;
      origin: string;
      expires: number;
    }>;
    const now = Date.now();
    if (typeof credential !== "string" && (Object.keys(grant).length !== 3 || !Number.isSafeInteger(grant.expires))) return false;
    return grant.purpose === "landing-demo" && grant.origin === origin && typeof grant.expires === "number"
      && grant.expires > now && grant.expires <= now + HANDOFF_MILLISECONDS;
  } catch { return false; }
}

/** Separate, origin-bound demo identity. It never creates a production actor or queries persistence. */
export function createDemoAccess(options: { secret: string; password?: string; handoff?: { secret: string; origin: string }; handoffOnly?: boolean; pocPublicKey?: KeyObject }) {
  const salt = createHmac("sha256", options.secret).update("pizzaos/demo/session").digest();
  const verifier = options.handoffOnly ? createHmac("sha256", salt).update("sandbox:handoff").digest()
    : options.password ? scryptSync(options.password, salt, 32) : randomBytes(32);
  const key = createHmac("sha256", options.secret).update("pizzaos/demo/signature").update(verifier).digest();
  const enabled = options.handoffOnly ? Boolean(options.handoff) : Boolean(options.password);
  const name = (purpose: Purpose, origin: string) => `${origin.startsWith("https:") ? "__Host-" : ""}pizzaos.demo-${purpose}`;
  const signature = (payload: string) => createHmac("sha256", key).update(payload).digest("base64url");
  function token(purpose: Purpose, origin: string): string {
    const payload = Buffer.from(JSON.stringify({ purpose, origin, expires: Date.now() + SESSION_SECONDS * 1000, nonce: randomBytes(24).toString("base64url") } satisfies Token)).toString("base64url");
    return `${payload}.${signature(payload)}`;
  }
  function valid(value: string, purpose: Purpose, origin: string): boolean {
    if (!enabled || value.length > 2048) return false;
    const [payload, signed, extra] = value.split(".");
    if (!payload || !signed || extra !== undefined || !equal(signed, signature(payload))) return false;
    try {
      const parsed = JSON.parse(Buffer.from(payload, "base64url").toString()) as Partial<Token>;
      return parsed.purpose === purpose && parsed.origin === origin && typeof parsed.expires === "number" && parsed.expires > Date.now();
    } catch { return false; }
  }
  function cookie(purpose: Purpose, value: string, origin: string, maxAge = SESSION_SECONDS): string {
    return `${name(purpose, origin)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${origin.startsWith("https:") ? "; Secure" : ""}`;
  }
  function isActive(header: string, origin: string): boolean {
    return valid(cookieValues(header).get(name("session", origin)) ?? "", "session", origin);
  }
  function clearRealSessions(header: string, origin: string): string[] {
    return [...cookieValues(header).keys()].filter(value => /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/.test(value))
      .map(value => `${value}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${origin.startsWith("https:") ? "; Secure" : ""}`);
  }
  const clearSession = (origin: string) => cookie("session", "", origin, 0);
  async function handle(request: Request): Promise<Response | null> {
    const url = new URL(request.url);
    const origin = url.origin;
    const header = request.headers.get("cookie") ?? "";
    const headers = new Headers({ "cache-control": "no-store" });
    const redirect = (location: string) => { headers.set("location", location); return new Response(null, { status: 303, headers }); };
    function startSession(location: string): Response {
      headers.append("set-cookie", cookie("session", token("session", origin), origin));
      for (const value of clearRealSessions(header, origin)) headers.append("set-cookie", value);
      return redirect(location);
    }
    if (url.pathname === "/api/pilot/auth/demo/handoff") {
      if (request.method !== "POST") return Response.json({ code: "invalid_input", message: "Metodo non consentito." }, { status: 405, headers });
      const handoff = options.handoff;
      const pilot = origin === pilotOrigins.client.pilot || origin === pilotOrigins.admin.pilot;
      const landing = pilot && handoff?.origin === pilotOrigins.landing.original ? pilotOrigins.landing.pilot : handoff?.origin;
      const source = request.headers.get("origin");
      const credential = pilot && source === pilotOrigins.landing.original
        ? options.pocPublicKey
        : source === landing ? handoff?.secret : undefined;
      if (!credential) {
        return Response.json({ code: "forbidden", message: "Origine richiesta non consentita." }, { status: 403, headers });
      }
      const form = new URLSearchParams(await request.text());
      return enabled && validHandoff(form.get("pass") ?? "", origin, credential)
        ? startSession("/poc") : redirect("/poc?errore=invito");
    }
    if (url.pathname === "/api/pilot/auth/mode" && request.method === "GET") {
      return Response.json({ mode: isActive(header, origin) ? "demo" : "live" }, { headers });
    }
    if (url.pathname === "/api/pilot/auth/demo" && request.method === "GET") {
      const csrfToken = enabled ? token("csrf", origin) : "";
      if (enabled) headers.append("set-cookie", cookie("csrf", csrfToken, origin));
      return Response.json({ enabled, active: isActive(header, origin), csrfToken }, { headers });
    }
    if (!["/api/pilot/auth/demo", "/api/pilot/auth/demo/signout"].includes(url.pathname)) return null;
    if (request.method !== "POST") return Response.json({ code: "invalid_input", message: "Metodo non consentito." }, { status: 405, headers });
    const form = new URLSearchParams(await request.text());
    const pocEntry = form.get("callbackUrl") === "/poc";
    const signInError = pocEntry ? "/poc?errore=demo" : "/accesso?errore=demo";
    if (!enabled && url.pathname === "/api/pilot/auth/demo" && request.headers.get("origin") === origin) {
      return redirect(signInError);
    }
    const csrf = form.get("csrfToken") ?? "";
    if (request.headers.get("origin") !== origin || !valid(csrf, "csrf", origin) || !equal(csrf, cookieValues(header).get(name("csrf", origin)) ?? "")) {
      return Response.json({ code: "forbidden", message: "Accesso non consentito. Ricarica la pagina e riprova." }, { status: 403, headers });
    }
    if (url.pathname.endsWith("/signout")) {
      headers.append("set-cookie", clearSession(origin));
      headers.append("set-cookie", cookie("csrf", "", origin, 0));
      for (const value of clearRealSessions(header, origin)) headers.append("set-cookie", value);
      return redirect(options.handoffOnly ? "/" : "/accesso");
    }
    if (options.handoffOnly || !enabled || (form.get("email") ?? "").trim().toLowerCase() !== DEMO_EMAIL ||
      !timingSafeEqual(await deriveKey(form.get("password") ?? "", salt), verifier)) {
      return redirect(signInError);
    }
    return startSession(pocEntry ? "/poc" : "/");
  }
  return { handle, isActive, clearSession };
}
