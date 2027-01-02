import { createOperationalRoadTimes } from "./operational-road-times";
import { checkoutDemand } from "./checkout-demand";
import { scheduleDemandExpiry } from "./jobs/workflow-admission";
import { checkoutRoads } from "./checkout-roads";
import { createOrderPushService } from "./order-push";
import { createWebPushSender, readOrderPushConfiguration } from "./order-push/sender";
import { Pool } from "pg";
import Stripe from "stripe";
import { createOrderingAuth } from "./auth-runtime";
import { commercialDemoStores } from "./commercial-demo";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { isOrderingTestDatabase } from "./entity-ordering-repository";
import { createStripeOrderingPayments } from "./stripe-payments";
import { createGroupOrderingService } from "./group/group-service";
import { createCustomerDocuments } from "./customer-documents";
import { createOperationalEmailServices, readOperationalEmailConfiguration } from "./operational-emails";
import { paymentsUnavailable, withoutPayments } from "./payments-disabled";
import { assertCommercialStorage } from "./commercial-binding";
import { readRuntimeConfiguration } from "./runtime-config";
import { createGeoapifyStoreGeocoder } from "./store-address";
import { createRuntimeDiagnostics } from "./sentry-reporter";
import type { Diagnostics } from "./diagnostics";
import { createPostgresMenuImages } from "./menu-images";
import { createWorkflowAdmission } from "./jobs/workflow-admission";
import { createImageGenerationService } from "./image-generation";
import { createOpenAIImageProvider } from "./image-generation/provider";
import { createImageGenerationAdmission } from "./image-generation/admission";
import { loadMenuImageContext } from "./image-generation-context";
import { createCustomerMembershipService, createStripeMembershipProvider } from "./customer-memberships";
import { createCustomerProfileService, createPostgresCustomerProfiles } from "./customer-profile";
import { createCustomerDirectory, createCustomerCouponGateway, createCustomerCampaignSender, createCustomerEngagementAdmission, createCustomerEngagementService, createCustomerOfMonthGateway, createPostgresEngagementRepository, registerCustomerEngagementExecutor } from "./customer-engagement";
import { createDeliveryTipService } from "./delivery-tips/service";
import { createStripeTipProvider } from "./delivery-tips/stripe";
import { createRestaurantTipAccountResolver } from "./delivery-tips/restaurant-account";
import { restaurantStripeConfiguration } from "./restaurant-onboarding/configuration";
import { createPlatformIntegrations, phonePolicyId } from "./platform-integrations";
import { runtimeIntegrationDefinitions, sandboxPhoneEnvironment } from "./platform-integrations/configuration";
import { guardMembershipProvider, guardOrderingPayments, guardTipProvider } from "./platform-integrations/providers";
import { createPhoneVerificationService, createTwilioVerificationProvider, readPhoneVerificationConfiguration, readMetaVerificationConfiguration, createMetaVerificationSender } from "./phone-verification";

/** Lowest owner of authoritative domain composition, shared by HTTP and durable job steps. */
export async function createExecutionRuntime(env: Record<string,string | undefined> = process.env, diagnostics?: Diagnostics) {
  const reporting = diagnostics ?? await createRuntimeDiagnostics(env);
  const config = readRuntimeConfiguration(env);
  const pool = new Pool({ connectionString: config.databaseUrl, max: 5 });
  // Admission may run while an owning flow holds an operational transaction.
  const integrationPool = new Pool({ connectionString: config.databaseUrl, max: 2, connectionTimeoutMillis: 4_000 });
  pool.on("error", error => { reporting.report(error, { operation: "database_connection", provider: "postgresql", code: "database_connection_lost", category: "dependency" }); });
  integrationPool.on("error", error => { reporting.report(error, { operation: "integration_policy_database", provider: "postgresql", code: "database_connection_lost", category: "dependency" }); });
  try {
    if (config.releaseTarget === "production") await assertCommercialStorage(pool, env);
    const admission = createWorkflowAdmission();
    const demoStores = await commercialDemoStores(env, pool);
    const storage = createOrderingRuntimeRepository(pool, admission, config.superadminEmails, env.ANALYTICS_WAREHOUSE_CAPTURE === "true", demoStores,
      config.releaseTarget === "production" && !config.paymentsDisabled);
    const repository = config.paymentsDisabled ? withoutPayments(storage, config.releaseTarget === "production") : storage;
    if (!repository.read) throw new Error("Letture canoniche non configurate.");
    await repository.read(() => true, { kind: "identity", operation: "session" });
    const sandboxEnabled = config.environment === "test" && env.PIZZAOS_MCP_ENABLED === "true"
      && await isOrderingTestDatabase(pool);
    const stripe = !config.paymentsDisabled && config.stripeSecretKey ? new Stripe(config.stripeSecretKey) : undefined;
    const integrations = createPlatformIntegrations({ pool: integrationPool, storePolicies: true, environment: config.environment,
      superadminEmails: config.superadminEmails, definitions: runtimeIntegrationDefinitions(env, config) });
    const phoneConfiguration = readPhoneVerificationConfiguration(env);
    const metaConfiguration = readMetaVerificationConfiguration(env);
    const sandboxEnv = sandboxPhoneEnvironment(env);
    const sandboxMeta = readMetaVerificationConfiguration(sandboxEnv);
    const verifications = createPhoneVerificationService({ pool, integrations,
      sandbox: { provider: createTwilioVerificationProvider(readPhoneVerificationConfiguration(sandboxEnv)),
        whatsapp: createMetaVerificationSender(sandboxMeta), otpSecret: sandboxMeta.otpSecret },
      provider: createTwilioVerificationProvider(phoneConfiguration),
      whatsapp: createMetaVerificationSender(metaConfiguration), otpSecret: metaConfiguration.otpSecret,
      environment: config.environment, channels: ["whatsapp", "sms"] });
    const phoneVerificationChannels = async (storeId?: string) => {
      const channels = ["whatsapp", "sms"] as const;
      const availability = await Promise.all(channels.map(channel => integrations.available(phonePolicyId(channel === "whatsapp" ? "meta_whatsapp" : "twilio_sms", storeId))));
      return channels.filter((_, index) => availability[index]);
    };
    const payments = stripe ? guardOrderingPayments(createStripeOrderingPayments(stripe, reporting), integrations)
      : { create: paymentsUnavailable, read: paymentsUnavailable, cancel: paymentsUnavailable,
        refund: paymentsUnavailable, readRefund: paymentsUnavailable };
    const { stripeConfiguration } = restaurantStripeConfiguration(env, config);
    const tips = createDeliveryTipService({ pool, provider: stripe
      ? guardTipProvider(createStripeTipProvider(stripe), integrations)
      : { ready: async () => false, create: paymentsUnavailable, read: paymentsUnavailable, cancel: paymentsUnavailable },
      accounts: createRestaurantTipAccountResolver(pool, Boolean(stripeConfiguration)), admission, superadminEmails: config.superadminEmails });
    const email = readOperationalEmailConfiguration(env);
    email.allowRecipient = recipient => integrations.allowed("operational_email", recipient);
    const pushConfiguration = readOrderPushConfiguration(env);
    const storeImages = createPostgresMenuImages(pool);
    const routesApiKey = env.GOOGLE_ROUTES_API_KEY?.trim();
    const customerDocuments = createCustomerDocuments(pool);
    const operational = createOperationalEmailServices({ repository, payments, customerDocuments,
      storeImages,
      superadminEmails: config.superadminEmails, reservationMs: config.reservationMs, email, diagnostics: reporting, activateOrderCalendar: true,
      demoImportSecret: config.authSecret, environment: sandboxEnabled ? "test" : undefined,
      operationalRoadTimes: routesApiKey ? createOperationalRoadTimes(routesApiKey) : undefined,
      requireCoordinateTime: !!config.googleMapsApiKey, requireServiceCalendar: true, demand:checkoutDemand(pool,scheduleDemandExpiry,config.authSecret),
      checkoutRoads: routesApiKey ? checkoutRoads(pool,routesApiKey,Number(env.CHECKOUT_ROUTES_DAILY_ELEMENTS ?? 500)) : undefined,
      storeGeocoding: config.geoapifyApiKey ? createGeoapifyStoreGeocoder(config.geoapifyApiKey, config.authSecret) : undefined });
    const { service } = operational;
    const menu = service.menu;
    if (!menu) throw new Error("Gestione menu non configurata.");
    const imageGeneration = createImageGenerationService({ pool, images: storeImages,
      authorize: async (actor, storeId) => { await menu.imageAccess(actor, storeId); },
      loadContext: (actor, storeId, draftId, productId) => draftId.startsWith("offer:")
        ? operational.offers.generationContext(actor, storeId, draftId.slice(6), productId)
        : loadMenuImageContext(service, actor, storeId, draftId, productId),
      provider: createOpenAIImageProvider(env.OPENAI_API_KEY ?? ""), admit: createImageGenerationAdmission() });
    const groups = createGroupOrderingService({ requireCoordinateTime: !!config.googleMapsApiKey, repository: operational.repository, ordering: service, payments, diagnostics: reporting });
    const auth = createOrderingAuth({ pool, secret: config.authSecret, proxySecret: config.proxySecret, origins: config.origins,
      orderingDomain: config.orderingDomain, orderingAuthOrigin: config.orderingAuthOrigin,
      googleClientId: config.googleClientId, googleClientSecret: config.googleClientSecret,
      smtpUrl: config.smtpUrl, emailFrom: config.emailFrom, siteProxySecret: config.siteProxySecret, pocPublicKey: config.pocPublicKey, demoPassword: config.demoPassword, demoHandoff: config.demoHandoff, diagnostics: reporting, onSessionEnded: sessionId => push.deactivateSession(sessionId) });
    const push = createOrderPushService({ repository: operational.repository, configuration: pushConfiguration, sender: createWebPushSender(pushConfiguration), isSessionActive: auth.isSessionActive, diagnostics: reporting });
    const memberships = createCustomerMembershipService({ requireRegisteredCustomer: true, repository: operational.repository, provider: stripe
      ? guardMembershipProvider(createStripeMembershipProvider(stripe), integrations)
      : { create: paymentsUnavailable, read: paymentsUnavailable, cancel: paymentsUnavailable, refund: paymentsUnavailable },
      superadminEmails: config.superadminEmails });
    const directory = createCustomerDirectory(pool, service);
    const profiles = createCustomerProfileService({ repository: createPostgresCustomerProfiles(pool, { environment: config.environment, emailAccessEnabled: Boolean(config.smtpUrl && config.emailFrom), phoneVerificationChannels }) });
    const engagementRepository = createPostgresEngagementRepository(pool, { superadminEmails: config.superadminEmails, orderingDomain: config.orderingDomain });
    const marketingSender = createCustomerCampaignSender({ pool, repository: engagementRepository, env, isSessionActive: auth.isSessionActive,
      allowEmailRecipient: recipient => integrations.allowed("marketing_email", recipient) });
    const engagement = createCustomerEngagementService({ repository: engagementRepository, profiles, directory,
      coupons: createCustomerCouponGateway({ repository: operational.repository, superadminEmails: config.superadminEmails }),
      monthlyAwards: createCustomerOfMonthGateway(repository),
      sender: marketingSender, admit: createCustomerEngagementAdmission() });
    registerCustomerEngagementExecutor(engagement);
    return { customerDocuments,demoStores,pool,config,reporting,diagnostics:reporting,stripe,email,storeImages,operational,service,groups,auth,push,imageGeneration,memberships,profiles,engagement,tips,integrations,verifications,phoneVerificationChannels,emails:operational.emails,
      async close() {
        try { marketingSender.close(); await email.sender?.close?.(); }
        finally { await Promise.all([pool.end(), integrationPool.end()]); }
      } };
  } catch(error) { await Promise.all([pool.end(), integrationPool.end()]); throw error; }
}
