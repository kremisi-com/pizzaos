import { applyPublishedMenuChanges, menuFieldAt, publishedMenuSource, sameMenuField, type MenuDraft } from "@pizzaos/domain";
import { z } from "zod";
import { OrderingError } from "./ordering-error";

const key = z.string().min(1).max(240).refine(value =>
  !value.includes("\0") && !["__proto__", "prototype", "constructor"].includes(value));
const roots = new Set(["name", "kitchenNotice", "products", "sections", "pizzaCatalog", "sandwichBreadCatalog"]);
const field = z.strictObject({
  path: z.array(key).min(1).max(16),
  expected: z.json().optional(),
  value: z.json().optional(),
  order: z.literal(true).optional()
});

export const publishedMenuMutationSchema = z.strictObject({
  menuId: key,
  changes: z.array(field).min(1).max(1500)
});

export function updateMenuSource(current: MenuDraft, input: unknown): MenuDraft {
  const parsed = publishedMenuMutationSchema.safeParse(input);
  if (!parsed.success) throw new OrderingError("invalid_input", "Controlla le modifiche richieste al menu.");
  const { menuId, changes } = parsed.data;
  const conflict = () => new OrderingError("revision_conflict", "Il menu è cambiato. Rileggi le voci modificate prima di salvare.");
  if (current.id !== menuId) throw conflict();
  const source = publishedMenuSource(current);
  const paths = changes.map(change => ({ ...change, key: JSON.stringify(change.path) }));
  const distinct = new Set(paths.map(change => change.key));
  if (distinct.size !== paths.length || paths.some(change => !roots.has(change.path[0])
    || change.path[0] === "pizzaCatalog" && change.path[1] === "inventorySignature"
    || paths.some(other => other !== change && !other.order && other.path.length < change.path.length
      && other.path.every((part, index) => part === change.path[index])))) {
    throw new OrderingError("invalid_input", "Controlla i percorsi delle modifiche al menu.");
  }
  if (changes.some(change => !sameMenuField(menuFieldAt(source, change), change.expected))) throw conflict();
  try { return applyPublishedMenuChanges(source, changes); }
  catch { throw new OrderingError("invalid_input", "Una voce del menu non è modificabile in questo percorso."); }
}

export function ensureMenuChangesApplied(next: MenuDraft, mutation: z.output<typeof publishedMenuMutationSchema>) {
  const source = publishedMenuSource(next);
  if (mutation.changes.some(change => !sameMenuField(change.expected, change.value)
    && sameMenuField(menuFieldAt(source, change), change.expected))) {
    throw new OrderingError("invalid_input", "Una modifica non si applica al menu. Controlla la voce nel catalogo o nel Magazzino.");
  }
}
