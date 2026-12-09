import type { MenuDraft, MenuFieldValue, PublishedMenuFieldChange } from "./individual-ordering";
import { productType } from "./product-types";

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const has = (value: Record<string, unknown>, key: string) => Object.hasOwn(value, key) ? value[key] : undefined;
const identity = (value: Record<string, unknown>) => ["id", "productId", "optionId"].find(key => typeof has(value, key) === "string");
function itemId(value: unknown): string | undefined {
  if (!record(value)) return undefined;
  const key = identity(value);
  return key ? value[key] as string : undefined;
}
function itemKeys(value: unknown[]) {
  const keys = value.map(itemId);
  return keys.every(key => typeof key === "string") && new Set(keys).size === value.length ? keys : null;
}

/** Commercial sources are edited once. The service rebuilds generated pizzas and bread choices. */
export function publishedMenuSource(menu: MenuDraft): MenuDraft {
  const { products, pizzaCatalog, ...rest } = menu;
  const sources = [...pizzaCatalog?.tastes ?? [], ...pizzaCatalog?.formulas ?? []];
  const generated = new Set(sources.map(item => item.id));
  const editable = products.filter(product => !generated.has(product.id)).map(product => {
    if (productType(product) !== "sandwich") return product;
    const source = { ...product, options: [] };
    delete source.groups;
    delete source.sandwich;
    return source;
  });
  if (!pizzaCatalog) return { ...rest, products: editable };
  const catalog = { ...pizzaCatalog };
  delete catalog.inventorySignature;
  return { ...rest, products: editable, pizzaCatalog: catalog };
}

export function sameMenuField(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => sameMenuField(item, right[index]));
  }
  if (!record(left) || !record(right)) return false;
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every(key => sameMenuField(has(left, key), has(right, key)));
}

export function menuFieldAt(source: unknown, { path, order }: Pick<PublishedMenuFieldChange, "path" | "order">): unknown {
  let value = source;
  for (const segment of path) {
    value = Array.isArray(value) ? value.find(item => itemId(item) === segment) : record(value) ? has(value, segment) : undefined;
  }
  return order && Array.isArray(value) ? itemKeys(value) : value;
}

export function publishedMenuChanges(before: MenuDraft, after: MenuDraft): PublishedMenuFieldChange[] {
  const changes: PublishedMenuFieldChange[] = [];
  function diff(path: string[], expected: unknown, value: unknown) {
    if (sameMenuField(expected, value)) return;
    if (Array.isArray(expected) && Array.isArray(value)) {
      const previous = itemKeys(expected);
      const next = itemKeys(value);
      if (previous && next) {
        const previousItems = new Map(previous.map((id, index) => [id, expected[index]]));
        const nextItems = new Map(next.map((id, index) => [id, value[index]]));
        for (const id of new Set([...previous, ...next])) diff([...path, id], previousItems.get(id), nextItems.get(id));
        const implicitOrder = [...previous.filter(id => nextItems.has(id)), ...next.filter(id => !previousItems.has(id))];
        if (!sameMenuField(implicitOrder, next)) changes.push({ path, expected: previous, value: next, order: true });
        return;
      }
    }
    if (record(expected) && record(value)) {
      for (const key of new Set([...Object.keys(expected), ...Object.keys(value)])) {
        diff([...path, key], has(expected, key), has(value, key));
      }
      return;
    }
    // Both values come from menu DTOs, which use JSON values and optional fields.
    changes.push({ path, expected: expected as MenuFieldValue | undefined, value: value as MenuFieldValue | undefined });
  }
  diff([], publishedMenuSource(before), publishedMenuSource(after));
  return changes;
}

/** Apply a validated, non-overlapping patch on a detached menu source. */
export function applyPublishedMenuChanges(source: MenuDraft, changes: readonly PublishedMenuFieldChange[]): MenuDraft {
  const menu = structuredClone(source);
  const invalid = () => { throw new Error("Percorso di modifica del menu non valido."); };
  for (const { path, value, order } of changes) {
    if (order) continue;
    const key = path.at(-1);
    if (key === undefined) invalid();
    const target = menuFieldAt(menu, { path: path.slice(0, -1) });
    if (Array.isArray(target) && itemKeys(target) && key !== undefined) {
      const index = target.findIndex(item => itemId(item) === key);
      if (value === undefined) {
        if (index >= 0) target.splice(index, 1);
      } else {
        if (!record(value) || itemId(value) !== key) invalid();
        const item = structuredClone(value);
        if (index === -1) target.push(item);
        else target[index] = item;
      }
    } else if (record(target) && key !== undefined) {
      if (key === identity(target) || ["__proto__", "constructor", "prototype"].includes(key)) invalid();
      if (value === undefined) delete target[key];
      else target[key] = structuredClone(value);
    } else invalid();
  }
  for (const { path, value, order } of changes) {
    if (!order) continue;
    const target = menuFieldAt(menu, { path });
    const ids = Array.isArray(target) ? itemKeys(target) : null;
    if (!Array.isArray(target) || !ids || !Array.isArray(value)) { invalid(); continue; }
    const items = new Map(ids.map((id, index) => [id, target[index]]));
    const ordered = value.map(id => typeof id === "string" ? items.get(id) : undefined);
    if (ordered.length !== items.size || new Set(ordered).size !== items.size || ordered.includes(undefined)) invalid();
    target.splice(0, target.length, ...ordered);
  }
  return menu;
}
