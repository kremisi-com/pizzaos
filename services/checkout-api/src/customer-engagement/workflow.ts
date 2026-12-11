import { sleep } from "workflow";
import { customerEngagementExecutor } from "./runtime";

/** Durable scheduler: only resource IDs and schedule time enter the Workflow log. */
export async function customerEngagementWorkflow(storeId: string, campaignId: string, at: string): Promise<void> {
  "use workflow";
  await sleep(new Date(at));
  // Admission precedes the transaction commit; let the authoritative row become visible.
  await sleep("1s");
  if (campaignId.startsWith("@inactivity-wake:")) {
    for (let attempt = 0; attempt < 12; attempt++) {
      if (await executeInactivityWake(storeId, campaignId)) return;
      await sleep("5s");
    }
    return;
  }
  if (campaignId === "@inactivity") {
    for (;;) { const next = await executeInactivity(storeId); await sleep(new Date(next)); }
  }
  if (campaignId.startsWith("@customer-of-month:")) {
    const generation = Number(campaignId.slice("@customer-of-month:".length));
    for (;;) {
      const next = await executeCustomerOfMonth(storeId, generation);
      if (!next) return;
      await sleep(new Date(next));
    }
  }
  if (campaignId.startsWith("@review:")) {
    for (;;) {
      const next = await executeReview(storeId, campaignId);
      if (!next) return;
      await sleep(new Date(next));
    }
  }
  if (campaignId === "@birthdays") {
    for (;;) { const next = await executeBirthday(storeId); await sleep(new Date(next)); }
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    if (await execute(storeId, campaignId)) return;
    await sleep("5s");
  }
}
async function executeCustomerOfMonth(storeId: string, generation: number): Promise<string | null> {
  "use step";
  const service = await customerEngagementExecutor();
  await service.runCustomerOfMonth(storeId);
  return service.nextCustomerOfMonthRun(storeId, generation);
}
async function executeReview(storeId: string, requestId: string): Promise<string | null> {
  "use step";
  const service = await customerEngagementExecutor();
  return service.runReviewRequest(storeId, requestId);
}
async function executeInactivity(storeId: string): Promise<string> {
  "use step";
  const service = await customerEngagementExecutor();
  await service.runInactivity(storeId);
  return service.nextInactivityRun(storeId);
}
async function executeInactivityWake(storeId: string, wakeId: string): Promise<boolean> {
  "use step";
  return (await customerEngagementExecutor()).wakeInactivity(storeId, wakeId);
}
async function executeBirthday(storeId: string): Promise<string> {
  "use step";
  const service = await customerEngagementExecutor();
  await service.runBirthdays(storeId);
  return service.nextBirthdayRun(storeId);
}
async function execute(storeId: string, campaignId: string): Promise<boolean> {
  "use step";
  const service = await customerEngagementExecutor();
  if (campaignId === "@birthdays") { await service.runBirthdays(storeId); return true; }
  try { await service.dispatch(storeId, campaignId); return true; }
  catch (error) { if (error && typeof error === "object" && "code" in error && error.code === "not_found") return false; throw error; }
}
