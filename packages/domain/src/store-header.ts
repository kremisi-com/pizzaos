/** Upload does not activate the image: save headerImageId with the store revision. */
export interface StoreHeaderApi {
  uploadHeader(storeId: string, image: File): Promise<{ id: string }>;
}
export const STORE_HEADER_MAX_DIMENSION = 1920;
export const DEFAULT_STORE_HEADER_URL = "https://images.unsplash.com/photo-1513104890138-7c749659a591?q=80&w=2070&auto=format&fit=crop";
export function storeHeaderImagePath(storeId: string, imageId: string): string {
  return `/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/header-images/${encodeURIComponent(imageId)}`;
}
