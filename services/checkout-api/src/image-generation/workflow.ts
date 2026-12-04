import { sleep } from "workflow";
import { ImageGenerationNotVisibleError } from "./index";
import { imageGenerationExecutor } from "./runtime";

/** Only an opaque ID is recorded in Workflow; bytes, prompt and credentials stay outside its event log. */
export async function imageGenerationWorkflow(id: string): Promise<void> {
  "use workflow";
  for (let attempt = 0; attempt < 12; attempt++) {
    if (await executeGeneration(id)) return;
    await sleep("1s");
  }
}

async function executeGeneration(id: string): Promise<boolean> {
  "use step";
  try { await (await imageGenerationExecutor()).run(id); return true; }
  catch (error) { if (error instanceof ImageGenerationNotVisibleError) return false; throw error; }
}
