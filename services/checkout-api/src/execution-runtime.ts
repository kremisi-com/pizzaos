import { createOrderPushService } from "./order-push";
import { createWebPushSender, readOrderPushConfiguration } from "./order-push/sender";
import { Pool } from "pg";
import Stripe from "stripe";
import { createOrderingAuth } from "./auth-runtime";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createStripeOrderingPayments } from "./stripe-payments";
import { createGroupOrderingService } from "./group/group-service";
import { createOperationalEmailServices, readOperationalEmailConfiguration } from "./operational-emails";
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
import { createCustomerDirectory, createCustomerCouponGateway, createCustomerCampaignSender, createCustomerEngagementAdmission, createCustomerEngagementService, createPostgresEngagementRepository, registerCustomerEngagementExecutor } from "./customer-engagement";
import { OrderingError } from "./ordering-service";
import { createDeliveryTipService } from "./delivery-tips/service";
import { createStripeTipProvider, readTipConfiguration } from "./delivery-tips/stripe";
import { createStoreStripeService } from "./store-stripe/service";

/** Lowest owner of authoritative domain composition, shared by HTTP and durable job steps. */
export async function createExecutionRuntime(env: Record<string,string | undefined> = process.env, diagnostics?: Diagnostics) {
  const reporting = diagnostics ?? await createRuntimeDiagnostics(env);
  const config = readRuntimeConfiguration(env);
  const pool = new Pool({ connectionString: config.databaseUrl, max: 5 });
  pool.on("error", error => { reporting.report(error, { operation: "database_connection", provider: "postgresql", code: "database_connection_lost", category: "dependency" }); });
  try {
    const admission = createWorkflowAdmission();
    const stripe = new Stripe(config.stripeSecretKey);
    const tipConfig = readTipConfiguration(env);
    if (tipConfig.webhookSecret && config.environment === "production" && !/^[sr]k_live_/.test(config.stripeSecretKey)) {
      throw new Error("Per abilitare Stripe Connect in produzione serve una chiave Stripe live.");
    }
    const storeStripe = createStoreStripeService({ pool, stripe, environment: config.environment, superadminEmails: config.superadminEmails,
      existingAccounts: tipConfig.accounts, connectConfigured: Boolean(tipConfig.webhookSecret) });
    const activeAccount = storeStripe.activeAccount;
    const repository = createOrderingRuntimeRepository(pool, admission, activeAccount);
    if (!repository.read) throw new Error("Letture canoniche non configurate.");
    await repository.read(() => true, { kind: "identity", operation: "session" });
    const payments = createStripeOrderingPayments(stripe, reporting);
    const tips = createDeliveryTipService({ pool, provider: createStripeTipProvider(stripe), accounts: activeAccount,
      admission, superadminEmails: config.superadminEmails });
    const email = readOperationalEmailConfiguration(env);
    const pushConfiguration = readOrderPushConfiguration(env);
    const storeImages = createPostgresMenuImages(pool);
    const operational = createOperationalEmailServices({ repository, payments,
      storeImages,
      superadminEmails: config.superadminEmails, reservationMs: config.reservationMs, email, diagnostics: reporting, activateOrderCalendar: true,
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
    const groups = createGroupOrderingService({ repository: operational.repository, ordering: service, payments, diagnostics: reporting });
    const auth = createOrderingAuth({ pool, secret: config.authSecret, proxySecret: config.proxySecret, origins: config.origins,
      orderingDomain: config.orderingDomain, orderingAuthOrigin: config.orderingAuthOrigin,
      googleClientId: config.googleClientId, googleClientSecret: config.googleClientSecret,
      smtpUrl: config.smtpUrl, emailFrom: config.emailFrom, demoPassword: config.demoPassword, demoHandoff: config.demoHandoff, diagnostics: reporting, onSessionEnded: sessionId => push.deactivateSession(sessionId) });
    const push = createOrderPushService({ repository: operational.repository, configuration: pushConfiguration, sender: createWebPushSender(pushConfiguration), isSessionActive: auth.isSessionActive, diagnostics: reporting });
    const memberships = createCustomerMembershipService({ repository: operational.repository, provider: createStripeMembershipProvider(stripe), superadminEmails: config.superadminEmails });
    const directory = createCustomerDirectory(pool, service);
    const profiles = createCustomerProfileService({ repository: createPostgresCustomerProfiles(pool, { emailAccessEnabled: Boolean(config.smtpUrl && config.emailFrom), superadminEmails: config.superadminEmails }),
      onBirthDateChanged: customerId => engagement.customerProfileChanged(customerId),
      authorizeCorrection: async (actor, storeId, customerId) => {
        await directory.authorize(actor, storeId);
        if (!(await directory.customers(storeId)).some(customer => customer.id === customerId)) throw new OrderingError("forbidden", "Cliente non collegato alla sede.");
      } });
    const engagementRepository = createPostgresEngagementRepository(pool, { superadminEmails: config.superadminEmails });
    const marketingSender = createCustomerCampaignSender({ pool, repository: engagementRepository, env, isSessionActive: auth.isSessionActive });
    const engagement = createCustomerEngagementService({ repository: engagementRepository, profiles, directory,
      coupons: createCustomerCouponGateway({ repository: operational.repository, superadminEmails: config.superadminEmails }),
      sender: marketingSender, admit: createCustomerEngagementAdmission() });
    registerCustomerEngagementExecutor(engagement);
    return { pool,config,reporting,diagnostics:reporting,stripe,email,storeImages,operational,service,groups,auth,push,imageGeneration,memberships,profiles,engagement,tips,tipConfig,storeStripe,emails:operational.emails,
      async close() { try { marketingSender.close(); await email.sender?.close?.(); } finally { await pool.end(); } } };
  } catch(error) { await pool.end(); throw error; }
}
