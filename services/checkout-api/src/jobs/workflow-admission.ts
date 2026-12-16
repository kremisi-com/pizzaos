import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import type { DurableAdmission } from "./contract";

/** Public WorkflowMetadata form avoids importing the workflow execution graph into HTTP composition. */
export async function scheduleDemandExpiry(time:string) {
  try {
    await start({workflowId:"workflow//./src/jobs/workflows//demandExpiryWorkflow"},[time],
      {experimental_hook:{token:"demand-expiry:"+time}});
  }catch(error){if(!(error instanceof HookConflictError && error.conflictingRunId))throw error;}
}
const dispatcher = { workflowId: "workflow//./src/jobs/workflows//transactionDispatchWorkflow" };

/** Inputs are opaque IDs only; all job bodies remain in PostgreSQL. */
export function createWorkflowAdmission(): DurableAdmission {
  return {
    async admit(attemptId, visibilityDeadline) {
      try {
        const run = await start(dispatcher, [attemptId, visibilityDeadline], { experimental_hook: { token: `runtime-dispatch:${attemptId}` } });
        return { runId: run.runId };
      } catch (error) {
        if (error instanceof HookConflictError && error.conflictingRunId) return { runId: error.conflictingRunId };
        throw error;
      }
    }
  };
}
