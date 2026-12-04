export type MenuImageGenerationStatus = "queued" | "running" | "succeeded" | "failed" | "uncertain";

/** A stable request ID is reused after a lost response; a deliberate regeneration uses a new ID. */
export interface StartMenuImageGeneration {
  requestId: string;
  draftId: string;
  productId: string;
  sourceImageId?: string;
  instructions?: string;
}

export interface MenuImageGeneration {
  id: string;
  draftId: string;
  productId: string;
  status: MenuImageGenerationStatus;
  createdAt: string;
  imageId?: string;
  sourceImageId?: string;
  message?: string;
}

export interface MenuImageGenerationApi {
  start(storeId: string, input: StartMenuImageGeneration): Promise<MenuImageGeneration>;
  get(storeId: string, requestId: string): Promise<MenuImageGeneration>;
  latest(storeId: string, draftId: string, productId: string): Promise<MenuImageGeneration | null>;
}
