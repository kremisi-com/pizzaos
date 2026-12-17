import { addQuantity, convertQuantity, isQuantity, measureUnits, type IndividualIngredient } from "@pizzaos/domain";
import { z } from "zod";
import { id, fingerprint } from "./mcp/schema";
import { mcpFingerprint } from "./mcp/write-context";

export const unit = z.enum(measureUnits);
export const quantity = z.number().min(0).max(100_000_000).refine(isQuantity);
export const inventoryList = z.object({ ingredients: z.array(z.object({ id, name: z.string(), stock: quantity.nullable(), unit })) });
const line = z.strictObject({
  ingredientId: id.optional(), name: z.string().trim().min(1).max(200).optional(),
  quantity, unit
});
export const importInput = z.strictObject({
  storeId: id, requestId: id, mode: z.enum(["delivery", "count"]), lines: z.array(line).min(1).max(500)
});
export const receiptSchema = z.object({
  storeId: id, requestId: id, mode: importInput.shape.mode,
  rows: z.array(z.object({ ingredientId: id, name: z.string(), unit, before: quantity.nullable(), after: quantity, create: z.boolean() }))
});
export const importPreview = receiptSchema.extend({ fingerprint });
export type InventoryInput = z.infer<typeof importInput>;
export type InventoryReceipt = z.infer<typeof receiptSchema>;
export interface InventoryReceiptRecord { storeId: string; fingerprint: string; receipt: InventoryReceipt }

function normalized(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function inventoryPlan(ingredients: IndividualIngredient[], input: InventoryInput, invalid: (message: string) => never) {
  const ids = new Set<string>();
  const names = new Set(ingredients.map(item => normalized(item.name)));
  const rows = input.lines.map((line, index) => {
    if (Boolean(line.name) === Boolean(line.ingredientId)) invalid("Specifica un ID esistente oppure un nuovo nome.");
    const existing = ingredients.find(item => item.id === line.ingredientId);
    if (line.ingredientId && !existing) invalid("Ingrediente non trovato.");
    const name = existing?.name ?? line.name!;
    const key = normalized(name);
    if (!existing && (!key || names.has(key))) invalid("Nome non valido o già presente. Usa l’ingrediente esistente.");
    names.add(key);
    const ingredientId = existing?.id ?? "inv-" + mcpFingerprint([input.storeId, input.requestId, index]).slice(0, 32);
    if (ids.has(ingredientId) || !existing && ingredients.some(item => item.id === ingredientId)) invalid("Ingrediente duplicato.");
    ids.add(ingredientId);
    const target = existing ? existing.unit ?? "pz" : line.unit;
    const amount = convertQuantity(line.quantity, line.unit, target);
    if (amount === undefined) return invalid("Unità incompatibile o precisione non rappresentabile.");
    if (input.mode === "delivery" && (!amount || existing?.stock === null)) invalid("Serve un carico positivo e una giacenza iniziale nota.");
    const before = existing?.stock ?? null;
    const after = input.mode === "count" ? amount : addQuantity(before ?? 0, amount);
    if (!isQuantity(after)) invalid("Scorta fuori limite.");
    return { ingredientId, name, unit: target, before, after, create: !existing };
  });
  if (ingredients.length + rows.filter(row => row.create).length > 1000) invalid("Troppi ingredienti in Magazzino.");
  return { storeId: input.storeId, requestId: input.requestId, mode: input.mode, rows };
}
