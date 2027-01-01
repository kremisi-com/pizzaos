import type { IndividualLine, IndividualStore } from "./individual-ordering";
import type { MenuImageGenerationApi } from "./menu-image-generation";

/** Values are cents for price/fixed and basis points for percent. Extras are excluded. */
export interface StorePromotionOffer { kind: "price" | "percent" | "fixed"; value: number; }
interface PromotionPresentation {
  title: string; caption: string; description: string;
  imageId: string | null; imagePosition: { x: number; y: number };
  startsAt: string | null; endsAt: string | null; inHome: boolean;
  audience?: "public" | "monthly-award";
}
interface ProductPromotionContent extends PromotionPresentation {
  kind?: never;
  categoryId?: never;
  productId: string;
  offer: StorePromotionOffer;
}
interface CategoryPromotionContent extends PromotionPresentation {
  kind: "category";
  categoryId: string | null;
  productId: "";
  offer: null;
}
export type StorePromotionContent = ProductPromotionContent | CategoryPromotionContent;
export type StorePromotionCreation = { requestId: string; duplicateId?: string; kind?: "category" };
export type StorePromotionDestination = { kind: "offer" } | { kind: "category"; categoryId: string };
export interface StorePromotion {
  id: string; storeId: string; revision: number; draft: StorePromotionContent;
  published: StorePromotionContent | null; suspended: boolean; createdAt: string;
}
interface PublicPromotionIdentity { id: string; storeId: string; revision: number; }
export type PurchasableStorePromotion = ProductPromotionContent & PublicPromotionIdentity;
export type PublicStorePromotion = PurchasableStorePromotion | (CategoryPromotionContent & PublicPromotionIdentity & { categoryId: string });
export interface StorePromotionCollection { items: StorePromotion[]; homeOrder: string[]; }
export type StorePromotionChanges = { [K in keyof StorePromotionContent]?: { expected: Exclude<StorePromotionContent[K], undefined>; value: Exclude<StorePromotionContent[K], undefined> } };
export interface StorePromotionMutation { changes: StorePromotionChanges; }
export interface StorePromotionContext {
  promotion: PurchasableStorePromotion; catalog: IndividualStore; catalogRevision: string;
  recoveredActivation?: StorePromotionActivation;
  recoveredGroupId?: string;
}
export interface StorePromotionActivation {
  id: string; promotion: PurchasableStorePromotion; line: IndividualLine;
}
/** Administrative writes preserve omitted fields; nullable values explicitly clear them.
 * Publication/suspension require the revision read by the editor. Create is request-idempotent.
 * An uncertain write is reconciled by reading before retrying with unchanged expectations.
 */
export interface StorePromotionsAdminApi {
  list(storeId: string): Promise<StorePromotionCollection>;
  create(storeId: string, input: StorePromotionCreation): Promise<StorePromotion>;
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
export type StorePromotionActivationInput = { requestId: string; expectedRevision: number; expectedCatalogRevision: string; line: IndividualLine; groupId?: string };

export interface StorePromotionsClientApi {
  awards?(storeId: string): Promise<import("./marketing-automations").CustomerOfMonthOffer[]>;
  list(storeId: string): Promise<PublicStorePromotion[]>;
  /** One-shot clock boundary refresh; future promotion content is never exposed. */
  schedule?(storeId: string): Promise<{ items: PublicStorePromotion[]; nextChangeAt: string | null; serverNow?: string }>;
  destination?(storeId: string, id: string): Promise<StorePromotionDestination>;
  context(storeId: string, id: string): Promise<StorePromotionContext>;
  activationContext(storeId: string, activationId: string): Promise<StorePromotionContext>;
  activate(storeId: string, id: string, input: StorePromotionActivationInput): Promise<StorePromotionActivation>;
}

export function storePromotionLinkPath(storeId: string, promotionId: string) {
  return `/ordina/promozioni/${encodeURIComponent(promotionId)}?sede=${encodeURIComponent(storeId)}&campagna=1`;
}

export function storePromotionImagePath(storeId: string, imageId: string) {
  return `/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/offer-images/${encodeURIComponent(imageId)}`;
}
