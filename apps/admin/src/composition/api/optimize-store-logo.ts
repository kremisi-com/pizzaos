import { STORE_LOGO_IMAGE_TYPES, STORE_LOGO_MAX_BYTES, STORE_LOGO_MAX_DIMENSION, STORE_LOGO_MAX_PIXELS } from "@pizzaos/domain";

/** Reject animated containers before canvas would flatten them into a still image. */
function validContainer(bytes: ArrayBuffer, type: string): boolean {
  const view = new DataView(bytes);
  const tag = (offset: number) => offset + 4 <= view.byteLength ? String.fromCharCode(...new Uint8Array(bytes, offset, 4)) : "";
  if (type === "image/jpeg") return view.byteLength >= 3 && view.getUint16(0) === 0xffd8 && view.getUint8(2) === 0xff;
  const png = type === "image/png";
  if (png ? view.byteLength < 8 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a
    : view.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WEBP") return false;
  for (let offset = png ? 8 : 12; offset + 8 <= view.byteLength;) {
    const length = view.getUint32(png ? offset : offset + 4, !png);
    const kind = tag(png ? offset + 4 : offset);
    if (kind === "acTL" || kind === "ANIM" || kind === "ANMF") return false;
    offset += png ? length + 12 : length + 8 + length % 2;
  }
  return true;
}

export async function optimizeStoreLogo(file: File, maxDimension = STORE_LOGO_MAX_DIMENSION, label = "logo"): Promise<File> {
  const invalid = `Scegli un’immagine ${label} PNG, JPEG o WebP valida, fino a 5 MB.`;
  if (!STORE_LOGO_IMAGE_TYPES.some(type => type === file.type) || !file.size || file.size > STORE_LOGO_MAX_BYTES) throw new Error(invalid);
  if (!validContainer(await file.arrayBuffer(), file.type)) throw new Error(invalid);
  let image: ImageBitmap;
  try { image = await createImageBitmap(file); } catch { throw new Error(invalid); }
  try {
    if (!image.width || !image.height || image.width * image.height > STORE_LOGO_MAX_PIXELS) throw new Error(invalid);
    const scale = Math.min(1, maxDimension / image.width, maxDimension / image.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error(`Impossibile preparare l’immagine ${label}. Riprova.`);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", .8));
    if (!blob || blob.size > STORE_LOGO_MAX_BYTES) throw new Error(`Impossibile preparare l’immagine ${label}. Riprova.`);
    return new File([blob], blob.type === "image/webp" ? "logo.webp" : "logo.png", { type: blob.type });
  } finally { image.close(); }
}
