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

/** Lowest owner of authoritative domain composition, shared by HTTP and durable job steps. */
export async function createExecutionRuntime(env: Record<string,string | undefined> = process.env, diagnostics?: Diagnostics) {
  const reporting = diagnostics ?? await createRuntimeDiagnostics(env);
  const config = readRuntimeConfiguration(env);
  const pool = new Pool({ connectionString: config.databaseUrl, max: 5 });
  pool.on("error", error => { reporting.report(error, { operation: "database_connection", provider: "postgresql", code: "database_connection_lost", category: "dependency" }); });
  try {
    const repository = createOrderingRuntimeRepository(pool, createWorkflowAdmission());
    if (!repository.read) throw new Error("Letture canoniche non configurate.");
    await repository.read(() => true, { kind: "identity", operation: "session" });
    const stripe = new Stripe(config.stripeSecretKey);
    const email = readOperationalEmailConfiguration(env);
    const pushConfiguration = readOrderPushConfiguration(env);
    const storeImages = createPostgresMenuImages(pool);
    const operational = createOperationalEmailServices({ repository, payments: createStripeOrderingPayments(stripe, reporting),
      storeImages,
      superadminEmails: config.superadminEmails, reservationMs: config.reservationMs, email, diagnostics: reporting, activateOrderCalendar: true,
      storeGeocoding: config.geoapifyApiKey ? createGeoapifyStoreGeocoder(config.geoapifyApiKey, config.authSecret) : undefined });
    const { service } = operational;
    const menu = service.menu;
    if (!menu) throw new Error("Gestione menu non configurata.");
    const imageGeneration = createImageGenerationService({ pool, images: storeImages,
      authorize: async (actor, storeId) => { await menu.imageAccess(actor, storeId); },
      loadContext: (actor, storeId, draftId, productId) => loadMenuImageContext(service, actor, storeId, draftId, productId),
      provider: createOpenAIImageProvider(env.OPENAI_API_KEY ?? ""), admit: createImageGenerationAdmission() });
    const groups = createGroupOrderingService({ repository: operational.repository, ordering: service, payments: createStripeOrderingPayments(stripe, reporting), diagnostics: reporting });
    const auth = createOrderingAuth({ pool, secret: config.authSecret, proxySecret: config.proxySecret, origins: config.origins,
      orderingDomain: config.orderingDomain, orderingAuthOrigin: config.orderingAuthOrigin,
      googleClientId: config.googleClientId, googleClientSecret: config.googleClientSecret,
      smtpUrl: config.smtpUrl, emailFrom: config.emailFrom, demoPassword: config.demoPassword, demoHandoff: config.demoHandoff, diagnostics: reporting, onSessionEnded: sessionId => push.deactivateSession(sessionId) });
    const push = createOrderPushService({ repository: operational.repository, configuration: pushConfiguration, sender: createWebPushSender(pushConfiguration), isSessionActive: auth.isSessionActive, diagnostics: reporting });
    return { pool,config,reporting,diagnostics:reporting,stripe,email,storeImages,operational,service,groups,auth,push,imageGeneration,emails:operational.emails,
      async close() { try { await email.sender?.close?.(); } finally { await pool.end(); } } };
  } catch(error) { await pool.end(); throw error; }
}
