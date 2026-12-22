import { createHmac, createPrivateKey } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import Provider, { errors } from "oidc-provider";
import type { IndividualActor } from "@pizzaos/domain";
import type { Pool } from "pg";
import type { createOrderingAuth } from "../auth-runtime";
import type { OrderingService } from "../ordering-contract";
import { collectExpiredOAuthRecords, createOAuthAdapter } from "./oauth-adapter";
import { createDotConnections, dotAbsoluteSeconds, dotIdleSeconds, dotClientId as chatGptClientId } from "./dot-connections";
import { oauthPageContentSources, renderOAuthConsentPage, renderOAuthConnectionsPage, renderOAuthErrorPage, type OAuthClientName } from "./oauth-page";
import { customerScopes, parseMuseScopes, selectMuseScopes, type CustomerActor } from "./customer/permissions";
import { customerMcpScope } from "./customer/contract";

const museClientId = "https://platform.muse.ai/oauth/client-metadata.json";
const museRedirectUri = "https://platform.muse.ai/oauth/credential-test/callback";
const claudeClientId = "pizzaos-claude";
const claudeRedirectUri = "https://claude.ai/api/mcp/auth_callback";
const codexClientId = "pizzaos-codex";
const chatGptRedirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";
const codexLoopbackCallback = /^http:\/\/127\.0\.0\.1(?::\d{1,5})?\/callback$/;
const clientNames: ReadonlyMap<unknown, OAuthClientName> = new Map([
  [codexClientId, "Codex"],
  [claudeClientId, "Claude"],
  [chatGptClientId, "ChatGPT"]
]);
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
  auth: Pick<ReturnType<typeof createOrderingAuth>, "authenticate" | "sessionId" | "resolveActiveSession" | "resolveAccount" | "authorizeProxy">;
  service: Pick<OrderingService, "session" | "stores">;
  adminOrigin: string;
  resource: string;
  authSecret: string;
  audience?: "customer";
}

export function createMcpIdentity({ pool, auth, service, adminOrigin, resource, authSecret, audience }: McpIdentityOptions) {
  const customer = audience === "customer";
  const scope = customer ? customerMcpScope : "pizzaos:mcp";
  const scopes = customer ? [...customerScopes] : [scope];
  const isMuse = (id: unknown) => customer && id === museClientId;
  const validScopes = (id: unknown, value: string | undefined) => isMuse(id)
    ? !!parseMuseScopes(value) : value === scope;
  const path = customer ? "/oauth/mcp/customer" : "/oauth/mcp";
  const metadataPath = customer ? `${path}/metadata` : "/.well-known/oauth-authorization-server";
  const namespace = customer ? "Customer:" : "";
  const issuer = new URL(adminOrigin);
  const authorizationEndpoint = `${path}/authorize`;
  const tokenEndpoint = `${path}/token`;
  const revocationEndpoint = `${path}/revoke`;
  const dot = createDotConnections(pool);
  const bindingAdapter = createOAuthAdapter(dot.database, "McpAuthBinding", undefined, namespace);
  const deriveKey = (label: string) => createHmac("sha256", authSecret).update(`pizzaos-mcp:${namespace}${label}`).digest();
  const signingKey = createPrivateKey({ format: "der", type: "pkcs8", key: Buffer.concat([
    Buffer.from("302e020100300506032b657004220420", "hex"), deriveKey("oauth-signing")
  ]) });

  async function allowed(actor: IndividualActor | null): Promise<boolean> {
    if (!actor) return false;
    if (customer) return true;
    const session = await service.session(actor);
    return session.superadmin || session.storeIds.length > 0;
  }
  async function liveActor(grantId: string, accountId: string): Promise<IndividualActor | null> {
    const binding = await bindingAdapter.find(grantId);
    if (!binding?.sid || binding.accountId !== accountId) return null;
    const actor = await auth.resolveActiveSession(binding.sid, accountId);
    return actor && await allowed(actor) ? actor : null;
  }

  async function dotActor(grantId: string, accountId: string) {
    const connection = await dot.find(grantId);
    if (!connection || connection.revoked || connection.accountId !== accountId || connection.clientId !== chatGptClientId) return null;
    const actor = await auth.resolveAccount(accountId);
    if (!actor || !(await service.session(actor)).storeIds.includes(connection.storeId)) {
      await dot.revoke(grantId, "permission_lost");
      return null;
    }
    const current = await dot.find(grantId);
    return current && !current.revoked ? { ...actor, mcpStoreId: connection.storeId } : null;
  }

  const provider = new Provider(issuer.origin, {
    adapter: kind => createOAuthAdapter(dot.database, kind, customer ? dot.lockCustomerGrant : dot.lockTokenGrant, namespace),
    jwks: { keys: [{ ...signingKey.export({ format: "jwk" }), kid: "pizzaos-mcp" }] },
    clientDefaults: { id_token_signed_response_alg: "EdDSA" },
    // Il provider risolve il settore prima di allowClient. Per Muse basta il documento registrato.
    sectorIdentifierUriValidate(client) {
      if (isMuse(client.clientId)) throw new errors.InvalidClientMetadata("sector_identifier_uri");
      return true;
    },
    clients: customer ? [] : [{
      client_id: codexClientId, client_name: "Codex", application_type: "native",
      token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      redirect_uris: ["http://127.0.0.1/callback"]
    }, {
      client_id: claudeClientId, client_name: "Claude", application_type: "web",
      token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      redirect_uris: [claudeRedirectUri]
    }],
    clientAuthMethods: ["none"],
    responseTypes: ["code"],
    enableHttpPostMethods: false,
    routes: { authorization: authorizationEndpoint, token: tokenEndpoint, revocation: revocationEndpoint },
    pkce: { required: () => true },
    interactions: { url: (_context, interaction) => `${path}/interaction/${interaction.uid}` },
    ttl: {
      AccessToken: ttl.access, AuthorizationCode: 60, Interaction: ttl.interaction,
      RefreshToken: (_ctx, token) => !customer && token.clientId === chatGptClientId ? dotIdleSeconds : ttl.refresh,
      Session: ttl.interaction,
      Grant: (_ctx, grant) => !customer && grant.clientId === chatGptClientId ? dotAbsoluteSeconds : ttl.refresh + ttl.access
    },
    cookies: {
      keys: [deriveKey("oauth-cookies").toString("base64url")],
      names: { session: "pizzaos_mcp_session", interaction: "pizzaos_mcp_interaction", resume: "pizzaos_mcp_resume" },
      long: { signed: true, httpOnly: true, sameSite: "lax", secure: issuer.protocol === "https:" },
      short: { signed: true, httpOnly: true, sameSite: "lax", secure: issuer.protocol === "https:" }
    },
    // La sessione OIDC serve solo al consenso. Codex conserva il vincolo alla sessione Auth.js.
    expiresWithSession: () => false,
    rotateRefreshToken(ctx) {
      const { RefreshToken: token, Client: client } = ctx.oidc.entities;
      if (client?.clientId === chatGptClientId || isMuse(client?.clientId)) return true;
      if (!client || !token) return false;
      // Preserve the oidc-provider policy for Codex, including sender-constrained tokens.
      if (client.clientAuthMethod === "none" && !token.isSenderConstrained()) return true;
      return token.totalLifetime() < 365.25 * 24 * 60 * 60 && token.ttlPercentagePassed() >= 70;
    },
    loadExistingGrant(ctx) {
      // Require a fresh store choice for ChatGPT and an independent editorial choice for Codex.
      const clientId = ctx.oidc.client?.clientId;
      const id = ctx.oidc.result?.consent?.grantId
        || (clientId && clientId !== chatGptClientId && clientId !== codexClientId && !isMuse(clientId) ? ctx.oidc.session?.grantIdFor(clientId) : undefined);
      return id ? ctx.oidc.provider.Grant.find(id) : undefined;
    },
    async revokeGrantPolicy(ctx) {
      const token = ctx.oidc.entities.AccessToken ?? ctx.oidc.entities.RefreshToken;
      if (customer && token?.grantId) {
        await dot.revokeCustomerGrant(token.grantId);
        return true;
      }
      if (!customer && token?.clientId === chatGptClientId && token.grantId) {
        await dot.revoke(token.grantId, ctx.oidc.route === "revocation" ? "oauth_revocation" : "refresh_reuse");
        return true;
      }
      return customer || ctx.oidc.route !== "revocation" || !ctx.oidc.entities.AccessToken;
    },
    issueRefreshToken: (_context, client, code) => client.grantTypeAllowed("refresh_token") && Boolean(code.grantId),
    features: {
      devInteractions: { enabled: false }, userinfo: { enabled: false }, rpInitiatedLogout: { enabled: false },
      revocation: { enabled: true, allowedPolicy: (_ctx, client, token) => client.clientId === token.clientId },
      clientIdMetadataDocument: {
        enabled: true,
        ack: "draft-03",
        allowFetch: (_context, id) => id === chatGptClientId || isMuse(id),
        allowClient: (_context, client) => {
          if (client.redirectUris?.length !== 1) return false;
          if (isMuse(client.clientId)) {
            return client.redirectUris[0] === museRedirectUri && client.clientAuthMethod === "none";
          }
          return client.clientId === chatGptClientId && client.redirectUris[0] === chatGptRedirectUri;
        }
      },
      resourceIndicators: {
        enabled: true, defaultResource: () => resource, useGrantedResource: () => true,
        getResourceServerInfo: (context, indicator) => {
          if (indicator !== resource) throw new errors.InvalidTarget();
          return { scope: isMuse(context.oidc.client?.clientId) ? scopes.join(" ") : scope, audience: resource, accessTokenFormat: "opaque", accessTokenTTL: ttl.access };
        }
      }
    },
    async findAccount(_context, accountId, source) {
      if (!customer && source && "grantId" in source && source.clientId === chatGptClientId
        && (!source.grantId || !await dotActor(source.grantId, accountId))) {
        return undefined;
      }
      return { accountId, claims: () => ({ sub: accountId }) };
    },
    async extraTokenClaims(context, token) {
      if (token.kind === "AccessToken" && token.aud === resource) {
        const valid = !customer && token.clientId === chatGptClientId
          ? Boolean(token.grantId && token.scope === scope && await dot.extend(token.grantId, context.oidc.params?.grant_type === "refresh_token"))
          : (!customer || validScopes(token.clientId, token.scope)) && await liveActor(token.grantId, token.accountId);
        if (valid) return {};
      }
      throw new errors.InvalidGrant("Accesso PizzaOS scaduto o revocato.");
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
  provider.use(async (ctx, next) => {
    if (ctx.method === "POST" && (ctx.path === tokenEndpoint || ctx.path === revocationEndpoint)) {
      await dot.atomic(async () => {
        await next();
        if (ctx.status === 200 && ctx.oidc?.entities.AccessToken?.clientId === chatGptClientId && ctx.path === tokenEndpoint) {
          await collectExpiredOAuthRecords(dot.database());
        }
      }, () => ctx.status < 400);
    } else {
      await next();
    }
  });
  const providerHandler = provider.callback();

  const allowIssuerProxy = (request: FastifyRequest) =>
    request.headers["x-pizzaos-origin"] === issuer.origin && auth.authorizeProxy(request);
  function forwardOrigin(request: FastifyRequest) {
    request.raw.headers["x-forwarded-proto"] = issuer.protocol.slice(0, -1);
    request.raw.headers["x-forwarded-host"] = issuer.host;
    delete request.raw.headers["x-forwarded-for"];
    delete request.raw.headers["x-forwarded-port"];
  }

  async function runProvider(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (!allowIssuerProxy(request)) {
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
    if (!allowIssuerProxy(request) || !flowId.test(uid)) return reply.code(404).send();
    if (request.method === "POST" && request.headers.origin !== issuer.origin) return reply.code(403).send();
    forwardOrigin(request);
    try { return await handleInteraction(request, reply); }
    catch (error) {
      if (!(error instanceof errors.SessionNotFound)) throw error;
      return reply.code(400).header("content-security-policy", pagePolicy)
        .type("text/html; charset=utf-8").send(renderOAuthErrorPage("expired"));
    }
  }

  async function handleInteraction(request: FastifyRequest<{ Params: { uid: string } }>, reply: FastifyReply) {
    const uid = request.params.uid;
    const details = await provider.interactionDetails(request.raw, reply.raw);
    const clientId = details.params.client_id;
    const clientName = isMuse(clientId) ? "Muse" : clientNames.get(clientId);
    const requested = isMuse(clientId) ? parseMuseScopes(details.params.scope) : undefined;
    if (isMuse(clientId) && !requested) return reply.code(400).send();
    if (details.uid !== uid || typeof clientId !== "string" || !clientName) return reply.code(404).send();
    const actor = await auth.authenticate(request);
    if (!actor && request.method === "GET") {
      const search = new URLSearchParams(customer ? { ritorno: `/ordina/collegamento/${uid}` } : { mcp: uid });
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
    const editorial = !customer && clientId === codexClientId && (await service.session(actor)).superadmin;
    if (request.method === "GET") {
      // Un form nativo con no-referrer invierebbe Origin: null.
      // Chrome applica form-action anche al redirect del POST. Il provider ha già validato il callback.
      const redirectUri = details.params.redirect_uri;
      const callback = isMuse(clientId) ? museRedirectUri
        : clientId === chatGptClientId ? chatGptRedirectUri
        : clientId === claudeClientId ? claudeRedirectUri
        : typeof redirectUri === "string" && codexLoopbackCallback.test(redirectUri) ? redirectUri : undefined;
      const consentPolicy = callback ? pagePolicy.replace(sameOriginForm, `${sameOriginForm} ${callback}`) : pagePolicy;
      return reply.header("content-security-policy", consentPolicy).header("referrer-policy", "same-origin")
        .type("text/html; charset=utf-8").send(renderOAuthConsentPage(clientName,
          !customer && clientId === chatGptClientId ? await consentStores(actor) : undefined, customer, editorial, requested));
    }
    const body = typeof request.body === "string" ? new URLSearchParams(request.body) : new URLSearchParams();
    if (body.getAll("decision").length !== 1 || body.get("decision") !== "allow") {
      return finish({ error: "access_denied" }, false);
    }
    const consent = body.getAll("editorial");
    if (consent.length && (!editorial || consent.length !== 1 || consent[0] !== "allow")) {
      return finish({ error: "access_denied" }, false);
    }
    const sessionId = auth.sessionId(request);
    if (!sessionId) return finish({ error: "access_denied" }, false);
    await collectExpiredOAuthRecords(pool);
    const grant = new provider.Grant({ accountId: actor.id, clientId });
    if (requested) {
      const selection = selectMuseScopes(requested, body.getAll("permission"));
      if (!selection) return finish({ error: "access_denied" }, false);
      grant.addResourceScope(resource, selection.granted);
      if (selection.rejected.length) grant.rejectResourceScope(resource, selection.rejected);
    } else {
      if (body.has("permission")) return finish({ error: "access_denied" }, false);
      grant.addResourceScope(resource, scope);
    }
    if (!customer && clientId === chatGptClientId) {
      const [storeId, ...duplicates] = body.getAll("storeId");
      if (!storeId || duplicates.length || !(await service.session(actor)).storeIds.includes(storeId)) {
        return finish({ error: "access_denied" }, false);
      }
      const returnTo = await dot.atomic(async () => {
        if (!await dot.claimConsent(uid)) return undefined;
        const grantId = await grant.save();
        await dot.create(grantId, actor.id, storeId);
        return provider.interactionResult(request.raw, reply.raw, { consent: { grantId } }, { mergeWithLastSubmission: true });
      });
      return returnTo ? reply.code(303).redirect(returnTo) : reply.code(409).send();
    }
    if (customer) {
      const url = await dot.atomic(async () => {
        if (!await dot.claimConsent(uid, namespace)) return;
        const grantId = await grant.save();
        await bindingAdapter.upsert(grantId, { accountId: actor.id, sid: sessionId, grantId }, ttl.refresh + ttl.access);
        return provider.interactionResult(request.raw, reply.raw, { consent: { grantId } }, { mergeWithLastSubmission: true });
      });
      return url ? reply.code(303).redirect(url) : reply.code(409).send();
    }
    const grantId = await grant.save();
    await bindingAdapter.upsert(grantId, { accountId: actor.id, sid: sessionId, grantId, ...(editorial && consent.length === 1 ? { editorial: true } : {}) }, ttl.refresh + ttl.access);
    return finish({ consent: { grantId } }, true);
  }

  async function consentStores(actor: IndividualActor) {
    const { storeIds } = await service.session(actor);
    const stores = await service.stores(actor);
    return stores.filter(store => storeIds.includes(store.id));
  }

  async function connections(request: FastifyRequest, reply: FastifyReply) {
    reply.headers(safeHeaders);
    if (!allowIssuerProxy(request)) return reply.code(404).send();
    if (request.method === "POST" && request.headers.origin !== issuer.origin) return reply.code(403).send();
    const actor = await auth.authenticate(request);
    if (!actor) return request.method === "GET" ? reply.redirect("/accesso") : reply.code(401).send();
    const url = `${path}/connections`;
    if (request.method === "POST") {
      const body = typeof request.body === "string" ? new URLSearchParams(request.body) : new URLSearchParams();
      const [grantId, ...duplicates] = body.getAll("grantId");
      if (!grantId || duplicates.length || !flowId.test(grantId)) return reply.code(400).send();
      await dot.revoke(grantId, "disconnect", actor.id);
      return reply.code(303).redirect(url);
    }
    const active = await dot.list(actor.id);
    const stores = active.length ? await consentStores(actor) : [];
    const items = active.map(({ id, storeId }) => ({ id, name: stores.find(store => store.id === storeId)?.name ?? storeId }));
    return reply.header("content-security-policy", pagePolicy).header("referrer-policy", "same-origin")
      .type("text/html; charset=utf-8").send(renderOAuthConnectionsPage(items));
  }

  function register(app: FastifyInstance): void {
    app.get(metadataPath, async (request, reply) => {
      if (!allowIssuerProxy(request)) return reply.code(404).send();
      return reply.headers(safeHeaders).send({
        issuer: issuer.origin, authorization_endpoint: `${issuer.origin}${authorizationEndpoint}`,
        token_endpoint: `${issuer.origin}${tokenEndpoint}`, revocation_endpoint: `${issuer.origin}${revocationEndpoint}`,
        authorization_response_iss_parameter_supported: true,
        client_id_metadata_document_supported: true,
        scopes_supported: scopes, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
        token_endpoint_auth_methods_supported: ["none"], code_challenge_methods_supported: ["S256"]
      });
    });
    app.get(authorizationEndpoint, runProvider);
    app.get(`${authorizationEndpoint}/:uid`, runProvider);
    // The provider validates form bodies and takes control before Fastify parses them.
    app.post(tokenEndpoint, { onRequest: runProvider }, async () => {});
    app.post(revocationEndpoint, { onRequest: runProvider }, async () => {});
    if (!customer) {
      app.get(`${path}/connections`, connections);
      app.post(`${path}/connections`, { bodyLimit: 1024 }, connections);
    }
    app.get(`${path}/interaction/:uid`, interaction);
    app.post(`${path}/interaction/:uid`, { bodyLimit: 1024 }, interaction);
  }

  async function verify(token: string): Promise<(CustomerActor & { editorial?: boolean }) | null> {
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return null;
    const access = await provider.AccessToken.find(token);
    if (!access || !access.isValid || (!clientNames.has(access.clientId) && !isMuse(access.clientId))
        || access.aud !== resource || !validScopes(access.clientId, access.scope)) return null;
    if (!customer && access.clientId === chatGptClientId) return dotActor(access.grantId, access.accountId);
    const actor = await liveActor(access.grantId, access.accountId);
    if (actor && isMuse(access.clientId)) return { ...actor, museScopes: parseMuseScopes(access.scope) };
    if (actor && !customer && access.clientId === codexClientId) {
      const binding = await bindingAdapter.find(access.grantId);
      if (binding?.accountId === actor.id && binding.editorial === true && (await service.session(actor)).superadmin)
        return { ...actor, editorial: true };
    }
    return actor;
  }
  return { issuer: issuer.origin, verify, register };
}
