import { randomUUID } from "node:crypto";
import { start } from "workflow/api";

const worker = { workflowId: "workflow//./src/image-generation/workflow//imageGenerationWorkflow" };

/** Each uncommitted admission attempt has its own token; the persisted request ID handles HTTP retries. */
export function createImageGenerationAdmission(): (id: string) => Promise<void> {
  return async id => { await start(worker, [id], { experimental_hook: { token: `menu-image:${id}:${randomUUID()}` } }); };
}
