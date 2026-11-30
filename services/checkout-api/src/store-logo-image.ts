import sharp from "sharp";
import { STORE_LOGO_IMAGE_TYPES, STORE_LOGO_MAX_BYTES, STORE_LOGO_MAX_DIMENSION, STORE_LOGO_MAX_PIXELS } from "@pizzaos/domain";
import type { MenuImage } from "./menu-images";

function animatedPng(bytes: Buffer): boolean {
  for (let offset = 8; offset + 8 <= bytes.length; offset += bytes.readUInt32BE(offset) + 12) {
    if (bytes.toString("ascii", offset + 4, offset + 8) === "acTL") return true;
  }
  return false;
}

export async function optimizeStoreLogo(image: MenuImage, maxDimension = STORE_LOGO_MAX_DIMENSION): Promise<MenuImage | null> {
  if (!STORE_LOGO_IMAGE_TYPES.some(type => type === image.type) || !image.bytes.length || image.bytes.length > STORE_LOGO_MAX_BYTES
    || (image.type === "image/png" && animatedPng(image.bytes))) return null;
  try {
    const decoder = sharp(image.bytes, { limitInputPixels: STORE_LOGO_MAX_PIXELS, failOn: "error" });
    const info = await decoder.metadata();
    if (!info.width || !info.height || image.type !== `image/${info.format}` || (info.pages ?? 1) !== 1) return null;
    const bytes = await decoder.autoOrient().resize({ width: maxDimension, height: maxDimension, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer();
    return { type: "image/webp", bytes };
  } catch { return null; }
}

/** Referencing an owned product photo cannot bypass the stored-logo size/format invariant. */
export async function validStoredLogo(image: MenuImage, maxDimension = STORE_LOGO_MAX_DIMENSION): Promise<boolean> {
  if (image.type !== "image/webp" || !image.bytes.length || image.bytes.length > STORE_LOGO_MAX_BYTES) return false;
  try {
    const decoder = sharp(image.bytes, { limitInputPixels: maxDimension ** 2, failOn: "error" });
    const info = await decoder.metadata();
    if (info.format !== "webp" || !info.width || !info.height || info.width > maxDimension
      || info.height > maxDimension || (info.pages ?? 1) !== 1) return false;
    await decoder.stats();
    return true;
  } catch { return false; }
}
