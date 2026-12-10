// @vitest-environment node
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createOrderingAuth } from "../auth-runtime";
import { databaseSchemaSql } from "../database-schema/schema";
import { activateOrderingEntityStorage, convertOrderingStorage } from "../entity-ordering-repository";
import { createOrderingRuntimeRepository } from "../ordering-runtime-repository";
import { entityRealtimeSchemaSql } from "../realtime/repository";
import { createDiagnostics } from "../diagnostics";
import { buildOrderingApp } from "../http-app";
import { createOrderingService } from "../ordering-service";
import { memoryRepository, root, store, TestPayments } from "../promotions/promotions.test-fixture";
import { createStorePromotionsService } from "../store-promotions";
import { MCP_PUBLIC_ROUTES, registerPizzaOsMcp } from "./http";
import { createMcpIdentity } from "./oauth";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
if (databaseUrl) {
  const target = new URL(databaseUrl);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_individual_test") {
    throw new Error("Il test OAuth Dot richiede il database PostgreSQL locale pizzaos_individual_test.");
  }
}

const issuer = "https://admin.pizzaos.app";
const resource = "https://api.pizzaos.app/mcp";
const prefix = "/oauth/mcp";
const dot = { id: "https://chatgpt.com/oauth/client.json", callback: "https://chatgpt.com/connector_platform_oauth_redirect" };
const codex = { id: "pizzaos-codex", callback: "http://127.0.0.1:49342/callback" };
const scope = "pizzaos:mcp";
const verifier = "pizzaos-dot-test-pkce-code-verifier-e0a1-1f307243";
const challenge = createHash("sha256").update(verifier).digest("base64url");
const authSecret = "pizzaos-dot-test-auth-secret-32-characters";
const proxySecret = "pizzaos-dot-test-proxy-secret-32-characters";
const cookieName = "__Secure-authjs.session-token";
const ownerEmail = "dot-owner@example.test";
const guestEmail = "dot-guest@example.test";
const day = 86_400;

type Tokens = { access_token: string; refresh_token: string; expires_in: number };

async function tokens(response: Response, lifetime?: number): Promise<Tokens> {
  expect(response.status).toBe(200);
  const value = await response.json();
  expect(value).toMatchObject({
    token_type: "Bearer", scope, access_token: expect.any(String), refresh_token: expect.any(String),
    expires_in: lifetime ?? expect.any(Number)
  });
  return value;
}

async function invalidGrant(response: Response) {
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: "invalid_grant" });
}

function location(response: Response) {
  const value = response.headers.get("location");
  expect(value, `HTTP ${response.status} privo di redirect`).toBeTruthy();
  return value ?? "";
}

const dispose: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  try {
    for (const close of dispose.splice(0).reverse()) await close();
  } finally {
    vi.restoreAllMocks();
  }
});

async function setup(canonical = false) {
  const realFetch = globalThis.fetch;
  const metadata = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if ((input instanceof Request ? input.url : String(input)) !== dot.id) return realFetch(input, init);
    return Response.json({
      client_id: dot.id, client_name: "ChatGPT", redirect_uris: [dot.callback],
      grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
      response_types: ["code"], token_endpoint_auth_method: "private_key_jwt",
      token_endpoint_auth_methods_supported: ["none", "private_key_jwt"], jwks_uri: "https://chatgpt.com/oauth/jwks.json"
    });
  });

  const schema = `mcp_dot_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 2_000 });
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, connectionTimeoutMillis: 2_000 });
  dispose.push(async () => {
    try {
      await pool.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally { await admin.end(); }
  });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await pool.query(await databaseSchemaSql());

  if (canonical) {
    await pool.query(entityRealtimeSchemaSql);
    const preview = await convertOrderingStorage(pool, { environment: "test", apply: false });
    await convertOrderingStorage(pool, { environment: "test", apply: true, expectedSourceHash: preview.sourceHash });
    await activateOrderingEntityStorage(pool, { environment: "test", writersStopped: true, expectedSourceHash: preview.sourceHash });
  }
  const repository = canonical
    ? createOrderingRuntimeRepository(pool, { admit: async () => ({ runId: randomUUID() }) }, [root.email])
    : memoryRepository();
  const options = { repository, payments: new TestPayments(), superadminEmails: [root.email] };
  const service = createOrderingService(options);
  await service.saveStore(root, { ...store("roma"), name: "Sede Roma" });
  await service.saveStore(root, { ...store("milano"), name: "Sede Milano" });
  await service.saveStore(root, { ...store("torino"), name: "Sede Torino" });
  await service.invite(root, "roma", ownerEmail);
  await service.invite(root, "milano", ownerEmail);
  await service.invite(root, "milano", guestEmail);

  const auth = createOrderingAuth({
    pool, secret: authSecret, proxySecret, origins: [issuer], emailFrom: "fixture@example.test",
    googleClientId: "dot-test-google-id", googleClientSecret: "dot-test-google-secret", smtpUrl: "smtp://127.0.0.1:0"
  });
  const authorization = createMcpIdentity({ pool, auth, adminOrigin: issuer, resource, authSecret, service });
  const app = buildOrderingApp({ service, ...auth, mcpPublicRoutes: MCP_PUBLIC_ROUTES, diagnostics: createDiagnostics({ level: "silent" }) });
  authorization.register(app);
  registerPizzaOsMcp(app, { resource, issuer, verify: authorization.verify, service, offers: createStorePromotionsService(options) });
  dispose.push(() => app.close());
  const address = await app.listen({ host: "127.0.0.1", port: 0 });

  function browser(token?: string) {
    const cookies = new Map(token ? [[cookieName, token]] : []);
    return async (url: string, init?: RequestInit): Promise<Response> => {
      const target = new URL(url, issuer);
      expect(target.origin).toBe(issuer);
      const headers = new Headers(init?.headers);
      headers.set("x-pizzaos-origin", issuer);
      headers.set("x-pizzaos-proxy-secret", proxySecret);
      if (cookies.size) headers.set("cookie", [...cookies].map(([key, value]) => `${key}=${value}`).join("; "));
      const response = await realFetch(`${address}${target.pathname}${target.search}`, { ...init, headers, redirect: "manual" });
      for (const header of response.headers.getSetCookie()) {
        const match = /^([^=]+)=([^;]*)/.exec(header);
        if (!match) continue;
        if (match[2]) cookies.set(match[1], match[2]);
        else cookies.delete(match[1]);
      }
      return response;
    };
  }

  async function login(email = ownerEmail) {
    const { rows: [account] } = await pool.query<{ id: number }>(
      "INSERT INTO users(name,email) VALUES('Operatore',$1) ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id", [email]
    );
    const token = randomUUID();
    await pool.query('INSERT INTO sessions ("userId","sessionToken",expires) VALUES($1,$2,now()+interval \'1 hour\')', [account.id, token]);
    return { send: browser(token), token };
  }

  const anonymous = browser();
  type Browser = typeof anonymous;
  function post(send: Browser, path: string, values: Record<string, string> | URLSearchParams, origin?: string) {
    return send(path, { method: "POST", headers: origin ? { origin } : undefined, body: new URLSearchParams(values) });
  }

  async function consent(send: Browser, client = dot) {
    const query = new URLSearchParams({
      client_id: client.id, response_type: "code", redirect_uri: client.callback, resource, scope,
      code_challenge: challenge, code_challenge_method: "S256", state: "dot-contract-state"
    });
    const start = await send(`${prefix}/authorize?${query}`);
    let step = location(start);
    for (let redirects = 0; redirects < 5; redirects++) {
      const response = await send(step);
      if (response.status === 200) {
        expect(await response.text()).toContain('name="decision" value="allow"');
        return step;
      }
      step = location(response);
    }
    throw new Error("Il consenso OAuth non è stato raggiunto.");
  }

  async function callback(send: Browser, response: Response) {
    const target = new URL(location(response), issuer);
    return target.origin === issuer ? new URL(location(await send(target.href))) : target;
  }

  async function connect(send: Browser, storeId: string | null, client = dot, badVerifier = false) {
    const path = await consent(send, client);
    const result = await callback(send, await post(send, path, { decision: "allow", ...(storeId ? { storeId } : {}) }, issuer));
    expect(result.origin + result.pathname).toBe(client.callback);
    expect(result.searchParams.get("iss")).toBe(issuer);
    expect(result.searchParams.get("state")).toBe("dot-contract-state");
    const code = result.searchParams.get("code") ?? "";
    expect(code).toBeTruthy();
    const grant = { grant_type: "authorization_code", client_id: client.id, redirect_uri: client.callback, resource, code };
    if (badVerifier) {
      const rejected = await post(anonymous, `${prefix}/token`, { ...grant, code_verifier: verifier.replace("pizzaos", "invalid") });
      expect(rejected.status).toBe(400);
    }
    const accepted = await post(anonymous, `${prefix}/token`, { ...grant, code_verifier: verifier });
    return { ...await tokens(accepted, client.id === dot.id ? 600 : undefined), code };
  }

  function refresh(refreshToken: string, values: Record<string, string> = {}) {
    return post(anonymous, `${prefix}/token`, { grant_type: "refresh_token", client_id: dot.id, refresh_token: refreshToken, ...values });
  }

  function revoke(token: string, client = dot) {
    return post(anonymous, `${prefix}/revoke`, { client_id: client.id, token });
  }

  const mcpUrl = new URL("/mcp", address);
  async function openMcp(token: string) {
    const client = new Client({ name: "dot-oauth-contract", version: "1.0.0" });
    dispose.push(() => client.close());
    await client.connect(new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
    return client;
  }

  function mcpStatus(token: string) {
    return app.inject({
      method: "POST", url: "/mcp", headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json" },
      payload: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "dot-contract", version: "1" } } }
    }).then(response => response.statusCode);
  }

  async function removeRome() {
    await repository.transact(state => {
      state.memberships = state.memberships.filter(({ email, storeId }) => email !== ownerEmail || storeId !== "roma");
    }, { kind: "store", operation: "invite", storeId: "roma", actorId: root.id, actorEmail: root.email });
  }

  return { pool, service, authorization, metadata, login, post, consent, callback, connect, refresh, revoke, openMcp, mcpStatus, removeRome };
}

function connectionId(html: string) {
  const id = /name="grantId"[^>]*\bvalue="([^"]+)"/.exec(html)?.[1];
  expect(id).toBeTruthy();
  return id ?? "";
}

describe.skipIf(!databaseUrl)("Collegamento OAuth Dot con consenso Admin e PostgreSQL", () => {
  it("offre solo le sedi consentite e rifiuta scelta mancante, duplicata o revocata al POST", async () => {
    const f = await setup();
    const { send } = await f.login();
    const path = await f.consent(send);
    const html = await send(path).then(response => response.text());
    expect(html).toContain('name="storeId"');
    expect(html).toContain("Sede Roma");
    expect(html).toContain("Sede Milano");
    expect(html).not.toContain("Sede Torino");
    expect(f.metadata.mock.calls.some(([input]) => (input instanceof Request ? input.url : String(input)) === dot.id)).toBe(true);
    for (const storeIds of [[], ["roma", "milano"], ["torino"], ["roma", "roma"]]) {
      const values = new URLSearchParams({ decision: "allow" });
      for (const id of storeIds) values.append("storeId", id);
      const response = await f.post(send, await f.consent(send), values, issuer);
      if (response.status < 400) {
        const result = await f.callback(send, response);
        expect(result.searchParams.get("code")).toBeNull();
        expect(result.searchParams.get("error")).toBeTruthy();
      } else expect(response.status).toBeLessThan(500);
    }
    const newPath = await f.consent(send);
    expect((await f.post(send, newPath, { decision: "allow", storeId: "roma" }, "https://altro.example.test")).status).toBe(403);
    await f.removeRome();
    const rejected = await f.callback(send, await f.post(send, newPath, { decision: "allow", storeId: "roma" }, issuer));
    expect(rejected.searchParams.get("error")).toBe("access_denied");
    expect(rejected.searchParams.get("code")).toBeNull();
  });

  it("lega la chiamata alla sede anche quando lo stesso account ha accesso a due sedi e sopravvive al logout Admin", async () => {
    const f = await setup();
    const { send, token } = await f.login();
    const rome = await f.connect(send, "roma", dot, true);
    const oldCodex = await f.connect(send, null, codex);
    const client = await f.openMcp(rome.access_token);
    const readStore = (storeId: string) => client.callTool({ name: "store_read", arguments: { storeId } });
    const catalog = vi.spyOn(f.service, "catalog");
    expect((await readStore("roma")).isError).not.toBe(true);
    catalog.mockClear();
    expect((await readStore("milano")).isError).toBe(true);
    expect(catalog.mock.calls.some(([id]) => id === "milano")).toBe(false);

    const { csrfToken } = await send("/api/pilot/auth/csrf").then(response => response.json());
    expect(csrfToken).toBeTruthy();
    const logout = await f.post(send, "/api/pilot/auth/signout", { csrfToken, callbackUrl: issuer }, issuer);
    expect(logout.status).toBeLessThan(400);
    expect((await f.pool.query('SELECT 1 FROM sessions WHERE "sessionToken"=$1', [token])).rowCount).toBe(0);
    expect((await readStore("roma")).isError).not.toBe(true);
    expect(await f.mcpStatus(oldCodex.access_token)).toBe(401);
    await invalidGrant(await f.refresh(oldCodex.refresh_token, { client_id: codex.id, resource }));
    const refreshed = await tokens(await f.refresh(rome.refresh_token), 600);
    expect(refreshed.refresh_token).not.toBe(rome.refresh_token);
    expect(await f.authorization.verify(refreshed.access_token)).toMatchObject({ mcpStoreId: "roma" });
  });

  it("limita anche un superadmin alla sede e ai poteri operativi concessi a Dot", async () => {
    const f = await setup();
    const { send } = await f.login(root.email);
    const rome = await f.connect(send, "roma");
    const client = await f.openMcp(rome.access_token);
    expect((await client.callTool({ name: "store_read", arguments: { storeId: "roma" } })).isError).not.toBe(true);
    expect((await client.callTool({ name: "store_read", arguments: { storeId: "milano" } })).isError).toBe(true);
    const email = "nuovo-operatore@example.test";
    const grant = await client.callTool({ name: "store_operator_grant", arguments: { storeId: "roma", email, confirm: true } });
    expect(grant.isError).toBe(true);
    expect((await f.service.session({ id: "nuovo-operatore", email, name: "Nuovo operatore" })).storeIds).not.toContain("roma");
  });

  it("ruota una volta sola per refresh concorrenti e revoca i successori al riuso", async () => {
    const f = await setup();
    const { send } = await f.login();
    const rome = await f.connect(send, "roma");
    const milan = await f.connect(send, "milano");
    const concurrent = await Promise.all([f.refresh(rome.refresh_token), f.refresh(rome.refresh_token)]);
    const [first, second] = concurrent.sort((a, b) => a.status - b.status);
    const winner = await tokens(first, 600);
    expect(winner.refresh_token).not.toBe(rome.refresh_token);
    await invalidGrant(second);
    expect(await f.mcpStatus(winner.access_token)).toBe(401);
    await invalidGrant(await f.refresh(winner.refresh_token));
    const independent = await tokens(await f.refresh(milan.refresh_token), 600);
    expect(await f.authorization.verify(independent.access_token)).toMatchObject({ mcpStoreId: "milano" });
  });

  it("fa scadere il bearer dopo la sua durata anche quando la famiglia può ancora rinnovare", async () => {
    const f = await setup();
    const { send } = await f.login();
    const rome = await f.connect(send, "roma");
    expect(await f.authorization.verify(rome.access_token)).toMatchObject({ mcpStoreId: "roma" });
    const fixture = await f.pool.query(
      "UPDATE pizzaos_mcp_oauth_records SET expires_at=now()-interval '5 seconds' WHERE kind='AccessToken' AND document->>'clientId'=$1",
      [dot.id]
    );
    expect(fixture.rowCount).toBe(1);
    expect(await f.mcpStatus(rome.access_token)).toBe(401);
    const refreshed = await tokens(await f.refresh(rome.refresh_token), 600);
    expect(await f.authorization.verify(refreshed.access_token)).toMatchObject({ mcpStoreId: "roma" });
  });

  it("rinnova l'inattività solo dopo uno scambio riuscito e applica il limite assoluto", async () => {
    const f = await setup();
    const { send } = await f.login();
    const rome = await f.connect(send, "roma");
    const milan = await f.connect(send, "milano");
    const readDeadline = async (id: string) => {
      const { rows: [deadline] } = await f.pool.query<{ idle: number; absolute: number; now: number }>(
        `SELECT (document->>'idleUntil')::int AS idle, floor(extract(epoch FROM expires_at))::int AS absolute,
           floor(extract(epoch FROM now()))::int AS now FROM pizzaos_mcp_oauth_records
         WHERE kind='McpDotConnection' AND document->>'storeId'=$1`, [id]
      );
      expect(deadline).toBeDefined();
      return deadline;
    };
    const initial = await readDeadline("roma");
    expect(initial.absolute - initial.now).toBeGreaterThanOrEqual(30 * day - 10);
    expect(initial.absolute - initial.now).toBeLessThanOrEqual(30 * day);
    expect(initial.idle - initial.now).toBeGreaterThanOrEqual(7 * day - 10);
    expect(initial.idle - initial.now).toBeLessThanOrEqual(7 * day);
    const changeIdle = (seconds: number) => f.pool.query(
      `UPDATE pizzaos_mcp_oauth_records SET document=jsonb_set(document,'{idleUntil}',to_jsonb(floor(extract(epoch FROM now()))::int + $1::int))
       WHERE kind='McpDotConnection' AND document->>'storeId'='roma'`, [seconds]
    );
    expect((await changeIdle(120)).rowCount).toBe(1);
    const before = await readDeadline("roma");
    expect(await f.authorization.verify(rome.access_token)).toMatchObject({ mcpStoreId: "roma" });
    const invalidParameters: Record<string, string>[] = [
      { resource: "https://altro.example.test/mcp" }, { scope: "pizzaos:global" }, { client_id: codex.id }
    ];
    for (const parameters of invalidParameters) {
      expect((await f.refresh(rome.refresh_token, parameters)).status).toBe(400);
    }
    expect(await readDeadline("roma")).toMatchObject({ idle: before.idle, absolute: before.absolute });
    const refreshed = await tokens(await f.refresh(rome.refresh_token, { resource, scope }), 600);
    const rotated = await readDeadline("roma");
    expect(rotated.absolute).toBe(before.absolute);
    expect(rotated.idle - rotated.now).toBeGreaterThanOrEqual(7 * day - 10);

    expect((await changeIdle(-5)).rowCount).toBe(1);
    expect(await f.mcpStatus(refreshed.access_token)).toBe(401);
    await invalidGrant(await f.refresh(refreshed.refresh_token));
    await f.pool.query(`UPDATE pizzaos_mcp_oauth_records SET expires_at=now()-interval '5 seconds'
      WHERE kind='McpDotConnection' AND document->>'storeId'='milano'`);
    expect(await f.mcpStatus(milan.access_token)).toBe(401);
    await invalidGrant(await f.refresh(milan.refresh_token));
  });

  it("limita il distacco al proprietario e la revoca OAuth alla famiglia del client", async () => {
    const f = await setup();
    const { send } = await f.login();
    const guest = await f.login(guestEmail);
    const rome = await f.connect(send, "roma");
    const milan = await f.connect(guest.send, "milano");
    const connections = `${prefix}/connections`;
    const page = await send(connections);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("Sede Roma");
    expect(html).not.toContain("Sede Milano");
    const grantId = connectionId(html);
    expect((await f.post(guest.send, connections, { grantId }, issuer)).status).toBeLessThan(500);
    expect((await f.post(send, connections, { grantId }, "https://altro.example.test")).status).toBe(403);
    expect(await f.authorization.verify(rome.access_token)).toMatchObject({ mcpStoreId: "roma" });
    expect((await f.revoke(milan.access_token, codex)).status).toBe(200);
    expect((await f.revoke("not-a-registered-token")).status).toBe(200);
    expect(await f.authorization.verify(milan.access_token)).toMatchObject({ mcpStoreId: "milano" });

    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await f.post(send, connections, { grantId }, issuer);
      expect(response.status).toBe(303);
      expect(new URL(location(response), issuer).pathname).toBe(connections);
    }
    expect(await f.mcpStatus(rome.access_token)).toBe(401);
    await invalidGrant(await f.refresh(rome.refresh_token));
    expect((await f.revoke(milan.access_token)).status).toBe(200);
    expect(await f.mcpStatus(milan.access_token)).toBe(401);
    await invalidGrant(await f.refresh(milan.refresh_token));
  });

  it("revoca l'intera famiglia quando un bearer corrente perde il permesso di sede", async () => {
    const f = await setup();
    const { send } = await f.login();
    const rome = await f.connect(send, "roma");
    const milan = await f.connect(send, "milano");
    expect(await f.authorization.verify(rome.access_token)).toMatchObject({ mcpStoreId: "roma" });
    await f.removeRome();
    expect(await f.mcpStatus(rome.access_token)).toBe(401);
    await f.service.invite(root, "roma", ownerEmail);
    expect(await f.mcpStatus(rome.access_token)).toBe(401);
    await invalidGrant(await f.refresh(rome.refresh_token));
    expect(await f.authorization.verify(milan.access_token)).toMatchObject({ mcpStoreId: "milano" });
    const next = await f.connect(send, "roma");
    expect(await f.authorization.verify(next.access_token)).toMatchObject({ mcpStoreId: "roma" });
  });

  it("revoca la concessione nello stesso commit della rimozione canonica anche se il permesso torna prima dell'uso", async () => {
    const f = await setup(true);
    const { send } = await f.login();
    const rome = await f.connect(send, "roma");
    const milan = await f.connect(send, "milano");
    await f.removeRome();
    const { rows } = await f.pool.query(`SELECT document FROM pizzaos_mcp_oauth_records
      WHERE kind='McpDotAudit' AND document->>'event'='permission_lost'`);
    expect(rows).toEqual([expect.objectContaining({ document: expect.objectContaining({ storeId: "roma" }) })]);
    await f.service.invite(root, "roma", ownerEmail);
    expect(await f.mcpStatus(rome.access_token)).toBe(401);
    expect((await f.refresh(rome.refresh_token)).status).toBe(400);
    expect((await f.refresh(milan.refresh_token)).status).toBe(200);
  });

  it("rifiuta un bearer in corso se l'account Admin è stato eliminato", async () => {
    const f = await setup();
    const { send } = await f.login();
    const rome = await f.connect(send, "roma");
    expect(await f.authorization.verify(rome.access_token)).toMatchObject({ mcpStoreId: "roma" });
    expect((await f.pool.query("DELETE FROM users WHERE email=$1", [ownerEmail])).rowCount).toBe(1);
    expect(await f.mcpStatus(rome.access_token)).toBe(401);
    await invalidGrant(await f.refresh(rome.refresh_token));
  });

  it("registra consenso, rinnovo e revoca senza credenziali o email nell'audit", async () => {
    const f = await setup();
    const { send, token } = await f.login();
    const rome = await f.connect(send, "roma");
    const refreshed = await tokens(await f.refresh(rome.refresh_token), 600);
    expect((await f.revoke(refreshed.refresh_token)).status).toBe(200);
    const persisted = await f.pool.query<{ id: string; kind: string; document: unknown }>(
      "SELECT id,kind,document FROM pizzaos_mcp_oauth_records"
    );
    const audit = persisted.rows.filter(({ kind }) => kind === "McpDotAudit");
    for (const event of ["consent", "refresh", "oauth_revocation"]) {
      expect(audit).toEqual(expect.arrayContaining([
        expect.objectContaining({ document: expect.objectContaining({ event, storeId: "roma", clientId: dot.id }) })
      ]));
    }
    for (const raw of [token, rome.code, rome.access_token, rome.refresh_token, refreshed.access_token, refreshed.refresh_token, verifier]) {
      expect(JSON.stringify(persisted.rows)).not.toContain(raw);
    }
    expect(JSON.stringify(audit)).not.toContain(ownerEmail);
  });
});
