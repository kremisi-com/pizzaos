import { registerOrderPushRoutes } from "./order-push/http";
import { registerStorePromotionRoutes } from "./store-promotions/http";
import Stripe from "stripe";
import { buildOrderingApp } from "./http-app";
import { registerPilotExtensionRoutes } from "./pilot-extensions";
import { registerDeliveryTrackingRoutes } from "./delivery/tracking-http";
import { registerDeliveryTipRoutes } from "./delivery-tips/http";
import { createConnectTipWebhook } from "./delivery-tips/stripe";
import { registerStoreStripeRoutes } from "./store-stripe/http";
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
import { registerCustomerProfileRoutes } from "./customer-profile";
import { registerCustomerEngagementRoutes } from "./customer-engagement";
import { registerCustomerMembershipRoutes, reconcileCustomerMembershipWebhook } from "./customer-memberships";

/** HTTP composition; durable steps use execution-runtime without importing this module. */
export async function createOrderingRuntime(env:Record<string,string | undefined> = process.env, diagnostics?:Diagnostics) {
  const context=await createExecutionRuntime(env,diagnostics);
  const {pool,config,reporting,stripe,storeImages,operational,service,groups,auth}=context;
  try {
    registerRuntimeJobExecutor(context);
    const handleStripeEvent = createTargetedStripeWebhook({ pool, service, groups, repository: operational.repository, environment: config.environment });
    const app = buildOrderingApp({ service, ...auth, customerContacts: createPostgresCustomerContacts(pool), beforeIndividualCart: createIndividualCartGuard(groups), diagnostics: reporting, menuImages: storeImages,
      orderingSites: config.orderingDomain ? { domain: config.orderingDomain, origins: config.origins, repository: operational.repository } : undefined,
      deliveryAddressAutocomplete: config.googleMapsApiKey ? createGoogleAddressAutocomplete(config.googleMapsApiKey) : undefined,
      deliveryAddressLocation: config.googleMapsApiKey ? createGoogleDeliveryAddressLocation(config.googleMapsApiKey) : undefined,
      connectWebhook: context.tipConfig.webhookSecret
        ? createConnectTipWebhook(stripe, context.tipConfig.webhookSecret, config.environment === "production", context.tips, {
          accountUpdated: context.storeStripe.accountUpdated, orderEvent: handleStripeEvent
        }) : undefined,
      async webhook(body, signature) {
        let event: Stripe.Event;
        try { event = stripe.webhooks.constructEvent(body, signature, config.stripeWebhookSecret); }
        catch (error) {
          if (error !== null && typeof error === "object" && "type" in error && error.type === "StripeSignatureVerificationError") throw new OrderingError("invalid_input", "Firma webhook non valida.");
          throw error;
        }
        if (event.livemode !== (config.environment === "production")) throw new OrderingError("invalid_input", "Evento di un ambiente diverso.");
        if (event.account) return;
        await reconcileCustomerMembershipWebhook(context.memberships, event);
        await handleStripeEvent(event);
      }
    });
    registerOrderPushRoutes(app, { push: context.push, authenticate: auth.authenticate, sessionId: auth.sessionId });
    registerCustomerProfileRoutes(app, { profiles: context.profiles, authenticate: auth.authenticate });
    registerCustomerEngagementRoutes(app, { engagement: context.engagement, authenticate: auth.authenticate });
    registerCustomerMembershipRoutes(app, { memberships: context.memberships, authenticate: auth.authenticate });
    registerImageGenerationRoutes(app, { generation: context.imageGeneration, authenticate: auth.authenticate });
    registerPilotExtensionRoutes(app, { analytics: operational.analytics, delivery: operational.delivery, authenticate: auth.authenticate });
    registerDeliveryTrackingRoutes(app, { pool, authenticate: auth.authenticate });
    registerDeliveryTipRoutes(app, { tips: context.tips, authenticate: auth.authenticate });
    registerStoreStripeRoutes(app, { service: context.storeStripe, authenticate: auth.authenticate, origins: config.origins });
    registerPromotionRoutes(app, { promotions: operational.promotions, authenticate: auth.authenticate });
    registerStorePromotionRoutes(app, { offers: operational.offers, authenticate: auth.authenticate, images: storeImages, generation: context.imageGeneration });
    registerGroupOrderingRoutes(app, { groups, authenticate: auth.authenticate });
    registerOperationalEmailRoutes(app, { emails: operational.emails, authenticate: auth.authenticate });
    if (config.realtime) registerRealtimeRoutes(app, { pool, repository: operational.repository, ...config.realtime, superadminEmails: config.superadminEmails, authenticate: auth.authenticate, origins: config.origins, orderingDomain: config.orderingDomain });
    app.addHook("onClose", context.close);
    await app.ready();
    return { app, diagnostics: reporting,
      async close() { try { await app.close(); } finally { await reporting.flush(); } } };
  } catch (error) { await context.close(); throw error; }
}
