// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createOrderingAuth } from "./auth-runtime";
import { databaseSchemaSql } from "./database-schema/schema";
import { buildOrderingApp } from "./http-app";
import type { OrderingService } from "./ordering-contract";
import { createMcpIdentity } from "./mcp/oauth";

const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
if (databaseUrl && new URL(databaseUrl).pathname !== "/pizzaos_individual_test") {
  throw new Error("OAuth tests require the dedicated pizzaos_individual_test database.");
}

const issuer = "https://admin.pizzaos.app";
const resource = "https://api.pizzaos.app/mcp";
const customerIssuer = "https://client.pizzaos.app";
const muse = { clientId: "https://platform.muse.ai/oauth/client-metadata.json", redirectUri: "https://platform.muse.ai/oauth/credential-test/callback" };
const museDocument = {
  client_id: muse.clientId, client_name: "Muse", client_uri: "https://muse.ai/",
  logo_uri: "https://muse.ai/images/pwa_icons/any/512.png", redirect_uris: [muse.redirectUri],
  grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
};
const customerResource = "https://api.pizzaos.app/mcp/customer";
const redirectUri = "http://127.0.0.1:49342/callback";
const verifier = "pizzaos-test-mcp-pkce-code-verifier-64a8a-84961a997";
const authSecret = "pizzaos-mcp-test-auth-secret-32-characters";
const proxySecret = "pizzaos-mcp-test-proxy-secret-32-characters";
const cookieName = "__Secure-authjs.session-token";
const challenge = createHash("sha256").update(verifier).digest("base64url");
const clientId = "pizzaos-codex";
const chatGptClientId = "https://chatgpt.com/oauth/client.json";
const chatGptRedirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";
const baseAuthorize = {
  client_id: clientId, response_type: "code", redirect_uri: redirectUri, resource,
  code_challenge: challenge, code_challenge_method: "S256", scope: "pizzaos:mcp", state: "required-test-state"
};

describe.skipIf(!databaseUrl)("OAuth MCP con la sessione operatore Auth.js", () => {
  const schema = `mcp_oauth_${randomUUID().replaceAll("-", "")}`;
  let admin: Pool;
  let pool: Pool;
  let app: FastifyInstance;
  let address: string;
  let verify: ReturnType<typeof createMcpIdentity>["verify"];
  let verifyCustomer: ReturnType<typeof createMcpIdentity>["verify"];
  let actorId: string;
  let operator = true;
  let superadmin = false;
  let service: OrderingService;

  beforeAll(async () => {
    admin = new Pool({ connectionString: databaseUrl });
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}` });
    await pool.query(await databaseSchemaSql());
    const account = await pool.query<{ id: number }>("INSERT INTO users(name,email,adult_declared_at) VALUES('Operatore','mcp-test@example.test',now()) RETURNING id");
    actorId = String(account.rows[0].id);
  });

  // Keep the production rate limit, isolating the browser traffic of each scenario.
  beforeEach(async () => {
    operator = true;
    superadmin = false;
    const auth = createOrderingAuth({
      pool, secret: authSecret, proxySecret, origins: [issuer, customerIssuer], emailFrom: "fixture@example.test",
      googleClientId: "test-google-id", googleClientSecret: "test-google-secret", smtpUrl: "smtp://127.0.0.1:0"
    });
    const unexpected = async (): Promise<never> => { throw new Error("Operazione ordinazione inattesa durante il collaudo OAuth."); };
    service = {
      session: async actor => ({ actor, superadmin, storeIds: operator ? ["roma"] : [] }),
      stores: async () => [], catalog: unexpected, quote: unexpected, checkout: unexpected, operatorQuote: unexpected, operatorOrder: unexpected, operatorContact: unexpected, recoverOperatorOrder: unexpected, additionQuote: unexpected,
      additions: unexpected, orders: unexpected, reconcile: unexpected, action: unexpected, notes: unexpected,
      searchStoreAddresses: unexpected, duplicateStore: unexpected, saveStore: unexpected, invite: unexpected, tick: unexpected, reconcileJob: unexpected
    };
    const authorization = createMcpIdentity({ pool, auth, adminOrigin: issuer, resource, authSecret, service });
    verify = authorization.verify;
    app = buildOrderingApp({ service, ...auth });
    authorization.register(app);
    const customer = createMcpIdentity({ pool, auth, adminOrigin: customerIssuer, resource: customerResource, authSecret, service, audience: "customer" });
    verifyCustomer = customer.verify;
    customer.register(app);
    address = await app.listen({ host: "127.0.0.1", port: 0 });
  });

  afterEach(async () => { vi.restoreAllMocks(); await app?.close(); });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin?.end();
  });

  async function seedSession() {
    const token = randomUUID();
    await pool.query('INSERT INTO sessions ("userId","sessionToken",expires) VALUES($1,$2,now()+interval \'1 hour\')', [actorId, token]);
    return token;
  }

  function browser(token?: string, origin = issuer) {
    const cookies = new Map(token ? [[cookieName, token]] : []);
    return async (url: string, init?: RequestInit): Promise<Response> => {
      const target = new URL(url, origin);
      expect(target.origin).toBe(origin);
      const headers = new Headers(init?.headers);
      headers.set("x-pizzaos-origin", origin);
      headers.set("x-pizzaos-proxy-secret", proxySecret);
      if (cookies.size) headers.set("cookie", [...cookies].map(([key, value]) => `${key}=${value}`).join("; "));
      const response = await fetch(`${address}${target.pathname}${target.search}`, { ...init, headers, redirect: "manual" });
      for (const header of response.headers.getSetCookie()) {
        const match = /^([^=]+)=([^;]*)/.exec(header);
        if (!match) continue;
        if (match[2]) cookies.set(match[1], match[2]);
        else cookies.delete(match[1]);
      }
      return response;
    };
  }

  function dest(response: Response) {
    const location = response.headers.get("location");
    expect(location, `HTTP ${response.status} privo di redirect`).toBeTruthy();
    return location ?? "";
  }

  function startAuthorization(login: ReturnType<typeof browser>, values: Record<string, string>) {
    return login(`/oauth/mcp/authorize?${new URLSearchParams({ ...baseAuthorize, ...values })}`);
  }

  async function authorize(login: ReturnType<typeof browser>, values: Record<string, string> = {}) {
    const start = await startAuthorization(login, values);
    if (start.status >= 400) throw new Error(await start.text());
    const authenticate = await login(dest(start));
    const resume = await login(dest(authenticate));
    return dest(resume);
  }

  it("annuncia l'issuer e protegge le rotte interne dal chiamante diretto", async () => {
    const discovery = await browser()("/.well-known/oauth-authorization-server");
    expect(await discovery.json()).toMatchObject({
      issuer, token_endpoint: `${issuer}/oauth/mcp/token`, code_challenge_methods_supported: ["S256"],
      scopes_supported: ["pizzaos:mcp"], authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true
    });
    expect((await fetch(`${address}/.well-known/oauth-authorization-server`)).status).toBe(403);
    const anonymous = browser();
    const start = await anonymous(`/oauth/mcp/authorize?${new URLSearchParams(baseAuthorize)}`);
    const interaction = await anonymous(dest(start));
    expect(dest(interaction)).toMatch(/^\/accesso\?mcp=/);
  });

  it("collega un cliente senza accesso Admin e isola il gettone cliente da quello operatore", async () => {
    const originalFetch = globalThis.fetch;
    const stub = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if ((input instanceof Request ? input.url : String(input)) === chatGptClientId) return Response.json({
        client_id: chatGptClientId, client_name: "ChatGPT", redirect_uris: [chatGptRedirectUri],
        grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
      });
      return originalFetch(input, init);
    });
    operator = false;
    try {
      const login = browser(await seedSession(), customerIssuer);
      const path = "/oauth/mcp/customer";
      expect(await login(`${path}/metadata`).then(response => response.json())).toMatchObject({
        issuer: customerIssuer, token_endpoint: `${customerIssuer}${path}/token`, scopes_supported: ["pizzaos:cart:prepare", "pizzaos:orders:read", "pizzaos:orders:create", "pizzaos:orders:update", "pizzaos:orders:cancel"],
      });
      const params = new URLSearchParams({ ...baseAuthorize, client_id: chatGptClientId, redirect_uri: chatGptRedirectUri,
        resource: customerResource, scope: "pizzaos:cart:prepare" });
      const guest = browser(undefined, customerIssuer);
      const guestInteraction = await guest(dest(await guest(`${path}/authorize?${params}`)));
      expect(new URL(dest(guestInteraction), customerIssuer).searchParams.get("ritorno")).toMatch(/^\/ordina\/collegamento\//);
      const start = await login(`${path}/authorize?${params}`);
      const authenticated = await login(dest(start));
      const resume = await login(dest(authenticated));
      const consent = dest(resume);
      expect(await login(consent).then(response => response.text())).toContain("preparare carrelli");
      const accepted = await login(consent, {
        method: "POST", headers: { origin: customerIssuer }, body: new URLSearchParams({ decision: "allow" }),
      });
      const callback = new URL(dest(await login(dest(accepted))));
      expect(callback.searchParams.get("iss")).toBe(customerIssuer);
      const code = callback.searchParams.get("code");
      expect(code).toBeTruthy();
      const tokenResponse = await browser(undefined, customerIssuer)(`${path}/token`, { method: "POST", body: new URLSearchParams({
        client_id: chatGptClientId, grant_type: "authorization_code", redirect_uri: chatGptRedirectUri, code: code ?? "",
        code_verifier: verifier, resource: customerResource,
      }) });
      expect(tokenResponse.status).toBe(200);
      const tokens = await tokenResponse.json();
      expect(tokens).toMatchObject({ scope: "pizzaos:cart:prepare", access_token: expect.any(String) });
      const linked = await verifyCustomer(tokens.access_token);
      expect(linked).toMatchObject({ id: actorId });
      expect(linked).not.toHaveProperty("museScopes");
      expect(await verify(tokens.access_token)).toBeNull();
      const revoked = await browser(undefined, customerIssuer)(path + "/revoke", {
        method: "POST", body: new URLSearchParams({ client_id: chatGptClientId, token: tokens.access_token }),
      });
      expect(revoked.status).toBe(200);
      expect(await verifyCustomer(tokens.access_token)).toBeNull();
    } finally {
      operator = true;
      stub.mockRestore();
    }
  });

  function serveMuse(document = museDocument) {
    const originalFetch = globalThis.fetch;
    const served = vi.fn((url: string) => {
      if (url !== muse.clientId) throw new Error("URL non ammesso.");
      return Response.json(document);
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.startsWith(address + "/")) return originalFetch(input, init);
      return served(url);
    });
    return served;
  }

  it.each([
    { client_id: muse.clientId + "?other" },
    { redirect_uris: [muse.redirectUri, chatGptRedirectUri] },
    { redirect_uris: [muse.redirectUri + "/"] },
    { token_endpoint_auth_method: "client_secret_basic" },
    { sector_identifier_uri: "https://example.org/sector.json" },
    { response_types: ["token"] },
  ])("Muse esclude documenti CIMD alterati %j", async override => {
    const served = serveMuse({ ...museDocument, ...override });
    const params = new URLSearchParams({ ...baseAuthorize, client_id: muse.clientId, redirect_uri: muse.redirectUri,
      resource: customerResource, scope: "pizzaos:cart:prepare" });
    const response = await browser(undefined, customerIssuer)("/oauth/mcp/customer/authorize?" + params);
    expect(served).toHaveBeenCalled();
    expect(served.mock.calls.every(([url]) => url === muse.clientId)).toBe(true);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(response.headers.get("location")).toBeNull();
  });

  it("Muse richiede PKCE S256 prima del consenso", async () => {
    serveMuse();
    const params = new URLSearchParams({ ...baseAuthorize, client_id: muse.clientId, redirect_uri: muse.redirectUri,
      resource: customerResource, scope: "pizzaos:cart:prepare" });
    params.delete("code_challenge");
    params.delete("code_challenge_method");
    const response = await browser(undefined, customerIssuer)("/oauth/mcp/customer/authorize?" + params);
    const callback = new URL(dest(response));
    expect(callback.origin + callback.pathname).toBe(muse.redirectUri);
    expect(callback.searchParams.get("error")).toBe("invalid_request");
    expect(callback.searchParams.has("code")).toBe(false);
  });

  it("Muse mantiene concessioni indipendenti, riduzione dei permessi, rinnovo e revoca", async () => {
    operator = false;
    const path = "/oauth/mcp/customer";
    const session = await seedSession();
    const served = serveMuse();
    const read = "pizzaos:orders:read";
    const write = "pizzaos:orders:create";
    const params = { ...baseAuthorize, client_id: muse.clientId, redirect_uri: muse.redirectUri,
      resource: customerResource, scope: read + " " + write };
    const post = (values: Record<string, string>, endpoint = "token") =>
      browser(undefined, customerIssuer)(path + "/" + endpoint, { method: "POST",
        body: new URLSearchParams({ client_id: muse.clientId, ...values }) });
    async function connect(...selection: string[]) {
      const login = browser(session, customerIssuer);
      const start = await login(path + "/authorize?" + new URLSearchParams(params));
      const authenticated = await login(dest(start));
      const consent = dest(await login(dest(authenticated)));
      const page = await login(consent);
      expect(page.headers.get("content-security-policy")).toContain(muse.redirectUri);
      const html = await page.text();
      expect(html).toContain("Muse");
      expect(html).toContain(read);
      expect(html).not.toContain("pizzaos:orders:cancel");
      const body = new URLSearchParams({ decision: "allow" });
      for (const scope of selection) body.append("permission", scope);
      const accepted = await login(consent, { method: "POST", headers: { origin: customerIssuer }, body });
      const callback = new URL(dest(await login(dest(accepted))));
      expect(callback.origin + callback.pathname).toBe(muse.redirectUri);
      return callback.searchParams;
    }
    const exchange = async (result: URLSearchParams) => {
      const response = await post({ grant_type: "authorization_code", redirect_uri: muse.redirectUri,
        code: result.get("code") ?? "", code_verifier: verifier, resource: customerResource });
      expect(response.status).toBe(200);
      return response.json();
    };
    const limited = await exchange(await connect(read));
    expect(served).toHaveBeenCalled();
    const badOperator = await startAuthorization(browser(), { client_id: muse.clientId, redirect_uri: muse.redirectUri });
    expect(badOperator.status).toBe(400);
    expect(badOperator.headers.get("location")).toBeNull();
    for (const invalid of [{ client_id: muse.clientId + "?other" }, { redirect_uri: muse.redirectUri + "/" },
      { client_id: "https://platform.muse.ai.example.org/oauth/client-metadata.json" }, { redirect_uri: chatGptRedirectUri }]) {
      const response = await browser(undefined, customerIssuer)(path + "/authorize?" + new URLSearchParams({ ...params, ...invalid }));
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
    }
    expect(served.mock.calls.every(([url]) => url === muse.clientId)).toBe(true);
    expect(limited.scope).toBe(read);
    const full = await exchange(await connect(read, write));
    expect(await verifyCustomer(full.access_token)).toMatchObject({ id: actorId, museScopes: [read, write] });
    expect(await verifyCustomer(limited.access_token)).toMatchObject({ id: actorId, museScopes: [read] });
    expect(await verify(full.access_token)).toBeNull();
    const refreshed = await post({ grant_type: "refresh_token", refresh_token: limited.refresh_token, resource: customerResource });
    const next = await refreshed.json();
    expect(next.scope).toBe(read);
    expect((await post({ token: next.refresh_token }, "revoke")).status).toBe(200);
    expect(await verifyCustomer(next.access_token)).toBeNull();
    expect((await post({ grant_type: "refresh_token", refresh_token: next.refresh_token })).status).not.toBe(200);
    expect(await verifyCustomer(full.access_token)).toMatchObject({ id: actorId });
    const another = await exchange(await connect(read));
    const refresh = () => post({ grant_type: "refresh_token", refresh_token: another.refresh_token, resource: customerResource });
    const rotated = await (await refresh()).json();
    expect(await verifyCustomer(rotated.access_token)).toMatchObject({ museScopes: [read] });
    expect((await refresh()).status).toBe(400);
    expect(await verifyCustomer(rotated.access_token)).toBeNull();
    const concurrent = await exchange(await connect(read));
    const [renew] = await Promise.all([
      post({ grant_type: "refresh_token", refresh_token: concurrent.refresh_token, resource: customerResource }),
      post({ token: concurrent.access_token }, "revoke"),
    ]);
    if (renew.ok) expect(await verifyCustomer((await renew.json()).access_token)).toBeNull();
    expect(await verifyCustomer(concurrent.access_token)).toBeNull();
    await pool.query('DELETE FROM sessions WHERE "sessionToken"=$1', [session]);
    expect(await verifyCustomer(full.access_token)).toBeNull();
  });

  it("autorizza Claude solo sul callback registrato e verifica i permessi correnti", async () => {
    const client = { client_id: "pizzaos-claude", redirect_uri: "https://claude.ai/api/mcp/auth_callback" };
    const login = browser(await seedSession());
    for (const uri of [redirectUri, chatGptRedirectUri, client.redirect_uri + "/", "https://claude.ai.example.org/api/mcp/auth_callback"]) {
      const response = await startAuthorization(login, { ...client, redirect_uri: uri });
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
    }
    const consent = await authorize(login, client);
    const preview = await login(consent);
    expect(preview.headers.get("content-security-policy")).toContain("form-action 'self' " + client.redirect_uri);
    expect(await preview.text()).toContain("Collega Claude a PizzaOS");
    const allowed = await login(consent, { method: "POST", headers: { origin: issuer }, body: new URLSearchParams({ decision: "allow" }) });
    const callback = new URL(dest(await login(dest(allowed))));
    expect(callback.origin + callback.pathname).toBe(client.redirect_uri);
    const grant = { ...client, resource, grant_type: "authorization_code", code: callback.searchParams.get("code") ?? "", code_verifier: verifier };
    const exchange = (input: Record<string, string>) => browser()("/oauth/mcp/token", { method: "POST", body: new URLSearchParams(input) });
    expect((await exchange({ ...grant, client_id: clientId })).status).toBe(400);
    const tokens = await exchange(grant).then(response => response.json());
    expect(tokens).toMatchObject({ token_type: "Bearer", scope: "pizzaos:mcp", access_token: expect.any(String) });
    expect(await verify(tokens.access_token)).toMatchObject({ id: actorId });
    operator = false;
    expect(await verify(tokens.access_token)).toBeNull();
    operator = true;
  });

  it("richiede un nuovo consenso Codex e rivalida il ruolo editoriale", async () => {
    superadmin = true;
    try {
      const login = browser(await seedSession());
      for (const optIn of [false, true, false]) {
        const start = await startAuthorization(login, {});
        const interaction = await login(dest(start));
        const consent = interaction.status === 200 ? dest(start) : dest(await login(dest(interaction)));
        const html = await (interaction.status === 200 ? interaction : await login(consent)).text();
        expect(html).toContain('<label class="editorial"><input type="checkbox" name="editorial" value="allow"><span>Consenti a Codex');
        const body = new URLSearchParams({ decision: "allow" });
        if (optIn) body.set("editorial", "allow");
        const accepted = await login(consent, { method: "POST", headers: { origin: issuer }, body });
        const callback = new URL(dest(await login(dest(accepted))));
        const response = await browser()("/oauth/mcp/token", { method: "POST", body: new URLSearchParams({
          client_id: clientId, resource, grant_type: "authorization_code", redirect_uri: redirectUri,
          code: callback.searchParams.get("code") ?? "", code_verifier: verifier,
        }) });
        expect(response.status).toBe(200);
        const tokens = await response.json() as { access_token: string };
        expect((await verify(tokens.access_token))?.editorial).toBe(optIn ? true : undefined);
        superadmin = false;
        expect((await verify(tokens.access_token))?.editorial).toBeUndefined();
        superadmin = true;
      }
    } finally { superadmin = false; }
  });

  it("nega il consenso cross-origin e riusa l'identità autorevole fino a revoca o logout", async () => {
    const sessionToken = await seedSession();
    const login = browser(sessionToken);
    const consent = await authorize(login);
    const preview = await login(consent);
    expect(preview.headers.get("referrer-policy")).toBe("same-origin");
    const html = await preview.text();
    expect(html).not.toContain('name="editorial"');
    expect(html).toContain('<h1 id="page-title">Collega Codex a PizzaOS</h1>');
    expect(html).toContain('name="viewport" content="width=device-width, initial-scale=1"');
    expect(html).toContain('name="decision" value="allow">Consenti</button>');
    expect(html).toContain('name="decision" value="deny">Annulla</button>');
    const style = html.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    expect(style).not.toBe("");
    const styleHash = createHash("sha256").update(style).digest("base64");
    const policy = preview.headers.get("content-security-policy");
    expect(policy).toContain(`default-src 'none'; frame-ancestors 'none'; form-action 'self' ${redirectUri}; base-uri 'none'`);
    expect(policy).toContain(`style-src 'sha256-${styleHash}'; img-src data:; font-src 'self'`);
    expect((await login(consent, { method: "POST", headers: { origin: "https://example.test" }, body: new URLSearchParams({ decision: "allow" }) })).status).toBe(403);
    expect((await login(consent, { method: "POST", headers: { origin: "null" }, body: new URLSearchParams({ decision: "allow" }) })).status).toBe(403);
    const accepted = await login(consent, { method: "POST", headers: { origin: issuer }, body: new URLSearchParams({ decision: "allow" }) });
    const callback = new URL(dest(await login(dest(accepted))));
    expect(callback.origin + callback.pathname).toBe(redirectUri);
    expect(callback.searchParams.get("iss")).toBe(issuer);
    expect(callback.searchParams.get("state")).toBe(baseAuthorize.state);
    const code = callback.searchParams.get("code") ?? "";
    expect(code).not.toBe("");

    const codex = browser();
    function exchange(values: Record<string, string>) {
      return codex("/oauth/mcp/token", { method: "POST", body: new URLSearchParams({ client_id: clientId, resource, ...values }) });
    }
    const grant = { grant_type: "authorization_code", redirect_uri: redirectUri, code };
    const badVerifier = await exchange({ ...grant, code_verifier: verifier.replace("pizzaos", "wrong-v") });
    expect(badVerifier.status).toBe(400);
    const tokens = await exchange({ ...grant, code_verifier: verifier }).then(response => response.json());
    expect(tokens).toMatchObject({ token_type: "Bearer", scope: "pizzaos:mcp", access_token: expect.any(String), refresh_token: expect.any(String) });
    expect(await verify(tokens.access_token)).toEqual({ id: actorId, email: "mcp-test@example.test", name: "Operatore" });
    const stored = await pool.query<{ id: string; document: unknown }>("SELECT id,document FROM pizzaos_mcp_oauth_records WHERE kind='AccessToken'");
    expect(JSON.stringify(stored.rows)).not.toContain(tokens.access_token);
    operator = false;
    expect(await verify(tokens.access_token)).toBeNull();
    operator = true;
    const refreshed = await exchange({ grant_type: "refresh_token", refresh_token: tokens.refresh_token }).then(response => response.json());
    expect(refreshed).toMatchObject({ access_token: expect.any(String), refresh_token: expect.any(String) });
    expect(await verify(refreshed.access_token)).toMatchObject({ id: actorId });
    await pool.query('DELETE FROM sessions WHERE "sessionToken"=$1', [sessionToken]);
    expect(await verify(refreshed.access_token)).toBeNull();
    expect((await exchange({ grant_type: "refresh_token", refresh_token: refreshed.refresh_token })).status).toBe(400);
  });

  it("mostra la scadenza anche se la richiesta scade dopo la verifica iniziale", async () => {
    const login = browser(await seedSession());
    const consent = await authorize(login);
    const session = service.session;
    vi.spyOn(service, "session").mockImplementationOnce(async actor => {
      await pool.query("UPDATE pizzaos_mcp_oauth_records SET expires_at=now() WHERE kind='Interaction' AND id=$1", [consent.split("/").pop()]);
      return session(actor);
    });
    const response = await login(consent, {
      method: "POST", headers: { origin: issuer }, body: new URLSearchParams({ decision: "allow" })
    });
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toContain('<h1 id="page-title">La richiesta di collegamento è scaduta.</h1>');
  });

  it("mostra una pagina PizzaOS per richieste non valide o scadute", async () => {
    const login = browser();
    const invalid = await login(`/oauth/mcp/authorize?${new URLSearchParams({ ...baseAuthorize, client_id: "client-sconosciuto" })}`);
    const path = "/oauth/mcp/interaction/fixture_interazione_scaduta";
    const expired = await login(path);
    const submitted = await login(path, {
      method: "POST", headers: { origin: issuer }, body: new URLSearchParams({ decision: "allow", editorial: "allow" })
    });
    for (const [response, message] of [
      [invalid, "Richiesta di collegamento non valida o scaduta."],
      [expired, "La richiesta di collegamento è scaduta."],
      [submitted, "La richiesta di collegamento è scaduta."]
    ] as const) {
      expect(response.status).toBe(400);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.headers.get("cache-control")).toBe("no-store");
      const html = await response.text();
      expect(html).toContain(`<h1 id="page-title">${message}</h1>`);
      expect(html).toContain('alt="PizzaOS"');
      expect(html).not.toContain("<form");
    }
  });

  it("collega il client pubblico ChatGPT con un consenso per sede distinto da Codex", async () => {
    const fetchRequest = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === chatGptClientId) {
        return Response.json({
          client_id: chatGptClientId,
          client_name: "ChatGPT",
          redirect_uris: [chatGptRedirectUri],
          grant_types: ["authorization_code", "refresh_token", "urn:ietf:params:oauth:grant-type:jwt-bearer"],
          response_types: ["code"],
          token_endpoint_auth_method: "private_key_jwt",
          token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
          jwks_uri: "https://chatgpt.com/oauth/jwks.json"
        });
      }
      return fetchRequest(input, init);
    });

    try {
      const sessionToken = await seedSession();
      const login = browser(sessionToken);
      const chatGpt = { client_id: chatGptClientId, redirect_uri: chatGptRedirectUri };
      for (const invalid of [
        { ...chatGpt, client_id: `${chatGptClientId}?other=1` },
        { ...chatGpt, redirect_uri: `${chatGptRedirectUri}/` },
        { ...chatGpt, redirect_uri: redirectUri },
        { client_id: clientId, redirect_uri: chatGptRedirectUri }
      ]) {
        const rejected = await startAuthorization(login, invalid);
        expect(rejected.status, JSON.stringify(invalid)).toBeGreaterThanOrEqual(400);
        expect(rejected.status, JSON.stringify(invalid)).toBeLessThan(500);
        expect(rejected.headers.get("location")).toBeNull();
      }

      const consent = await authorize(login, chatGpt);
      const preview = await login(consent);
      expect(await preview.text()).toContain("Collega ChatGPT a PizzaOS");
      expect(preview.headers.get("content-security-policy")).toContain(`form-action 'self' ${chatGptRedirectUri};`);
      const approved = await login(consent, {
        method: "POST", headers: { origin: issuer }, body: new URLSearchParams({ decision: "allow", storeId: "roma" })
      });
      const callback = new URL(dest(await login(dest(approved))));
      expect(callback.origin + callback.pathname).toBe(chatGptRedirectUri);
      expect(callback.searchParams.get("iss")).toBe(issuer);
      expect(callback.searchParams.get("state")).toBe(baseAuthorize.state);
      const code = callback.searchParams.get("code") ?? "";
      expect(code).not.toBe("");
      expect(fetchSpy.mock.calls.some(([input]) => (input instanceof Request ? input.url : String(input)) === chatGptClientId)).toBe(true);

      const codexLogin = browser(sessionToken);
      const codexConsent = await authorize(codexLogin);
      expect(await codexLogin(codexConsent).then(response => response.text())).toContain("Collega Codex a PizzaOS");

      const oauth = browser();
      const exchange = (values: Record<string, string>) => oauth("/oauth/mcp/token", {
        method: "POST", body: new URLSearchParams({ client_id: chatGptClientId, resource, ...values })
      });
      const grant = { grant_type: "authorization_code", redirect_uri: chatGptRedirectUri, code };
      expect((await exchange({ ...grant, code_verifier: verifier.replace("pizzaos", "wrong-v") })).status).toBe(400);
      const exchanged = await exchange({ ...grant, code_verifier: verifier });
      expect(exchanged.status).toBe(200);
      const tokens = await exchanged.json();
      expect(tokens).toMatchObject({ token_type: "Bearer", scope: "pizzaos:mcp", access_token: expect.any(String), refresh_token: expect.any(String) });
      expect(await verify(tokens.access_token)).toMatchObject({ id: actorId });
      // Riproduce il rinnovo dopo dieci minuti, con la sessione operatore ancora attiva.
      await pool.query(`UPDATE pizzaos_mcp_oauth_records SET expires_at = now() - interval '1 second'
        WHERE kind = 'Session' OR (kind = 'AccessToken' AND document->>'clientId' = $1)`, [chatGptClientId]);
      expect(await verify(tokens.access_token)).toBeNull();

      const refreshed = await exchange({ grant_type: "refresh_token", refresh_token: tokens.refresh_token });
      expect(refreshed.status).toBe(200);
      const rotated = await refreshed.json();
      expect(rotated).toMatchObject({ access_token: expect.any(String), refresh_token: expect.any(String) });
      expect(await verify(rotated.access_token)).toMatchObject({ id: actorId });
      await pool.query('DELETE FROM sessions WHERE "sessionToken"=$1', [sessionToken]);
      expect(await verify(rotated.access_token)).toMatchObject({ id: actorId, mcpStoreId: "roma" });
      expect((await exchange({ grant_type: "refresh_token", refresh_token: rotated.refresh_token })).status).toBe(200);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
