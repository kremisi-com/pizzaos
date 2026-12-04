import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createOpenAIImageProvider, ImageGenerationProviderError } from "./provider";
import { validMenuImage } from "../menu-images";

describe("OpenAI image provider", () => {
  it("keeps missing configuration local and never sends it", async () => {
    const transport = vi.fn<typeof fetch>();
    const provider = createOpenAIImageProvider(undefined, transport);
    expect(provider.available).toBe(false);
    await expect(provider.generate({ prompt: "Pizza" })).rejects.toMatchObject({ uncertain: false });
    expect(transport).not.toHaveBeenCalled();
  });

  it("sanitizes an uncertain network failure without retrying", async () => {
    const transport = vi.fn<typeof fetch>().mockRejectedValue(new Error("secret-provider-details"));
    await expect(createOpenAIImageProvider("private-key", transport).generate({ prompt: "Pizza" }))
      .rejects.toMatchObject({ uncertain: true, message: expect.not.stringContaining("secret") });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("requests one fixed image and stores validated WebP bytes", async () => {
    const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: "red" } }).png().toBuffer();
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: bytes.toString("base64") }] })));
    const image = await createOpenAIImageProvider("private-key", transport).generate({ prompt: "Pizza" });
    const [url, options] = transport.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/images/generations");
    expect(JSON.parse(String(options?.body))).toEqual({ model: "gpt-image-2.6-flare", quality: "low", size: "1024x1024", n: 1, output_format: "webp", prompt: "Pizza" });
    expect(image.type).toBe("image/webp");
    expect(await validMenuImage(image)).toBe(true);
  });

  it("sends a validated reference as multipart without a remote image URL", async () => {
    const bytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: "red" } }).png().toBuffer();
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: bytes.toString("base64") }] })));
    await createOpenAIImageProvider("private-key", transport).generate({ prompt: "Pizza", source: { type: "image/png", bytes } });
    expect(transport.mock.calls[0][0]).toBe("https://api.openai.com/v1/images/edits");
    const form = transport.mock.calls[0][1]?.body;
    expect(form).toBeInstanceOf(FormData);
    expect((form as FormData).get("image")).toBeInstanceOf(Blob);
    expect((form as FormData).get("n")).toBe("1");
  });

  it.each([401, 403, 429, 400])("does not expose provider error bodies (%s)", async status => {
    const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response("private-key provider internals", { status }));
    try { await createOpenAIImageProvider("private-key", transport).generate({ prompt: "Pizza" }); }
    catch (error) {
      expect(error).toBeInstanceOf(ImageGenerationProviderError);
      expect(error).toMatchObject({ uncertain: false, message: expect.not.stringContaining("private-key") });
      expect(transport).toHaveBeenCalledTimes(1);
      return;
    }
    throw new Error("Expected rejected generation");
  });
});
