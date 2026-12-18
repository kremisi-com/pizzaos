// @vitest-environment node
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { createQuantitySuggestions, parseQuantities } from "./quantity-suggestions";

const valid = { index: 0, name: "Mozzarella", uncertain: false, unit: "g", productDose: 100 };

it("scarta dosi incerte o non rappresentabili, unità ignote e risposte ambigue", () => {
  const parse = (...results: unknown[]) => parseQuantities(JSON.stringify({ results }), ["Mozzarella", "Mix"]);
  expect(parse(valid)).toEqual([{ unit: "g", productDose: 100 }, null]);
  expect(parse(valid, valid)).toEqual([null, null]);
  for (const change of [{ uncertain: true }, { name: "Mix" }, { unit: "oz" }, { productDose: -1 }, { productDose: 0 },
    { productDose: 0.0001 }, { productDose: "3" }, { index: 2 }]) expect(parse({ ...valid, ...change })).toEqual([null, null]);
});

it("invia solo nomi e indici, contabilizza il consumo e gestisce provider indisponibile", async () => {
  const pool = new Pool();
  const query = vi.spyOn(pool, "query").mockImplementation(() => Promise.resolve());
  const transport = vi.fn<typeof fetch>(async () => Response.json({
    status: "completed", usage: { input_tokens: 41, output_tokens: 12, total_tokens: 53 },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ results: [valid] }) }] }]
  }));
  const generate = createQuantitySuggestions(pool, "test", transport);
  expect(await generate("sede", ["Mozzarella"])).toEqual([{ unit: "g", productDose: 100 }]);
  expect(JSON.parse(String(transport.mock.calls[0][1]?.body))).toMatchObject({
    store: false, input: JSON.stringify([{ index: 0, name: "Mozzarella" }])
  });
  expect(query).toHaveBeenCalledTimes(2);
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining("UPDATE"), [expect.any(String), 41, 12, 53]);
  transport.mockRejectedValueOnce(new Error("provider"));
  expect(await generate("sede", ["Mix"])).toBeUndefined();
  await pool.end();
});
