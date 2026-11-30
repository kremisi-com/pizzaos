import { createOrderPushService, withOrderPush } from "./order-push";
import { createWebPushSender, readOrderPushConfiguration } from "./order-push/sender";
import { Pool } from "pg";
import Stripe from "stripe";
import { createOrderingAuth } from "./auth-runtime";
import { createPostgresOrderingRepository } from "./postgres-repository";
import { createStripeOrderingPayments } from "./stripe-payments";
import { createGroupOrderingService } from "./group/group-service";
import { createOperationalEmailServices, readOperationalEmailConfiguration } from "./operational-emails";
import { readRuntimeConfiguration } from "./runtime-config";
import { createGeoapifyStoreGeocoder } from "./store-address";
import { createRuntimeDiagnostics } from "./sentry-reporter";
import type { Diagnostics } from "./diagnostics";
import { createPostgresMenuImages } from "./menu-images";
import { projectRealtimeChanges } from "./realtime/repository";
import { createRuntimeJobHooks } from "./jobs/admission";
import { createWorkflowAdmission } from "./jobs/workflow-admission";

/** Lowest owner of authoritative domain composition, shared by HTTP and durable job steps. */
export async function createExecutionRuntime(env: Record<string,string | undefined> = process.env, diagnostics?: Diagnostics) {
  const reporting = diagnostics ?? await createRuntimeDiagnostics(env);
  const config = readRuntimeConfiguration(env);
  const pool = new Pool({ connectionString: config.databaseUrl, max: 5 });
  pool.on("error", error => { reporting.report(error, { operation: "database_connection", provider: "postgresql", code: "database_connection_lost", category: "dependency" }); });
  try {
    await pool.query("SELECT snapshot_version FROM individual_ordering_state LIMIT 1");
    const stripe = new Stripe(config.stripeSecretKey);
    const email = readOperationalEmailConfiguration(env);
    const pushConfiguration = readOrderPushConfiguration(env);
    const storeImages = createPostgresMenuImages(pool);
    const jobs = createRuntimeJobHooks({ admission: createWorkflowAdmission() });
    const operational = createOperationalEmailServices({ repository: withOrderPush(createPostgresOrderingRepository(pool, { async beforeCommit(connection, context) {
      await projectRealtimeChanges(connection, context);
      await jobs.beforeCommit(connection, context);
    } })), payments: createStripeOrderingPayments(stripe, reporting),
      storeImages,
      superadminEmails: config.superadminEmails, reservationMs: config.reservationMs, email, diagnostics: reporting, activateOrderCalendar: true,
      storeGeocoding: config.geoapifyApiKey ? createGeoapifyStoreGeocoder(config.geoapifyApiKey, config.authSecret) : undefined });
    const { service } = operational;
    const groups = createGroupOrderingService({ repository: operational.repository, ordering: service, payments: createStripeOrderingPayments(stripe, reporting), diagnostics: reporting });
    const auth = createOrderingAuth({ pool, secret: config.authSecret, proxySecret: config.proxySecret, origins: config.origins,
      orderingDomain: config.orderingDomain, orderingAuthOrigin: config.orderingAuthOrigin,
      googleClientId: config.googleClientId, googleClientSecret: config.googleClientSecret,
      smtpUrl: config.smtpUrl, emailFrom: config.emailFrom, demoPassword: config.demoPassword, demoHandoff: config.demoHandoff, diagnostics: reporting, onSessionEnded: sessionId => push.deactivateSession(sessionId) });
    const push = createOrderPushService({ repository: operational.repository, configuration: pushConfiguration, sender: createWebPushSender(pushConfiguration), isSessionActive: auth.isSessionActive, diagnostics: reporting });
    return { pool,config,reporting,diagnostics:reporting,stripe,email,storeImages,operational,service,groups,auth,push,emails:operational.emails,
      async close() { try { await email.sender?.close?.(); } finally { await pool.end(); } } };
  } catch(error) { await pool.end(); throw error; }
}
