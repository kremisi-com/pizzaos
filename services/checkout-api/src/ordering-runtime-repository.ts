import type { Pool } from "pg";
import { createEntityOrderingRepository } from "./entity-ordering-repository";
import type { DurableAdmission } from "./jobs/contract";
import { createRuntimeJobHooks } from "./jobs/admission";
import { withOrderPush } from "./order-push";
import { projectRealtimeChanges } from "./realtime/repository";
import { createReviewRequestOrderHook } from "./customer-engagement/review-requests";
import { createCustomerEngagementAdmission } from "./customer-engagement/admission";
import { createCustomerOfMonthOrderingHooks } from "./customer-engagement/customer-of-month-ordering";
import { revokeDeliveryTracking } from "./delivery/tracking-repository";
import { synchronizeRestaurantStore } from "./restaurant-onboarding/ordering";
import { loadRestaurantOrderAccess } from "./restaurant-order-access";
import { revokeDotConnectionsForRemovedAccess } from "./mcp/dot-connections";
import { captureAnalyticsChanges } from "./analytics-warehouse/capture";
import { recordAnalyticsPriceConfirmation } from "./analytics-warehouse/price-proposals";
import { assertNewCheckoutContacts } from "./phone-verification/ordering";

/** Common authoritative composition for HTTP, durable steps, and explicit maintenance writers. */
export function createOrderingRuntimeRepository(pool: Pool, admission: DurableAdmission, superadminEmails: readonly string[] = [], captureAnalytics = false, demoStores?: ReadonlySet<string>, liveProduction = false) {
  const jobs = createRuntimeJobHooks({ admission });
  const reviewRequests = createReviewRequestOrderHook({ admit: createCustomerEngagementAdmission() });
  const monthlyAwards = createCustomerOfMonthOrderingHooks();
  return withOrderPush(createEntityOrderingRepository(pool, { async enrichContext(connection, state, context, write) {
    await loadRestaurantOrderAccess(connection, state, context, write, demoStores, liveProduction);
    await monthlyAwards.enrichContext(connection, state, context, write);
  }, async beforeCommit(connection, context) {
    await assertNewCheckoutContacts(connection, context);
    await synchronizeRestaurantStore(connection, context);
    // Admission may wait on the provider: acquire common revision/grant rows only afterwards.
    await jobs.beforeCommit(connection, context);
    await reviewRequests(connection, context);
    await revokeDeliveryTracking(connection, context);
    await revokeDotConnectionsForRemovedAccess(connection, context, superadminEmails);
    await projectRealtimeChanges(connection, context);
    await monthlyAwards.beforeCommit(connection, context);
    await recordAnalyticsPriceConfirmation(connection, context.after.__context?.selection);
    if (captureAnalytics) await captureAnalyticsChanges(connection, context);
  } }));
}
