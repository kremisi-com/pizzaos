import type { ImageGenerationService } from "./contract";

let registered: ImageGenerationService | undefined;
let initializing: Promise<ImageGenerationService> | undefined;

export function registerImageGenerationExecutor(service: ImageGenerationService): void { registered = service; }
export async function imageGenerationExecutor(): Promise<ImageGenerationService> {
  if (registered) return registered;
  initializing ??= import("../execution-runtime").then(async ({ createExecutionRuntime }) => {
    const context = await createExecutionRuntime();
    return context.imageGeneration;
  });
  try { registered = await initializing; return registered; }
  catch { initializing = undefined; throw new Error("Esecutore immagini non disponibile."); }
}
