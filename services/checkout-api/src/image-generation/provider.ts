import sharp from "sharp";
import { MENU_IMAGE_BODY_LIMIT, validMenuImage, type MenuImage } from "../menu-images";
import type { ImageGenerationProvider } from "./contract";
import type { AiTokenUsage } from "../ai-usage";

function readUsage(response: object): AiTokenUsage | undefined {
  if (!("usage" in response) || !response.usage || typeof response.usage !== "object") return;
  const usage = response.usage as Record<string, unknown>;
  const { input_tokens: input, output_tokens: output, total_tokens: total } = usage;
  if (typeof input === "number" && typeof output === "number" && typeof total === "number"
    && [input, output, total].every(value => Number.isSafeInteger(value) && value >= 0) && total === input + output) {
    return { input, output, total };
  }
}

/** Messages are deliberately safe for operators; provider bodies and credentials never escape. */
export class ImageGenerationProviderError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message); this.name = "ImageGenerationProviderError"; }
}

export function createOpenAIImageProvider(apiKey: string | undefined, transport: typeof fetch = fetch): ImageGenerationProvider & { available: boolean } {
  return {
    available: Boolean(apiKey?.trim()),
    async generate({ prompt, source, meter }): Promise<MenuImage> {
      if (!apiKey?.trim()) throw new ImageGenerationProviderError("Generazione immagini non configurata. Contatta l’amministratore.");
      const settings = { model: "gpt-image-2.6-flare", quality: "low", size: "1024x1024", n: 1, output_format: "webp" };
      let body: string | FormData;
      const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}` };
      if (source) {
        if (!await validMenuImage(source)) throw new ImageGenerationProviderError("La foto di riferimento non è valida.");
        const form = new FormData();
        for (const [key, value] of Object.entries(settings)) form.append(key, String(value));
        form.append("prompt", prompt);
        form.append("image", new Blob([new Uint8Array(source.bytes)], { type: source.type }), `reference.${source.type.split("/")[1]}`);
        body = form;
      } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({ ...settings, prompt });
      }
      let response: Response;
      await meter?.beforeSend(settings.model);
      try {
        response = await transport(`https://api.openai.com/v1/images/${source ? "edits" : "generations"}`, {
          method: "POST", headers, body, signal: AbortSignal.timeout(180_000), redirect: "error"
        });
      } catch {
        throw new ImageGenerationProviderError("Esito della generazione non verificabile. La richiesta potrebbe essere già stata elaborata; non è stata ritentata.", true);
      }
      if (!response.ok) {
        await response.body?.cancel();
        if ([401, 403].includes(response.status)) throw new ImageGenerationProviderError("Generazione immagini non autorizzata. Verifica configurazione e accesso API.");
        if (response.status === 429) throw new ImageGenerationProviderError("Generazione non disponibile: verifica i crediti e i limiti API prima di riprovare.");
        if (response.status >= 500) throw new ImageGenerationProviderError("Esito del provider non verificabile. Controlla prima di avviare un’altra generazione.", true);
        throw new ImageGenerationProviderError("Il provider non ha accettato la generazione. Verifica foto e indicazioni.");
      }
      try {
        // Bound the successful body before decoding base64; URL downloads are never accepted.
        const reader = response.body?.getReader();
        if (!reader) throw new Error("Missing image body");
        const chunks: Uint8Array[] = [];
        let length = 0;
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          length += next.value.byteLength;
          if (length > 24 * 1024 * 1024) { await reader.cancel(); throw new Error("Oversized image body"); }
          chunks.push(next.value);
        }
        const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (value && typeof value === "object") {
          const usage = readUsage(value);
          if (usage) await meter?.received(usage);
        }
        if (!value || typeof value !== "object" || !("data" in value) || !Array.isArray(value.data)) throw new Error("Invalid image response");
        const first: unknown = value.data[0];
        if (!first || typeof first !== "object" || !("b64_json" in first) || typeof first.b64_json !== "string"
          || !/^[a-z\d+/]+={0,2}$/i.test(first.b64_json)) throw new Error("Missing encoded image");
        const original = Buffer.from(first.b64_json, "base64");
        const decoder = sharp(original, { limitInputPixels: 16_000_000, failOn: "error" });
        const info = await decoder.metadata();
        if ((info.pages ?? 1) !== 1) throw new Error("Animated image rejected");
        let bytes = await decoder.rotate().resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
        if (bytes.length > MENU_IMAGE_BODY_LIMIT) bytes = await sharp(bytes).webp({ quality: 65 }).toBuffer();
        const image = { type: "image/webp", bytes };
        if (!await validMenuImage(image)) throw new Error("Invalid image output");
        return image;
      } catch {
        throw new ImageGenerationProviderError("Il risultato non è recuperabile in un formato valido. La generazione non è stata ritentata.", true);
      }
    }
  };
}
