import { createHmac, createPrivateKey } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import Provider, { errors } from "oidc-provider";
import type { IndividualActor } from "@pizzaos/domain";
import type { Pool } from "pg";
import type { createOrderingAuth } from "../auth-runtime";
import type { OrderingService } from "../ordering-contract";
import { collectExpiredOAuthRecords, createOAuthAdapter } from "./oauth-adapter";
import { oauthPageContentSources, renderOAuthConsentPage, renderOAuthErrorPage, type OAuthClientName } from "./oauth-page";

const codexClientId = "pizzaos-codex";
const chatGptClientId = "https://chatgpt.com/oauth/client.json";
const chatGptRedirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";
const codexLoopbackCallback = /^http:\/\/127\.0\.0\.1(?::\d{1,5})?\/callback$/;
const clientNames: ReadonlyMap<unknown, OAuthClientName> = new Map([
  [codexClientId, "Codex"],
  [chatGptClientId, "ChatGPT"]
]);
const scope = "pizzaos:mcp";
const path = "/oauth/mcp";
const flowId = /^[A-Za-z0-9_-]{20,128}$/;
const ttl = { access: 600, refresh: 8 * 60 * 60, interaction: 10 * 60 };
const sameOriginForm = "form-action 'self'";
const safeHeaders = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": `default-src 'none'; frame-ancestors 'none'; ${sameOriginForm}; base-uri 'none'`
};
const pagePolicy = `${safeHeaders["content-security-policy"]}; ${oauthPageContentSources}`;

interface McpIdentityOptions {
  pool: Pool;
  auth: Pick<ReturnType<typeof createOrderingAuth>, "authenticate" | "sessionId" | "resolveActiveSession" | "authorizeProxy">;
  service: Pick<OrderingService, "session">;
  adminOrigin: string;
  resource: string;
  authSecret: string;
}

export function createMcpIdentity({ pool, auth, service, adminOrigin, resource, authSecret }: McpIdentityOptions) {
  const issuer = new URL(adminOrigin);
  const authorizationEndpoint = `${path}/authorize`;
  const tokenEndpoint = `${path}/token`;
  const revocationEndpoint = `${path}/revoke`;
  const bindingAdapter = createOAuthAdapter(pool, "McpAuthBinding");
  const deriveKey = (label: string) => createHmac("sha256", authSecret).update(`pizzaos-mcp:${label}`).digest();
  const signingKey = createPrivateKey({ format: "der", type: "pkcs8", key: Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"), deriveKey("oauth-signing")
  ]) });

  async function allowed(actor: IndividualActor | null): Promise<boolean> {
    if (!actor) return false;
    const session = await service.session(actor);
    return session.superadmin || session.storeIds.length > 0;
  }
  async function liveActor(grantId: string, accountId: string): Promise<IndividualActor | null> {
    const binding = await bindingAdapter.find(grantId);
    if (!binding?.sid || binding.accountId !== accountId) return null;
    const actor = await auth.resolveActiveSession(binding.sid, accountId);
    return actor && await allowed(actor) ? actor : null;
  }

  const provider = new Provider(issuer.origin, {
    adapter: kind => createOAuthAdapter(pool, kind),
    jwks: { keys: [{ ...signingKey.export({ format: "jwk" }), kid: "pizzaos-mcp" }] },
    clientDefaults: { id_token_signed_response_alg: "EdDSA" },
    clients: [{
      client_id: codexClientId, client_name: "Codex", application_type: "native",
      token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      redirect_uris: ["http://127.0.0.1/callback"]
    }],
    clientAuthMethods: ["none"],
    responseTypes: ["code"],
    enableHttpPostMethods: false,
    routes: { authorization: authorizationEndpoint, token: tokenEndpoint, revocation: revocationEndpoint },
    pkce: { required: () => true },
    interactions: { url: (_context, interaction) => `${path}/interaction/${interaction.uid}` },
    ttl: {
      AccessToken: ttl.access, AuthorizationCode: 60, Interaction: ttl.interaction, RefreshToken: ttl.refresh,
      Session: ttl.interaction, Grant: ttl.refresh + ttl.access
    },
    cookies: {
      keys: [deriveKey("oauth-cookies").toString("base64url")],
      names: { session: "pizzaos_mcp_session", interaction: "pizzaos_mcp_interaction", resume: "pizzaos_mcp_resume" },
      long: { signed: true, httpOnly: true, sameSite: "lax", secure: issuer.protocol === "https:" },
      short: { signed: true, httpOnly: true, sameSite: "lax", secure: issuer.protocol === "https:" }
    },
    // La sessione OIDC serve al consenso. Emissione e uso dei token verificano la sessione operatore Admin.
    expiresWithSession: () => false,
    issueRefreshToken: (_context, client, code) => client.grantTypeAllowed("refresh_token") && Boolean(code.grantId),
    features: {
      devInteractions: { enabled: false }, userinfo: { enabled: false }, rpInitiatedLogout: { enabled: false },
      revocation: { enabled: true },
      clientIdMetadataDocument: {
        enabled: true,
        ack: "draft-03",
        allowFetch: (_context, id) => id === chatGptClientId,
        allowClient: (_context, client) => client.clientId === chatGptClientId
          && client.redirectUris?.length === 1 && client.redirectUris[0] === chatGptRedirectUri
      },
      resourceIndicators: {
        enabled: true, defaultResource: () => resource, useGrantedResource: () => true,
        getResourceServerInfo: (_context, indicator) => {
          if (indicator !== resource) throw new errors.InvalidTarget();
          return { scope, audience: resource, accessTokenFormat: "opaque", accessTokenTTL: ttl.access };
        }
      }
    },
    findAccount: (_context, accountId) => ({ accountId, claims: () => ({ sub: accountId }) }),
    async extraTokenClaims(_context, token) {
      if (token.kind !== "AccessToken" || token.aud !== resource || !await liveActor(token.grantId, token.accountId)) {
        throw new errors.InvalidGrant("Accesso PizzaOS scaduto o revocato.");
      }
      return {};
    },
    renderError(ctx) {
      ctx.set(safeHeaders);
      if (ctx.method === "GET") {
        ctx.set("content-security-policy", pagePolicy);
        ctx.type = "html";
        ctx.body = renderOAuthErrorPage("invalid");
        return;
      }
      ctx.type = "text";
      ctx.body = "Richiesta di collegamento non valida o scaduta.";
    }
  });
  provider.proxy = true;
  const providerHandler = provider.callback();

  const allowAdmin = (request: FastifyRequest) =>
    request.headers["x-pizzaos-origin"] === issuer.origin && auth.authorizeProxy(request);
  function forwardOrigin(request: FastifyRequest) {
    request.raw.headers["x-forwarded-proto"] = issuer.protocol.slice(0, -1);
    request.raw.headers["x-forwarded-host"] = issuer.host;
    delete request.raw.headers["x-forwarded-for"];
    delete request.raw.headers["x-forwarded-port"];
  }

  async function runProvider(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (!allowAdmin(request)) {
      reply.code(404).send();
      return;
    }
    forwardOrigin(request);
    reply.hijack();
    await providerHandler(request.raw, reply.raw);
  }

  async function interaction(request: FastifyRequest<{ Params: { uid: string } }>, reply: FastifyReply) {
    const uid = request.params.uid;
    reply.headers(safeHeaders);
    if (!allowAdmin(request) || !flowId.test(uid)) return reply.code(404).send();
    if (request.method === "POST" && request.headers.origin !== issuer.origin) return reply.code(403).send();
    forwardOrigin(request);
    let details: Awaited<ReturnType<typeof provider.interactionDetails>>;
    try { details = await provider.interactionDetails(request.raw, reply.raw); }
    catch (error) {
      if (!(error instanceof errors.SessionNotFound)) throw error;
      if (request.method === "GET") {
        return reply.code(400).header("content-security-policy", pagePolicy)
          .type("text/html; charset=utf-8").send(renderOAuthErrorPage("expired"));
      }
      return reply.code(400).type("text/plain").send("La richiesta di collegamento è scaduta.");
    }
    const clientId = details.params.client_id;
    const clientName = clientNames.get(clientId);
    if (details.uid !== uid || typeof clientId !== "string" || !clientName) return reply.code(404).send();
    const actor = await auth.authenticate(request);
    if (!actor && request.method === "GET") {
      const search = new URLSearchParams({ mcp: uid });
      return reply.redirect(`/accesso?${search}`);
    }

    async function finish(result: Record<string, unknown>, mergeWithLastSubmission: boolean) {
      const returnTo = await provider.interactionResult(request.raw, reply.raw, result, { mergeWithLastSubmission });
      return reply.code(303).redirect(returnTo);
    }

    if (!actor || !await allowed(actor)) return finish({ error: "access_denied" }, false);
    if (request.method === "GET" && details.prompt.name === "login") {
      return finish({ login: { accountId: actor.id, remember: false } }, false);
    }
    if (details.prompt.name !== "consent" || details.session?.accountId !== actor.id) {
      return finish({ error: "access_denied" }, false);
    }
    if (request.method === "GET") {
      // Un form nativo con no-referrer invierebbe Origin: null.
      // Chrome applica form-action anche al redirect del POST. Il provider ha già validato il callback.
      const redirectUri = details.params.redirect_uri;
      const callback = clientId === chatGptClientId ? chatGptRedirectUri
        : typeof redirectUri === "string" && codexLoopbackCallback.test(redirectUri) ? redirectUri : undefined;
      const consentPolicy = callback ? pagePolicy.replace(sameOriginForm, `${sameOriginForm} ${callback}`) : pagePolicy;
      return reply.header("content-security-policy", consentPolicy).header("referrer-policy", "same-origin")
        .type("text/html; charset=utf-8").send(renderOAuthConsentPage(clientName));
    }
    if (typeof request.body !== "string" || new URLSearchParams(request.body).get("decision") !== "allow") {
      return finish({ error: "access_denied" }, false);
    }
    const sessionId = auth.sessionId(request);
    if (!sessionId) return finish({ error: "access_denied" }, false);
    const grant = new provider.Grant({ accountId: actor.id, clientId });
    grant.addResourceScope(resource, scope);
    const grantId = await grant.save();
    await bindingAdapter.upsert(grantId, { accountId: actor.id, sid: sessionId, grantId }, ttl.refresh + ttl.access);
    await collectExpiredOAuthRecords(pool);
    return finish({ consent: { grantId } }, true);
  }

  function register(app: FastifyInstance): void {
    app.get("/.well-known/oauth-authorization-server", async (request, reply) => {
      if (!allowAdmin(request)) return reply.code(404).send();
      return reply.headers(safeHeaders).send({
        issuer: issuer.origin, authorization_endpoint: `${issuer.origin}${authorizationEndpoint}`,
        token_endpoint: `${issuer.origin}${tokenEndpoint}`, revocation_endpoint: `${issuer.origin}${revocationEndpoint}`,
        authorization_response_iss_parameter_supported: true,
        client_id_metadata_document_supported: true,
        scopes_supported: [scope], response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"]
      });
    });
    app.get(authorizationEndpoint, runProvider);
    app.get(`${authorizationEndpoint}/:uid`, runProvider);
    // The provider validates form bodies and takes control before Fastify parses them.
    app.post(tokenEndpoint, { onRequest: runProvider }, async () => {});
    app.post(revocationEndpoint, { onRequest: runProvider }, async () => {});
    app.get(`${path}/interaction/:uid`, interaction);
    app.post(`${path}/interaction/:uid`, { bodyLimit: 1024 }, interaction);
  }

  async function verify(token: string): Promise<IndividualActor | null> {
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
    const access = await provider.AccessToken.find(token);
    if (!access || !access.isValid || !clientNames.has(access.clientId) || access.aud !== resource || !access.scope?.split(" ").includes(scope)) return null;
    return liveActor(access.grantId, access.accountId);
  }
  return { issuer: issuer.origin, verify, register };
}
