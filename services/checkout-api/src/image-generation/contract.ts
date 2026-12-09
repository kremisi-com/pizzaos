import type { Pool } from "pg";
import type { IndividualActor, MenuImageGeneration, StartMenuImageGeneration } from "@pizzaos/domain";
import type { MenuImage, MenuImages } from "../menu-images";
import type { AiUsageMeter } from "../ai-usage";

export interface ImageGenerationContext {
  title: string; description: string; ingredients: string[]; details: string[];
  palette: { primary: string; secondary: string };
}
export interface ImageGenerationProvider {
  readonly available?: boolean;
  generate(input: { prompt: string; source?: MenuImage; meter?: AiUsageMeter }): Promise<MenuImage>;
}
export interface ImageGenerationOptions {
  pool: Pool;
  authorize(actor: IndividualActor | null, storeId: string): Promise<void>;
  loadContext(actor: IndividualActor | null, storeId: string, draftId: string, productId: string): Promise<ImageGenerationContext>;
  images: MenuImages;
  provider: ImageGenerationProvider;
  admit(id: string): Promise<void>;
  now?: () => Date;
}
export interface ImageGenerationService {
  start(actor: IndividualActor | null, storeId: string, input: StartMenuImageGeneration): Promise<MenuImageGeneration>;
  get(actor: IndividualActor | null, storeId: string, id: string): Promise<MenuImageGeneration>;
  latest(actor: IndividualActor | null, storeId: string, draftId: string, productId: string): Promise<MenuImageGeneration | null>;
  run(id: string): Promise<void>;
}
