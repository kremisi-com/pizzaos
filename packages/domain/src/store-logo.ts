/** Uploads a private image; activation uses the revisioned store configuration. */
export interface StoreLogoApi {
  uploadLogo(storeId: string, image: File): Promise<{ id: string }>;
}

/** Alignment within the available space on either axis; .5 is centered. Zoom is relative to cover. */
export interface StoreLogoCrop { x: number; y: number; zoom: number; }
export const DEFAULT_STORE_LOGO_CROP: Readonly<StoreLogoCrop> = { x: .5, y: .5, zoom: 1 };
export const STORE_LOGO_FRAME_RATIO = 184 / 63;
export const STORE_LOGO_MIN_ZOOM = .25;
export const STORE_LOGO_MAX_ZOOM = 5;

export function isStoreLogoCrop(value: unknown): value is StoreLogoCrop {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const crop = value as Record<string, unknown>;
  return Object.keys(crop).length === 3 && ["x", "y", "zoom"].every(key => Object.hasOwn(crop, key) && typeof crop[key] === "number" && Number.isFinite(crop[key]))
    && typeof crop.x === "number" && crop.x >= 0 && crop.x <= 1
    && typeof crop.y === "number" && crop.y >= 0 && crop.y <= 1
    && typeof crop.zoom === "number" && crop.zoom >= STORE_LOGO_MIN_ZOOM && crop.zoom <= STORE_LOGO_MAX_ZOOM;
}

export const STORE_LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const STORE_LOGO_MAX_PIXELS = 16_000_000;
export const STORE_LOGO_MAX_DIMENSION = 512;
export const STORE_LOGO_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export function storeLogoImagePath(storeId: string, imageId: string): string {
  return `/api/pilot/v1/pilot/stores/${encodeURIComponent(storeId)}/logo-images/${encodeURIComponent(imageId)}`;
}
