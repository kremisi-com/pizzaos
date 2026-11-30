/** Uploads a private image; activation uses the revisioned store configuration. */
export interface StoreLogoApi {
  uploadLogo(storeId: string, image: File): Promise<{ id: string }>;
}

export const STORE_LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const STORE_LOGO_MAX_PIXELS = 16_000_000;
export const STORE_LOGO_MAX_DIMENSION = 512;
export const STORE_LOGO_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export function storeLogoImagePath(storeId: string, imageId: string): string {
  return `/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/logo-images/${encodeURIComponent(imageId)}`;
}
