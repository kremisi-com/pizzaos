import type { IndividualLine, IndividualStore } from "./individual-ordering";
import type { MenuImageGenerationApi } from "./menu-image-generation";

/** Values are cents for price/fixed and basis points for percent. Extras are excluded. */
export interface StorePromotionOffer { kind: "price" | "percent" | "fixed"; value: number; }
export interface StorePromotionContent {
  title: string; caption: string; description: string; productId: string;
  imageId: string | null; imagePosition: { x: number; y: number };
  offer: StorePromotionOffer; startsAt: string | null; endsAt: string | null; inHome: boolean;
  audience?: "public" | "monthly-award";
}
export interface StorePromotion {
  id: string; storeId: string; revision: number; draft: StorePromotionContent;
  published: StorePromotionContent | null; suspended: boolean; createdAt: string;
}
export interface PublicStorePromotion extends StorePromotionContent { id: string; storeId: string; revision: number; }
export interface StorePromotionCollection { items: StorePromotion[]; homeOrder: string[]; }
export type StorePromotionChanges = { [K in keyof StorePromotionContent]?: { expected: StorePromotionContent[K]; value: StorePromotionContent[K] } };
export interface StorePromotionMutation { changes: StorePromotionChanges; }
export interface StorePromotionContext {
  promotion: PublicStorePromotion; catalog: IndividualStore; catalogRevision: string;
  recoveredActivation?: StorePromotionActivation;
  recoveredGroupId?: string;
}
export interface StorePromotionActivation {
  id: string; promotion: PublicStorePromotion; line: IndividualLine;
}
/** Administrative writes preserve omitted fields; nullable values explicitly clear them.
 * Publication/suspension require the revision read by the editor. Create is request-idempotent.
 * An uncertain write is reconciled by reading before retrying with unchanged expectations.
 */
export interface StorePromotionsAdminApi {
  list(storeId: string): Promise<StorePromotionCollection>;
  create(storeId: string, input: { requestId: string; duplicateId?: string }): Promise<StorePromotion>;
  save(storeId: string, id: string, input: StorePromotionMutation): Promise<StorePromotion>;
  publish(storeId: string, id: string, input: { revision: number }): Promise<StorePromotion>;
  suspend(storeId: string, id: string, input: { revision: number }): Promise<StorePromotion>;
  reorder(storeId: string, input: { expected: string[]; value: string[] }): Promise<StorePromotionCollection>;
  uploadImage(storeId: string, file: File): Promise<{ imageId: string }>;
  /** Reuses the menu generation lifecycle; draftId is the promotion id, productId its selected product. */
  imageGeneration?: MenuImageGenerationApi;
}
/** Public context contains only the catalog projection necessary to configure this offer.
 * Activation confirms a single unit, persists terms until order submission, and is request-idempotent.
 * Availability is checked at checkout; activation does not reserve stock. Repeated purchases require
 * distinct activations. A line with activationId can be reconfigured within the original allowed choices.
 */
export interface StorePromotionsClientApi {
  awards?(storeId: string): Promise<import("./marketing-automations").CustomerOfMonthOffer[]>;
  list(storeId: string): Promise<PublicStorePromotion[]>;
  /** One-shot clock boundary refresh; future promotion content is never exposed. */
  schedule?(storeId: string): Promise<{ items: PublicStorePromotion[]; nextChangeAt: string | null; serverNow?: string }>;
  context(storeId: string, id: string): Promise<StorePromotionContext>;
  activationContext(storeId: string, activationId: string): Promise<StorePromotionContext>;
  activate(storeId: string, id: string, input: { requestId: string; expectedRevision: number; expectedCatalogRevision: string; line: IndividualLine; groupId?: string }): Promise<StorePromotionActivation>;
}

export function storePromotionImagePath(storeId: string, imageId: string) {
  return `/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/offer-images/${encodeURIComponent(imageId)}`;
}
