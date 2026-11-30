import { afterEach, expect, it, vi } from "vitest";
import { optimizeStoreLogo } from "../composition/api/optimize-store-logo";

afterEach(() => vi.unstubAllGlobals());

function png(animated = false) {
  const bytes = new Uint8Array(20);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  bytes.set(new TextEncoder().encode(animated ? "acTL" : "IHDR"), 12);
  const file = new File([bytes], "logo.png", { type: "image/png" });
  Object.defineProperty(file, "arrayBuffer", { value: async () => bytes.buffer });
  return file;
}

it("rifiuta formato estraneo e file oltre 5 MB prima di decodificare o trasferire", async () => {
  const decode = vi.fn(); vi.stubGlobal("createImageBitmap", decode);
  await expect(optimizeStoreLogo(new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }))).rejects.toThrow("5 MB");
  await expect(optimizeStoreLogo(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "logo.png", { type: "image/png" }))).rejects.toThrow("5 MB");
  expect(decode).not.toHaveBeenCalled();
});

it("rifiuta APNG prima che il browser lo appiattisca perdendo l'animazione", async () => {
  const decode = vi.fn(); vi.stubGlobal("createImageBitmap", decode);
  await expect(optimizeStoreLogo(png(true))).rejects.toThrow("5 MB");
  expect(decode).not.toHaveBeenCalled();
});

it("rifiuta immagini oltre il limite pixel e libera il decoder", async () => {
  const close = vi.fn(); vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 5000, height: 5000, close })));
  await expect(optimizeStoreLogo(png())).rejects.toThrow("5 MB");
  expect(close).toHaveBeenCalledOnce();
});
