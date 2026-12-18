import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { meterAiRequest } from "./ai-usage";

const response = z.object({
  status: z.string(),
  output: z.array(z.object({ type: z.string(), content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional() })),
  usage: z.object({ input_tokens: z.number().int(), output_tokens: z.number().int(), total_tokens: z.number().int() }).nullish()
});

export function inventorySuggestions<T>(pool: Pool, key: string | undefined, transport: typeof fetch, config: {
  name: string;
  schema: object;
  instructions: string;
  parse: (text: string, names: string[]) => T[];
}) {
  const active = new Set<string>();
  const model = "gpt-4.1-mini";
  return async (storeId: string, names: string[]) => {
    if (!key || active.has(storeId)) return;
    active.add(storeId);
    try {
      const meter = meterAiRequest(pool, { id: randomUUID(), storeId, action: "inventory-" + config.name, provider: "openai" }, () => new Date());
      await meter.beforeSend(model);
      const result = await transport("https://api.openai.com/v1/responses", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model, store: false, max_output_tokens: 4000,
          instructions: config.instructions,
          input: JSON.stringify(names.map((name, index) => ({ index, name }))),
          text: { format: { type: "json_schema", name: config.name, strict: true, schema: config.schema } }
        })
      });
      if (!result.ok) { await result.body?.cancel(); return; }
      const { usage, status, output } = response.parse(await result.json());
      if (usage) await meter.received({ input: usage.input_tokens, output: usage.output_tokens, total: usage.total_tokens });
      const parts = output.flatMap(item => item.type === "message" ? item.content ?? [] : []);
      if (status !== "completed" || parts.length !== 1 || parts[0].type !== "output_text" || !parts[0].text) return;
      return config.parse(parts[0].text, names);
    } catch {
      return undefined;
    } finally { active.delete(storeId); }
  };
}
