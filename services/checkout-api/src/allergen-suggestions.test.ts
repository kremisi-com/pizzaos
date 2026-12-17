// @vitest-environment node
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { createAllergenSuggestions, parseSuggestions } from "./allergen-suggestions";

it("invia solo nomi indicizzati e registra il consumo anche con una proposta incerta", async () => {
  const pool = new Pool();
  const query = vi.spyOn(pool, "query").mockImplementation(() => Promise.resolve());
  const transport = vi.fn<typeof fetch>(async () => Response.json({
    status: "completed", usage: { input_tokens: 41, output_tokens: 12, total_tokens: 53 },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ results: [
      { index: 0, name: "Mix", uncertain: true, contains: [], mayContain: [] }
    ] }) }] }]
  }));
  const generate = createAllergenSuggestions(pool, "test", transport);
  expect(await generate("sede", ["Mix"])).toEqual([null]);
  expect(JSON.parse(String(transport.mock.calls[0][1]?.body))).toMatchObject({
    store: false, input: JSON.stringify([{ index: 0, name: "Mix" }])
  });
  expect(query).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining("UPDATE"), [expect.any(String), 41, 12, 53]);
  transport.mockRejectedValueOnce(new Error("provider"));
  expect(await generate("sede", ["Mix"])).toBeUndefined();
  await pool.end();
});

it("scarta dati ambigui, duplicati o associati al nome sbagliato", () => {
  const valid = { index: 0, name: "Mozzarella", uncertain: false, contains: ["Latte"], mayContain: [] };
  const parse = (...results: unknown[]) => parseSuggestions(JSON.stringify({ results }), ["Mozzarella", "Salsa"]);
  expect(parse(valid)).toEqual([{ contains: ["Latte"], mayContain: [] }, null]);
  expect(parse(valid, valid)).toEqual([null, null]);
  for (const patch of [{ name: "Salsa" }, { uncertain: true }, { contains: [] }, { contains: ["Altro"] },
    { mayContain: ["Latte"] }, { index: 1 }, { contains: ["Latte", "Latte"] }]) {
    expect(parse({ ...valid, ...patch })).toEqual([null, null]);
  }
});
