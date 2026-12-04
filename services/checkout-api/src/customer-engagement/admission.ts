import { randomUUID } from "node:crypto";
import { start } from "workflow/api";

const workflow = { workflowId: "workflow//./src/customer-engagement/workflow//customerEngagementWorkflow" };
export function createCustomerEngagementAdmission(): (storeId: string, campaignId: string, at: string) => Promise<void> {
  return async (storeId, campaignId, at) => { await start(workflow, [storeId, campaignId, at], { experimental_hook: { token: `customer-marketing:${randomUUID()}` } }); };
}
