import { configureEnvironmentCopy } from "./restaurant-onboarding/copy-network";
import { configureReleases } from "./release-control";
import { pilotOrigin } from "@pizzaos/domain";
import { requestLimits } from "./request-limits";
import { registerOrderPushRoutes } from "./order-push/http";
import { registerStorePromotionRoutes } from "./store-promotions/http";
import Stripe from "stripe";
import { Pool } from "pg";
import { createQuantitySuggestions } from "./quantity-suggestions";
import { createAllergenSuggestions } from "./allergen-suggestions";
import { buildOrderingApp } from "./http-app";
import { registerPilotExtensionRoutes } from "./pilot-extensions";
import { registerDeliveryTrackingRoutes } from "./delivery/tracking-http";
import { registerDeliveryTipRoutes } from "./delivery-tips/http";
import { createConnectTipWebhook } from "./delivery-tips/stripe";
import { registerGroupOrderingRoutes } from "./group/group-http";
import { registerPromotionRoutes } from "./promotions";
import { registerOperationalEmailRoutes } from "./operational-emails";
import { createGoogleAddressAutocomplete, createGoogleDeliveryAddressLocation } from "./delivery-address-autocomplete";
import type { Diagnostics } from "./diagnostics";
import { OrderingError } from "./ordering-service";
import { createIndividualCartGuard } from "./individual-cart-context";
import { registerRealtimeRoutes } from "./realtime/http";
import { registerRuntimeJobExecutor } from "./jobs/runtime";
import { createTargetedStripeWebhook } from "./jobs/webhook";
import { createExecutionRuntime } from "./execution-runtime";
import { createPostgresCustomerContacts } from "./customer-contact";
import { registerImageGenerationRoutes } from "./image-generation/http";
import { registerCustomerPrivacy } from "./customer-privacy";
import { createWorkflowAdmission } from "./jobs/workflow-admission";
import { registerCustomerProfileRoutes } from "./customer-profile";
import { registerCustomerEngagementRoutes } from "./customer-engagement";
import { registerCustomerMembershipRoutes, reconcileCustomerMembershipWebhook } from "./customer-memberships";
import { restaurantStripeConfiguration } from "./restaurant-onboarding/configuration";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";
import { registerRestaurantOnboardingRoutes } from "./restaurant-onboarding/http";
import { createMcpIdentity } from "./mcp/oauth";
import { agentPublicRoutes, registerAgentMcp } from "./mcp/agents";
import { MCP_PUBLIC_ROUTES, registerPizzaOsMcp } from "./mcp/http";
import { createCustomerTransactions } from "./mcp/customer/transactions";
import { customerMcpMetadataPath, customerMcpPath } from "./mcp/customer/contract";
import { registerCustomerMcp } from "./mcp/customer/http";
import { createAssistedOrdering } from "./mcp/customer/ordering";
import { createAssistedCartRepository } from "./mcp/customer/repository";
import { configureSandboxOrders } from "./mcp/sandbox-runtime";
import { createSiteEditor, registerSiteRoutes } from "./site-cms";
import { registerPlatformIntegrationRoutes } from "./platform-integrations";
import { registerPhoneVerificationRoutes } from "./phone-verification";
import { warehouseAnalytics } from "./analytics-warehouse/service";
import { createWarehouseAssistant } from "./analytics-warehouse/assistant";
import { registerWarehouseAnalyticsRoutes } from "./analytics-warehouse/http";
import { registerWarehouseMenuTelemetry } from "./analytics-warehouse/telemetry";
import { createAnalyticsDatabasePool } from "./analytics-warehouse/database-targets";

/** HTTP composition; durable steps use execution-runtime without importing this module. */
export async function createOrderingRuntime(env:Record<string,string | undefined> = process.env, diagnostics?:Diagnostics) {
  const context=await createExecutionRuntime(env,diagnostics);
  const {pool,config,reporting,stripe,storeImages,operational,service,groups,auth}=context;
  let oauthPool: Pool | undefined;
  const analyticsError = (error: unknown) => reporting.report(error, { operation: "warehouse_read", provider: "postgresql", category: "dependency" });
  let warehouse: Pool | undefined;
  let telemetryPool: Pool | undefined;
  try {
    if (env.ANALYTICS_WAREHOUSE_READ_URL?.trim()) {
      warehouse = createAnalyticsDatabasePool(env, "ANALYTICS_WAREHOUSE_READ_URL", "WAREHOUSE");
      warehouse.on("error", analyticsError);
    }
    if (warehouse && config.environment === "test" && env.PIZZAOS_WAREHOUSE_MENU_TELEMETRY_ENABLED === "true") {
      telemetryPool = createAnalyticsDatabasePool(env, "ANALYTICS_WAREHOUSE_TELEMETRY_URL", "WAREHOUSE");
      telemetryPool.on("error", analyticsError);
    }
  } catch (error) { analyticsError(error); }
  const analytics = warehouseAnalytics({ operational: pool, warehouse, service, legacy: operational.analytics, menuTelemetry: Boolean(telemetryPool),
    assistant: createWarehouseAssistant({ key: env.ANALYTICS_AI_OPENAI_KEY, model: env.ANALYTICS_AI_MODEL }),
    usePublishedReport: env.ANALYTICS_WAREHOUSE_USE_PUBLISHED_REPORT === "true", onWarehouseError: analyticsError });
  try {
    registerRuntimeJobExecutor(context);
    const handleStripeEvent = createTargetedStripeWebhook({ pool, service, groups, repository: operational.repository, environment: config.environment });
    const { adminOrigin, stripeConfiguration } = restaurantStripeConfiguration(env, config);
    const mcpEnabled = config.environment === "test" && env.PIZZAOS_MCP_ENABLED === "true";
    const mcpOrigin = mcpEnabled ? new URL(env.PIZZAOS_MCP_ORIGIN ?? "") : undefined;
    const assistedStores = env.PIZZAOS_MCP_CUSTOMER_STORE_IDS?.trim();
    const assistedStoreIds = assistedStores === "*" ? "all" : new Set(assistedStores?.split(",").map(id => id.trim()).filter(Boolean));
    if (mcpOrigin && (mcpOrigin.protocol !== "https:" || mcpOrigin.href !== mcpOrigin.origin + "/"
      || !config.orderingDomain || !adminOrigin || !config.origins.includes(adminOrigin))) {
      throw new Error("Configurazione del server MCP PizzaOS non valida.");
    }
    const onboardingStripe = stripeConfiguration ? new Stripe(config.stripeSecretKey, { timeout: 4000, maxNetworkRetries: 0 }) : stripe;
    const environmentCopy = configureEnvironmentCopy(pool, config, env);
    const onboarding = createRestaurantOnboarding({ pool, copyDestinations: environmentCopy?.destinations, proposalSecret: config.authSecret, adminOrigin, releaseTarget: config.releaseTarget, demoStores: context.demoStores, email: context.email, stripe: onboardingStripe, configuration: stripeConfiguration, orderingDomain: config.orderingDomain,
      repository: operational.repository, ordering: service, superadminEmails: config.superadminEmails, integrations: context.integrations });
    const stripeEvent = (body: Buffer, signature: string, secret: string): Stripe.Event => {
      let event: Stripe.Event;
      try { event = stripe.webhooks.constructEvent(body, signature, secret); }
      catch (error) {
        if (error !== null && typeof error === "object" && "type" in error && error.type === "StripeSignatureVerificationError") throw new OrderingError("invalid_input", "Firma webhook non valida.");
        throw error;
      }
      if (event.livemode !== (config.environment === "production")) throw new OrderingError("invalid_input", "Evento di un ambiente diverso.");
      return event;
    };
    const customerIssuer = config.orderingAuthOrigin;
    const orderingDomain = config.orderingDomain;
    const assistedOrdering = mcpOrigin && customerIssuer && orderingDomain && (assistedStoreIds === "all" || assistedStoreIds.size)
      ? createAssistedOrdering({ service, repository: createAssistedCartRepository(pool), domain: orderingDomain, storeIds: assistedStoreIds })
      : undefined;
    const publicMcpRoutes = new Set(mcpOrigin ? [...MCP_PUBLIC_ROUTES, ...agentPublicRoutes] : []);
    if (assistedOrdering) {
      publicMcpRoutes.add(customerMcpPath);
      publicMcpRoutes.add(customerMcpMetadataPath);
    }
    const customerContacts = createPostgresCustomerContacts(pool, { environment: config.environment, availableChannels: context.phoneVerificationChannels });
    const deliveryAddressAutocomplete = config.googleMapsApiKey ? createGoogleAddressAutocomplete(config.googleMapsApiKey) : undefined;
    const app = buildOrderingApp({ service, ...auth,
      environmentCopy,
      releaseControl: configureReleases(pool,config.releaseTarget,environmentCopy?.probe,env),
      suggestQuantities: createQuantitySuggestions(pool, env.OPENAI_API_KEY),
      suggestAllergens: createAllergenSuggestions(pool, env.OPENAI_API_KEY), requestLimits: requestLimits(env), mcpPublicRoutes: publicMcpRoutes, assistedCarts: assistedOrdering,
      customerOrigin: config.orderingAuthOrigin,
      customerContacts, customerDocuments: context.customerDocuments, beforeIndividualCart: createIndividualCartGuard(groups), diagnostics: reporting, menuImages: storeImages,
      orderingSites: config.orderingDomain ? { domain: config.orderingDomain, origins: config.origins, repository: operational.repository } : undefined,
      deliveryAddressAutocomplete,
      deliveryAddressLocation: config.googleMapsApiKey ? createGoogleDeliveryAddressLocation(config.googleMapsApiKey) : undefined,
      async webhook(body, signature) {
        const event = stripeEvent(body, signature, config.stripeWebhookSecret);
        if (event.account) throw new OrderingError("invalid_input", "Evento Connect su un ingresso diverso.");
        await onboarding.billingWebhook(event);
        await reconcileCustomerMembershipWebhook(context.memberships, event);
        await handleStripeEvent(event);
      },
      connectWebhook: stripeConfiguration ? async (body, signature) => {
        const event = stripeEvent(body, signature, stripeConfiguration.connectWebhookSecret);
        if (!event.account) throw new OrderingError("invalid_input", "Evento senza conto Stripe Connect.");
        await onboarding.connectWebhook(event);
        await reconcileCustomerMembershipWebhook(context.memberships, event);
        await createConnectTipWebhook(stripe, stripeConfiguration.connectWebhookSecret, config.environment === "production", context.tips)(body, signature);
        await handleStripeEvent(event);
      } : undefined
    });
    if (mcpOrigin && adminOrigin) {
      registerAgentMcp(app, pool, config.superadminEmails, mcpOrigin.origin, config.environment === "test", config.releaseTarget);
      const resource = mcpOrigin.origin + "/mcp";
      // Token transactions hold a connection during permission reads on the operational pool.
      oauthPool = new Pool({ connectionString: config.databaseUrl, max: 2, connectionTimeoutMillis: 4_000 });
      oauthPool.on("error", error => reporting.report(error, { operation: "mcp_oauth_database", provider: "postgresql", category: "dependency" }));
      const identity = createMcpIdentity({ pool: oauthPool, auth, service, adminOrigin, resource, authSecret: config.authSecret });
      app.addHook("onClose", async () => { await oauthPool?.end(); });
      identity.register(app);
      registerPizzaOsMcp(app, {
        editor: createSiteEditor(pool, env.PIZZAOS_SITE_MEDIA_ORIGIN ?? mcpOrigin.origin, config.superadminEmails),
        resource, issuer: identity.issuer, verify: identity.verify, service, images: storeImages, generation: context.imageGeneration,
        generationEnabled: Boolean(env.OPENAI_API_KEY?.trim()), offers: operational.offers, orderingDomain: config.orderingDomain,
        addressSearchEnabled: Boolean(config.geoapifyApiKey), analytics: warehouse ? analytics : undefined,
        sandboxOrders: configureSandboxOrders(config, env, pool, stripe, operational.delivery),
        buildRevision: env.PIZZAOS_RELEASE_SHA ?? env.VERCEL_GIT_COMMIT_SHA
      });
      if (assistedOrdering && customerIssuer) {
        const resource = new URL(customerMcpPath, mcpOrigin).href;
        const customer = createMcpIdentity({
          pool: oauthPool, auth, service, adminOrigin: customerIssuer, resource, authSecret: config.authSecret, audience: "customer",
        });
        customer.register(app);
        const transactions = createCustomerTransactions({ service, assisted: assistedOrdering, contacts: customerContacts,
          addresses: deliveryAddressAutocomplete, customerOrigin: customerIssuer, secret: config.authSecret });
        registerCustomerMcp(app, { resource, transactions, issuer: customer.issuer, verify: customer.verify, ordering: assistedOrdering });
      }
    }
    registerSiteRoutes(app, { pool,
      mailEndpoint: env.KREMISI_MAIL_ENDPOINT ?? (env.VERCEL_ENV === "production" ? "https://api.kremisi.com/pizzaos-mail.php" : undefined),
      authenticate: auth.authenticate, superadminEmails: config.superadminEmails, mediaOrigin: env.PIZZAOS_SITE_MEDIA_ORIGIN ?? (env.VERCEL ? "https://api.pizzaos.app" : undefined) });
    registerPlatformIntegrationRoutes(app, { integrations: context.integrations, authenticate: auth.authenticate });
    registerPhoneVerificationRoutes(app, { verifications: context.verifications, authenticate: auth.authenticate });
    registerRestaurantOnboardingRoutes(app, { authenticate: auth.authenticate, onboarding: onboarding.port, callback: onboarding.callback, adminOrigin,
      pilotAdminOrigin: pilotOrigin("admin", adminOrigin, config.releaseTarget) });
    registerOrderPushRoutes(app, { push: context.push, authenticate: auth.authenticate, sessionId: auth.sessionId });
    registerCustomerPrivacy(app, { pool, authenticate: auth.authenticate, superadmins: config.superadminEmails, admission: createWorkflowAdmission() });
    registerCustomerProfileRoutes(app, { profiles: context.profiles, authenticate: auth.authenticate });
    registerCustomerEngagementRoutes(app, { engagement: context.engagement, authenticate: auth.authenticate });
    registerCustomerMembershipRoutes(app, { memberships: context.memberships, authenticate: auth.authenticate });
    registerImageGenerationRoutes(app, { generation: context.imageGeneration, authenticate: auth.authenticate });
    registerPilotExtensionRoutes(app, { analytics, delivery: operational.delivery, authenticate: auth.authenticate });
    registerWarehouseAnalyticsRoutes(app, analytics, auth.authenticate);
    if (telemetryPool) registerWarehouseMenuTelemetry(app, { service, source: pool, pool: telemetryPool,
      customerOrigin: config.orderingAuthOrigin, pilotCustomerOrigin: pilotOrigin("client", config.orderingAuthOrigin, config.releaseTarget),
      orderingDomain: config.orderingDomain });
    registerDeliveryTrackingRoutes(app, { pool, authenticate: auth.authenticate });
    registerDeliveryTipRoutes(app, { tips: context.tips, authenticate: auth.authenticate });
    registerPromotionRoutes(app, { promotions: operational.promotions, authenticate: auth.authenticate });
    registerStorePromotionRoutes(app, { offers: operational.offers, authenticate: auth.authenticate, images: storeImages, generation: context.imageGeneration });
    registerGroupOrderingRoutes(app, { groups, authenticate: auth.authenticate });
    registerOperationalEmailRoutes(app, { emails: operational.emails, authenticate: auth.authenticate });
    if (config.realtime) registerRealtimeRoutes(app, { pool, repository: operational.repository, ...config.realtime, superadminEmails: config.superadminEmails, authenticate: auth.authenticate, origins: config.origins, orderingDomain: config.orderingDomain,
      isCustomerOrigin: config.orderingAuthOrigin ? auth.isCustomerOrigin : undefined });
    app.addHook("onClose", async () => { await Promise.all([context.close(), warehouse?.end(), telemetryPool?.end()]); });
    await app.ready();
    return { app, diagnostics: reporting,
      async close() { try { await app.close(); } finally { await reporting.flush(); } } };
  } catch (error) {
    try { await Promise.all([oauthPool?.end(), warehouse?.end(), telemetryPool?.end()]); } finally { await context.close(); }
    throw error;
  }
}
