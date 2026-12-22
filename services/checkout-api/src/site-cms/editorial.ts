import { z } from "zod";
import type { SiteContent } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import { content, parse } from "./validation";

const revision = z.int().min(0).max(2147483647);
const path = z.array(z.string().min(1).max(80)).min(1).max(12);
const field = z.strictObject({ path, valueJson: z.string().max(450000).optional(), remove: z.literal(true).optional() });

export const editorialInputs = {
  read: z.strictObject({ source: z.enum(["draft", "published", "version"]), revision: revision.optional(),
    field: z.enum(["pages", "capacityStoryVisible", "sections", "plans", "trialMonths", "features", "faq", "seo", "contact", "experiments"]).optional() }),
  history: z.strictObject({ before: revision.optional() }),
  save: z.strictObject({ revision, changes: z.array(field).min(1).max(200) }),
  restore: z.strictObject({ revision, draftRevision: revision }),
  publish: z.strictObject({ draftRevision: revision, publishedRevision: revision, confirm: z.literal(true) }),
  image: z.strictObject({ dataUrl: z.string().max(1400000) }),
};

function invalid(): never {
  throw new OrderingError("invalid_input", "Verifica percorso, revisione e valore del contenuto editoriale.");
}

export function applyFields(base: SiteContent, changes: z.infer<typeof editorialInputs.save>["changes"]) {
  const result = structuredClone(base);
  const seen: string[][] = [];
  for (const { path, valueJson, remove } of changes) {
    if (Boolean(remove) === (valueJson !== undefined) ||
      seen.some(other => other.slice(0, path.length).every((key, index) => key === path[index]))) invalid();
    seen.push(path);
    let node: unknown = result;
    for (const [index, key] of path.entries()) {
      if (!node || typeof node !== "object" || ["__proto__", "prototype", "constructor"].includes(key)) invalid();
      const last = index === path.length - 1;
      if (Array.isArray(node) && (!/^(0|[1-9]\d*)$/.test(key) || !Object.hasOwn(node, key) || (last && remove))) invalid();
      if ((!last || remove) && !Object.hasOwn(node, key)) invalid();
      const target = node as Record<string, unknown>;
      if (!last) node = target[key];
      else if (remove) delete target[key];
      else {
        try { target[key] = JSON.parse(valueJson ?? ""); } catch { invalid(); }
      }
    }
  }
  return parse(content, result);
}

export function checkSource(input: z.infer<typeof editorialInputs.read>) {
  if ((input.source === "version") !== (input.revision !== undefined)) invalid();
}
